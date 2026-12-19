use super::{files, json, Result, Value};
use std::{
    io::{Read, Write},
    os::windows::{io::AsRawHandle, process::CommandExt},
    path::{Path, PathBuf},
    process::{Command, Stdio},
    time::{Duration, Instant},
};
use windows_sys::Win32::{Foundation::CloseHandle, System::JobObjects::*};
pub fn win() -> PathBuf {
    std::env::var_os("SystemRoot")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from(r"C:\Windows"))
}
fn program(var: &str, name: &str) -> Option<PathBuf> {
    std::env::var_os(var)
        .map(PathBuf::from)
        .map(|p| p.join(name))
        .filter(|p| p.is_file())
}
fn ps() -> PathBuf {
    program("ProgramFiles", r"PowerShell\7\pwsh.exe")
        .unwrap_or_else(|| win().join(r"System32\WindowsPowerShell\v1.0\powershell.exe"))
}
fn browser() -> Option<PathBuf> {
    std::env::current_exe()
        .ok()?
        .parent()
        .map(|p| p.join("Aether-Browser").join("node.exe"))
        .filter(|x| x.is_file())
}
#[tauri::command]
pub fn scan_apps() -> Value {
    let office = |exe: &str| {
        ["ProgramFiles", "ProgramFiles(x86)"]
            .iter()
            .find_map(|k| program(k, &format!(r"Microsoft Office\root\Office16\{exe}.EXE")))
    };
    let edge = program(
        "ProgramFiles(x86)",
        r"Microsoft\Edge\Application\msedge.exe",
    )
    .or_else(|| program("ProgramFiles", r"Microsoft\Edge\Application\msedge.exe"));
    let chrome = program("ProgramFiles", r"Google\Chrome\Application\chrome.exe")
        .or_else(|| program("LOCALAPPDATA", r"Google\Chrome\Application\chrome.exe"));
    json!({"PowerShell":ps().is_file().then(ps),"Word":office("WINWORD"),"Excel":office("EXCEL"),"PowerPoint":office("POWERPNT"),"Edge":edge,"Chrome":chrome,"Playwright":browser()})
}
struct Job(usize);
impl Drop for Job {
    fn drop(&mut self) {
        unsafe {
            CloseHandle(self.0 as _);
        }
    }
}
fn attach(child: &std::process::Child) -> Result<Job> {
    unsafe {
        let handle = CreateJobObjectW(std::ptr::null(), std::ptr::null());
        if handle.is_null() {
            return Err("blocked".into());
        }
        let job = Job(handle as usize);
        let mut info: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = std::mem::zeroed();
        info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
        if SetInformationJobObject(
            handle,
            JobObjectExtendedLimitInformation,
            (&info as *const JOBOBJECT_EXTENDED_LIMIT_INFORMATION).cast(),
            std::mem::size_of_val(&info) as u32,
        ) == 0
            || AssignProcessToJobObject(handle, child.as_raw_handle()) == 0
        {
            return Err("blocked".into());
        }
        Ok(job)
    }
}
fn drain(mut stream: impl Read + Send + 'static) -> std::thread::JoinHandle<Vec<u8>> {
    std::thread::spawn(move || {
        let mut buf = [0u8; 4096];
        let mut bytes = vec![];
        while let Ok(n) = stream.read(&mut buf) {
            if n == 0 {
                break;
            }
            let keep = (16384 - bytes.len()).min(n);
            bytes.extend_from_slice(&buf[..keep]);
        }
        bytes
    })
}
async fn process(dir: &Path, mut cmd: Command, input: String, seconds: u64) -> Result<Value> {
    if unsafe { windows_sys::Win32::UI::Shell::IsUserAnAdmin() } != 0 {
        return Err("admin".into());
    }
    cmd.current_dir(dir)
        .creation_flags(0x08000000)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .env_clear();
    for k in [
        "SystemRoot",
        "WINDIR",
        "TEMP",
        "TMP",
        "USERPROFILE",
        "LOCALAPPDATA",
        "APPDATA",
        "ProgramFiles",
        "ProgramFiles(x86)",
        "ProgramData",
        "SYSTEMDRIVE",
        "COMSPEC",
        "PATHEXT",
    ] {
        if let Some(v) = std::env::var_os(k) {
            cmd.env(k, v);
        }
    }
    cmd.env(
        "PATH",
        std::env::join_paths([
            win().join("System32"),
            win(),
            win().join(r"System32\WindowsPowerShell\v1.0"),
        ])
        .map_err(|_| "blocked")?,
    );
    let mut child = cmd.spawn().map_err(|_| "missing")?;
    let job = attach(&child).map_err(|e| {
        let _ = child.kill();
        e
    })?;
    let mut stdin = child.stdin.take().ok_or("missing")?;
    let out = drain(child.stdout.take().ok_or("missing")?);
    let err = drain(child.stderr.take().ok_or("missing")?);
    std::thread::spawn(move || {
        let _ = stdin.write_all(input.as_bytes());
    });
    let time = Instant::now();
    let code = loop {
        if let Some(exit) = child.try_wait().map_err(|_| "missing")? {
            break exit.code().unwrap_or(-1);
        }
        if time.elapsed() >= Duration::from_secs(seconds) {
            return Err("timeout".into());
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
    };
    drop(job);
    let result = |h: std::thread::JoinHandle<Vec<u8>>| {
        String::from_utf8_lossy(&h.join().unwrap_or_default()).into_owned()
    };
    Ok(
        json!({"exit":code,"stdout":result(out),"stderr":result(err),"ms":time.elapsed().as_millis()}),
    )
}
pub async fn shell(dir: &Path, command: &str, timeout: u64) -> Result<Value> {
    if command.trim().is_empty() || command.len() > 24000 {
        return Err("size".into());
    }
    let mut cmd = Command::new(ps());
    cmd.args(["-NoLogo","-NoProfile","-NonInteractive","-Command",r#"[Console]::InputEncoding=[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false); $code=[Console]::In.ReadToEnd(); $ErrorActionPreference='Stop'; & ([scriptblock]::Create($code)); if ($LASTEXITCODE) {exit $LASTEXITCODE}"#]);
    process(dir, cmd, command.to_owned(), timeout.clamp(1, 120)).await
}
pub async fn browse(dir: &Path, url: &str, channel: &str, wait: u64) -> Result<Value> {
    let u = super::web::valid(url)?;
    if !matches!(channel, "msedge" | "chrome") {
        return Err("blocked".into());
    }
    let node = browser().ok_or("missing")?;
    let base = node.parent().ok_or("missing")?;
    let bridge = base.join("reader.cjs");
    if !bridge.is_file() {
        return Err("missing".into());
    }
    let mut cmd = Command::new(&node);
    cmd.arg(bridge);
    let temp = tempfile::tempdir().map_err(|_| "storage")?;
    let shot = temp.path().join("page.png");
    let mut result = process(
        base,
        cmd,
        json!({"channel":channel,"url":u.as_str(),"wait":wait.min(60),"shot":shot}).to_string(),
        110,
    )
    .await?;
    if result["exit"] == 0 {
        let bytes = std::fs::read(shot).map_err(|_| "missing")?;
        result["file"] = files::write(dir, "browser.png", &bytes, "hash")?;
    }
    Ok(result)
}
pub async fn office(dir: &Path, file: &str, digest: &str) -> Result<Value> {
    let data = files::read(dir, file, 32 * 1024 * 1024)?;
    if !file.starts_with("outputs/") || files::hash(&data) != digest {
        return Err("conflict".into());
    }
    let ext = file.rsplit('.').next().ok_or("blocked")?;
    if !matches!(ext, "docx" | "xlsx" | "pptx") {
        return Err("blocked".into());
    }
    let temp = tempfile::tempdir().map_err(|_| "storage")?;
    std::fs::write(temp.path().join(format!("copy.{ext}")), data).map_err(|_| "storage")?;
    let script = include_str!("../office.ps1").replace("EXTENSION", ext);
    let mut result = shell(temp.path(), &script, 100).await?;
    if result["exit"] == 0 {
        let pdf = std::fs::read(temp.path().join("export.pdf")).map_err(|_| "missing")?;
        if !pdf.starts_with(b"%PDF-") {
            return Err("format".into());
        }
        result["file"] = files::write(dir, "export.pdf", &pdf, "pdf")?;
        let mut pages = vec![];
        for i in 1..=40 {
            let name = format!("slide{i}.png");
            let Ok(data) = std::fs::read(temp.path().join(&name)) else {
                break;
            };
            pages.push(files::write(dir, &name, &data, "hash")?);
        }
        result["pages"] = json!(pages);
    }
    Ok(result)
}
#[tokio::test(flavor = "current_thread")]
async fn shell_smoke() {
    if unsafe { windows_sys::Win32::UI::Shell::IsUserAnAdmin() } != 0 {
        return;
    }
    let tmp = tempfile::tempdir().unwrap();
    let r = shell(tmp.path(), "Write-Output 'hello'", 10).await.unwrap();
    assert_eq!(r["stdout"].as_str().unwrap().trim(), "hello");
    assert_eq!(
        shell(tmp.path(), "Start-Sleep 15", 1).await.unwrap_err(),
        "timeout"
    )
}
