pub mod sessions;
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
        .filter(|x| {
            x.is_file()
                && x.with_file_name("reader.cjs").is_file()
                && x.with_file_name("node_modules")
                    .join("playwright-core/package.json")
                    .is_file()
        })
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
fn drain(
    mut stream: impl Read + Send + 'static,
    live: Option<tauri::ipc::Channel<Value>>,
    kind: &'static str,
) -> std::thread::JoinHandle<Vec<u8>> {
    std::thread::spawn(move || {
        let mut buf = [0u8; 4096];
        let mut bytes = vec![];
        while let Ok(n) = stream.read(&mut buf) {
            if n == 0 {
                break;
            }
            let keep = (16384 - bytes.len()).min(n);
            bytes.extend_from_slice(&buf[..keep]);
            if keep > 0 {
                if let Some(channel) = &live {
                    let _=channel.send(json!({"terminal":{"kind":kind,"text":String::from_utf8_lossy(&bytes),"truncated":bytes.len()==16384}}));
                }
            }
        }
        bytes
    })
}
async fn process(dir: &Path, cmd: Command, input: String, seconds: u64) -> Result<Value> {
    if unsafe { windows_sys::Win32::UI::Shell::IsUserAnAdmin() } != 0 {
        return Err("admin".into());
    }
    run_child(dir, cmd, input, seconds).await
}
async fn run_child(dir: &Path, cmd: Command, input: String, seconds: u64) -> Result<Value> {
    stream_child(dir, cmd, input, seconds, None).await
}
fn child_env(dir: &Path, cmd: &mut Command) -> Result<()> {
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
    Ok(())
}
async fn stream_child(
    dir: &Path,
    mut cmd: Command,
    input: String,
    seconds: u64,
    live: Option<tauri::ipc::Channel<Value>>,
) -> Result<Value> {
    child_env(dir, &mut cmd)?;
    let mut child = cmd.spawn().map_err(|_| "missing")?;
    let job = attach(&child).map_err(|e| {
        let _ = child.kill();
        e
    })?;
    let mut stdin = child.stdin.take().ok_or("missing")?;
    let out = drain(
        child.stdout.take().ok_or("missing")?,
        live.clone(),
        "stdout",
    );
    let err = drain(child.stderr.take().ok_or("missing")?, live, "stderr");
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
    live_shell(dir, command, timeout, None).await
}
pub async fn live_shell(
    dir: &Path,
    command: &str,
    timeout: u64,
    live: Option<tauri::ipc::Channel<Value>>,
) -> Result<Value> {
    if unsafe { windows_sys::Win32::UI::Shell::IsUserAnAdmin() } != 0 {
        return Err("admin".into());
    }
    if command.trim().is_empty() || command.len() > 24000 {
        return Err("size".into());
    }
    let mut cmd = Command::new(ps());
    cmd.args(["-NoLogo","-NoProfile","-NonInteractive","-Command",r#"[Console]::InputEncoding=[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false); $code=[Console]::In.ReadToEnd(); $ErrorActionPreference='Stop'; & ([scriptblock]::Create($code)); if ($LASTEXITCODE) {exit $LASTEXITCODE}"#]);
    stream_child(dir, cmd, command.to_owned(), timeout.clamp(1, 120), live).await
}
// Keep page text, command lines and Playwright stderr out of logs and model errors.
fn browser_failure(report: &Value) -> String {
    let err = report["stderr"].as_str().unwrap_or_default();
    for line in err.lines().rev() {
        if let Some(code) = line.strip_prefix("AETHER_BRIDGE:") {
            if matches!(
                code,
                "browser_component"
                    | "browser_launch"
                    | "browser_control"
                    | "browser_dns"
                    | "browser_virtual"
                    | "browser_address"
                    | "browser_navigation"
                    | "browser_tls"
                    | "browser_connection"
                    | "browser_resolve"
                    | "browser_policy"
                    | "browser_redirect"
                    | "browser_timeout"
                    | "browser_closed"
                    | "browser_http"
                    | "browser_page"
                    | "browser_sensitive"
                    | "browser_capture"
                    | "browser_locator"
            ) {
                return code.into();
            }
        }
    }
    if err.contains("Browser closed, missing or blocked") {
        return "browser_legacy".into();
    }
    "browser".into()
}

fn dns_target(domain: &str) -> Result<String> {
    let host = domain.trim().to_ascii_lowercase();
    if host.len() > 253
        || !host.contains('.')
        || host.split('.').any(|l| {
            l.is_empty()
                || l.len() > 63
                || l.starts_with('-')
                || l.ends_with('-')
                || !l.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
        })
    {
        return Err("browser_domain".into());
    }
    let url = super::web::valid(&format!("https://{host}/")).map_err(|_| "browser_domain")?;
    if url.domain() != Some(host.as_str()) {
        return Err("browser_domain".into());
    }
    Ok(url.to_string())
}

// User-triggered diagnostic only. Run the same resolver and checks as a real browser call.
#[tauri::command]
pub async fn browser_dns_check(domain: String) -> Result<()> {
    let url = dns_target(&domain)?;
    let node = browser().ok_or("browser_missing")?;
    let base = node.parent().ok_or("browser_missing")?;
    let script = base.join("reader.cjs");
    // Older companions don't understand dns_check and could otherwise try to open a page.
    if !std::fs::read_to_string(&script)
        .map_err(|_| "browser_missing")?
        .contains("\"dns_check\"")
    {
        return Err("browser_legacy".into());
    }
    let mut cmd = Command::new(&node);
    cmd.arg(script);
    let report = process(
        base,
        cmd,
        json!({"action":"dns_check","url":url}).to_string(),
        18,
    )
    .await?;
    if report["exit"] != 0 {
        return Err(browser_failure(&report));
    }
    if report["stdout"].as_str().unwrap_or_default().trim() != "public-ipv4" {
        return Err("browser_component".into());
    }
    Ok(())
}

#[test]
fn browser_diagnostic_contract() {
    assert_eq!(dns_target("WWW.BING.COM").unwrap(), "https://www.bing.com/");
    for bad in [
        "127.0.0.1",
        "[::1]",
        "https://site.example",
        "site.example/?token=x",
        "user@site.example",
        "site.example:9000",
        "test..example",
        "localhost",
    ] {
        assert!(dns_target(bad).is_err());
    }
    assert_eq!(
        browser_failure(&json!({"stderr":"secret\r\nAETHER_BRIDGE:browser_virtual\r\n"})),
        "browser_virtual"
    );
    assert_eq!(
        browser_failure(&json!({"stderr":"AETHER_BRIDGE:browser_dns?secret"})),
        "browser"
    );
    assert_eq!(
        browser_failure(&json!({"stderr":"Browser closed, missing or blocked"})),
        "browser_legacy"
    );
}
// Consume the private proposal before any file is written. Never return raw
// child output, including the candidate URL, as an error or tool result.
fn redirect_proposal(report: &Value, action: &str) -> Option<Value> {
    if report["exit"] != 2
        || !matches!(action, "read" | "links" | "takeover")
        || browser_failure(report) != "browser_redirect"
    {
        return None;
    }
    let payload: Value = serde_json::from_str(report["stdout"].as_str()?).ok()?;
    let dest = super::web::valid(payload["redirect"].as_str()?).ok()?;
    let host = dest.domain()?;
    if dest.fragment().is_some() || host.ends_with(".localhost") || host.ends_with(".local") {
        return None;
    }
    dns_target(host).ok()?;
    Some(json!({"redirect":dest.as_str()}))
}

#[test]
fn private_redirect_contract() {
    let report = |url: &str| {
        json!({"exit":2, "stderr":"AETHER_BRIDGE:browser_redirect",
        "stdout":json!({"redirect":url,"ignored":"private"}).to_string()})
    };
    let good = "https://other.example/search?q=abc";
    for action in ["read", "links", "takeover"] {
        assert_eq!(
            redirect_proposal(&report(good), action),
            Some(json!({"redirect":good}))
        );
    }
    for action in ["submit", "follow", "locate", "download"] {
        assert!(redirect_proposal(&report(good), action).is_none());
    }
    for bad in [
        "http://other.example",
        "https://name@other.example",
        "https://other.example:444",
        "https://localhost",
        "https://127.0.0.1",
        "https://intranet.local",
        "https://other.example/#secret",
    ] {
        assert!(redirect_proposal(&report(bad), "read").is_none());
    }
    let mut wrong = report(good);
    wrong["exit"] = json!(1);
    assert!(redirect_proposal(&wrong, "read").is_none());
}

pub async fn browse(
    dir: Option<&Path>,
    url: &str,
    channel: &str,
    wait: u64,
    action: &str,
    selector: &str,
    submission: Option<Value>,
    manual: &str,
    interaction: Option<(&Path, bool, bool)>,
    thread: &str,
) -> Result<Value> {
    if (action == "submit") != submission.is_some()
        || (dir.is_none() && matches!(action, "download" | "submit"))
    {
        return Err("blocked".into());
    }
    let u = super::web::valid(url)?;
    let exe = browser_path(channel, manual)?;
    if !matches!(channel, "msedge" | "chrome") {
        return Err("blocked".into());
    }
    if !matches!(
        action,
        "read" | "locate" | "download" | "takeover" | "submit" | "links" | "follow" | "current"
    ) || selector.len() > 350
        || (matches!(action, "locate" | "download" | "follow") && selector.trim().is_empty())
    {
        return Err("format".into());
    }
    let node = browser().ok_or("browser_missing")?;
    let base = node.parent().ok_or("missing")?;
    let bridge = base.join("reader.cjs");
    if !bridge.is_file() {
        return Err("missing".into());
    }
    let mut cmd = Command::new(&node);
    cmd.arg(bridge);
    let temp = tempfile::tempdir().map_err(|_| "storage")?;
    let download = temp.path().join("download.pdf");
    let shot = temp.path().join("page.png");
    let current = interaction.is_some_and(|(_, resume, _)| resume);
    let persist = interaction.is_some_and(|(_, _, persist)| persist);
    let control = interaction.map(|(path, _, _)| path);
    let data = json!({"persist":persist,"reviewRedirect":matches!(action,"read"|"links"|"takeover"),"control":control,"current":current,
        "profile":temp.path().join("profile"),"exe":exe,"channel":channel,"url":u.as_str(),
        "wait":wait.min(60),"shot":shot,"action":action,"selector":selector,"download":download,"submission":submission});
    let mut result = if matches!(action, "submit" | "download") {
        process(base, cmd, data.to_string(), 110).await?
    } else {
        sessions::request(
            thread,
            &u.origin().ascii_serialization(),
            base,
            cmd,
            data,
            if action == "takeover" { 680 } else { 110 },
        )
        .await?
    };
    if result["exit"] != 0 {
        if let Some(proposal) = redirect_proposal(&result, action) {
            return Ok(proposal);
        }
        return Err(browser_failure(&result));
    }
    if let Some(dir) = dir {
        let bytes = std::fs::read(shot).map_err(|_| "missing")?;
        result["file"] = files::write(dir, "browser.png", &bytes, "hash")?;
        if action == "download" {
            let content = std::fs::read(download).map_err(|_| "missing")?;
            if !content.starts_with(b"%PDF-") {
                return Err("format".into());
            }
            result["download"] = files::write(dir, "download.pdf", &content, "pdf")?;
        }
    }
    Ok(result)
}
pub async fn office(
    dir: &Path,
    file: &str,
    digest: &str,
    spec: &Value,
    template: bool,
    control: &Path,
) -> Result<Value> {
    let data = files::read(dir, file, 32 * 1024 * 1024)?;
    if (!template && !file.starts_with("outputs/")) || files::hash(&data) != digest {
        return Err("conflict".into());
    }
    let ext = file.rsplit('.').next().ok_or("blocked")?;
    if template {
        super::preview::template(&data, ext)?;
    }
    if !matches!(ext, "docx" | "xlsx" | "pptx") {
        return Err("blocked".into());
    }
    let temp = tempfile::tempdir().map_err(|_| "storage")?;
    let data = if template && ext == "xlsx" {
        super::docs::data_copy(&data)?
    } else {
        data
    };
    std::fs::write(temp.path().join(format!("copy.{ext}")), data).map_err(|_| "storage")?;
    if !spec.is_object() || spec.to_string().len() > 16000 {
        return Err("format".into());
    }
    std::fs::write(temp.path().join("spec.json"), spec.to_string()).map_err(|_| "storage")?;
    let script = include_str!("../office.ps1").replace("EXTENSION", ext);
    let script = script.replace(
        "Join-Path $pwd 'window.txt'",
        "Join-Path $control 'window.txt'",
    );
    let script = format!(
        "$control='{}'\n{}",
        control.to_str().ok_or("format")?.replace("'", "''"),
        script
    );
    let mut cmd = Command::new(ps());
    cmd.args(["-NoLogo","-NoProfile","-NonInteractive","-Command",r#"[Console]::InputEncoding=[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false); $ErrorActionPreference='Stop'; & ([scriptblock]::Create([Console]::In.ReadToEnd()))"#]);
    let mut result = process(temp.path(), cmd, script, 360).await?;
    if result["exit"] == 0 {
        let mut report: Value = serde_json::from_slice(
            &std::fs::read(temp.path().join("report.json")).map_err(|_| "office")?,
        )
        .map_err(|_| "format")?;
        if ext == "pptx" {
            let count = report["pages"].as_u64().ok_or("office")?;
            if !(1..=40).contains(&count) {
                return Err("office".into());
            }
            for i in 1..=count {
                let png = std::fs::read(temp.path().join(format!("slide{i}.png")))
                    .map_err(|_| "office")?;
                if !png.starts_with(b"\x89PNG\r\n\x1a\n") {
                    return Err("office".into());
                }
            }
        }
        if let Some(warnings) = report["warnings"].as_array_mut() {
            warnings.truncate(128);
        }
        result["report"] = report;
        let pdf = std::fs::read(temp.path().join("export.pdf")).map_err(|_| "missing")?;
        if !pdf.starts_with(b"%PDF-") {
            return Err("format".into());
        }

        if !spec.as_object().unwrap().is_empty() {
            let name = format!("revised.{ext}");
            let copy = std::fs::read(temp.path().join(&name)).map_err(|_| "missing")?;
            let mut archive =
                zip::ZipArchive::new(std::io::Cursor::new(&copy)).map_err(|_| "format")?;
            let part = match ext {
                "docx" => "word/document.xml",
                "xlsx" => "xl/workbook.xml",
                _ => "ppt/presentation.xml",
            };
            if archive.by_name(part).is_err() {
                return Err("format".into());
            }
            if ext == "docx" {
                let mut xml = String::new();
                archive
                    .by_name(part)
                    .map_err(|_| "format")?
                    .take(16 * 1024 * 1024)
                    .read_to_string(&mut xml)
                    .map_err(|_| "format")?;
                if !xml.contains("<w:ins ") && !xml.contains("<w:del ") {
                    return Err("office".into());
                }
            }
            result["copy"] = files::write(dir, &name, &copy, "package")?;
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
    let tmp = tempfile::tempdir().unwrap();
    let command = |code: &str| {
        let mut c = Command::new(ps());
        c.args(["-NoProfile", "-NonInteractive", "-Command", code]);
        c
    };
    if unsafe { windows_sys::Win32::UI::Shell::IsUserAnAdmin() } != 0 {
        assert_eq!(
            shell(tmp.path(), "Write-Output 1", 10).await.unwrap_err(),
            "admin"
        );
    }
    let r = run_child(tmp.path(), command("Write-Output hello"), String::new(), 30)
        .await
        .unwrap();
    assert_eq!(r["stdout"].as_str().unwrap().trim(), "hello");
    assert_eq!(
        run_child(tmp.path(), command("Start-Sleep 15"), String::new(), 1)
            .await
            .unwrap_err(),
        "timeout"
    );
    let script = include_str!("../office.ps1");
    let check = run_child(
        tmp.path(),
        command("[void][ScriptBlock]::Create([Console]::In.ReadToEnd())"),
        script.into(),
        30,
    )
    .await
    .unwrap();
    assert_eq!(check["exit"], 0, "{check}");
    {
        let wait = run_child(
            tmp.path(),
            command("Set-Content started 1; Start-Sleep 2; Set-Content late 1"),
            String::new(),
            30,
        );
        tokio::pin!(wait);
        tokio::select! {
            _=&mut wait=>panic!("process finished before cancellation"),
            _=async{while !tmp.path().join("started").exists(){tokio::time::sleep(Duration::from_millis(40)).await;}}=>{}
        }
    }
    tokio::time::sleep(Duration::from_secs(3)).await;
    assert!(!tmp.path().join("late").exists());
}

fn browser_path(channel: &str, manual: &str) -> Result<Option<PathBuf>> {
    if manual.is_empty() {
        return Ok(None);
    }
    let file = PathBuf::from(manual);
    let name = match channel {
        "chrome" => "chrome.exe",
        "msedge" => "msedge.exe",
        _ => return Err("blocked".into()),
    };
    if !file
        .file_name()
        .and_then(|n| n.to_str())
        .is_some_and(|n| n.eq_ignore_ascii_case(name))
    {
        return Err("blocked".into());
    }
    files::root(file.parent().and_then(|p| p.to_str()).ok_or("blocked")?)?;
    use std::os::windows::fs::MetadataExt;
    let info = file.symlink_metadata().map_err(|_| "missing")?;
    if !info.is_file() || info.file_attributes() & 0x400 != 0 {
        return Err("blocked".into());
    }
    Ok(Some(file))
}
#[tauri::command]
pub async fn app_status(name: String, manual: String) -> Result<Value> {
    let temp = tempfile::tempdir().map_err(|_| "storage")?;
    let report = match name.as_str() {
        "Chrome" | "Edge" => {
            let channel = if name == "Edge" { "msedge" } else { "chrome" };
            let exe = browser_path(channel, &manual)?;
            let node = browser().ok_or("browser_missing")?;
            let base = node.parent().ok_or("missing")?;
            let mut cmd = Command::new(&node);
            cmd.arg(base.join("reader.cjs"));
            process(
                base,
                cmd,
                json!({"action":"availability","channel":channel,"exe":exe,"profile":temp.path()})
                    .to_string(),
                30,
            )
            .await?
        }
        "PowerShell" => {
            shell(
                temp.path(),
                "Write-Output $PSVersionTable.PSVersion.ToString()",
                20,
            )
            .await?
        }
        "Word" | "Excel" | "PowerPoint" => {
            let process_name = match name.as_str() {
                "Word" => "WINWORD",
                "Excel" => "EXCEL",
                _ => "POWERPNT",
            };
            let check = r#"if(Get-Process -Name PROCESS_NAME -ErrorAction SilentlyContinue){throw 'In use'}
            $app=New-Object -ComObject 'APP_NAME.Application'
            try { $app.AutomationSecurity=3; Write-Output $app.Version } finally { $app.Quit() }"#;
            shell(
                temp.path(),
                &check
                    .replace("APP_NAME", &name)
                    .replace("PROCESS_NAME", process_name),
                30,
            )
            .await?
        }
        _ => return Err("blocked".into()),
    };
    if report["exit"] != 0 {
        if matches!(name.as_str(), "Edge" | "Chrome") {
            return Err(browser_failure(&report));
        }
        return Err("missing".into());
    }
    let version = report["stdout"].as_str().unwrap_or_default().trim();
    if version.is_empty() || version.len() > 80 {
        return Err("format".into());
    }
    Ok(json!({"version":version,"launch":true,"control":true}))
}
