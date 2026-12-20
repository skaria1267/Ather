use super::{json, Result, Value};
use sha2::{Digest, Sha256};
use std::{
    fs,
    io::{Read, Write},
    os::windows::fs::{MetadataExt, OpenOptionsExt},
    path::{Path, PathBuf},
};
pub fn hash(data: &[u8]) -> String {
    format!("{:x}", Sha256::digest(data))
}
fn valid(s: &str) -> bool {
    let name = s.to_ascii_lowercase();
    let stem = name.split('.').next().unwrap_or("").trim();
    !s.is_empty()
        && s.len() <= 220
        && !s.starts_with('.')
        && !s.ends_with(['.', ' '])
        && !s
            .chars()
            .any(|c| c.is_control() || r#"\/:*?"<>|;"#.contains(c))
        && ![
            "node_modules",
            "target",
            "vendor",
            "__pycache__",
            "credentials",
            "secrets",
            "id_rsa",
            "id_ed25519",
            "desktop.ini",
            "thumbs.db",
        ]
        .contains(&name.as_str())
        && !["aux", "prn", "con", "nul", "conin$", "conout$"].contains(&stem)
        && !((stem.starts_with("com") || stem.starts_with("lpt")) && stem.chars().count() == 4)
        && ![
            ".pem", ".key", ".pfx", ".p12", ".kdbx", ".env", ".lnk", ".url", ".exe", ".dll",
            ".ps1", ".bat", ".cmd", ".vbs", ".js", ".hta", ".reg", ".msi", ".scr", ".com",
        ]
        .iter()
        .any(|e| name.ends_with(e))
        && !["password", "credential", "secret", "private_key", "api_key"]
            .iter()
            .any(|k| name.contains(k))
}
// Parent handles with no delete sharing prevent directory swaps during access.
pub fn pin(dir: &Path) -> Result<Vec<fs::File>> {
    let mut guards = vec![];
    for path in dir.ancestors().collect::<Vec<_>>().into_iter().rev() {
        if path.parent().is_none() {
            continue;
        }
        let f = fs::OpenOptions::new()
            .read(true)
            .access_mode(0x80)
            .share_mode(3)
            .custom_flags(0x02000000 | 0x00200000)
            .open(path)
            .map_err(|_| "blocked")?;
        let m = f.metadata().map_err(|_| "blocked")?;
        if !m.is_dir() || m.file_attributes() & 0x400 != 0 {
            return Err("blocked".into());
        }
        guards.push(f);
    }
    Ok(guards)
}
fn clean(path: &Path) -> Result<fs::Metadata> {
    let m = path.symlink_metadata().map_err(|_| "missing")?;
    if m.file_attributes() & 0x400 != 0 {
        return Err("blocked".into());
    }
    Ok(m)
}
pub fn root(s: &str) -> Result<PathBuf> {
    let bytes = s.as_bytes();
    if bytes.len() < 4
        || !bytes[0].is_ascii_alphabetic()
        || !s[1..].starts_with(":\\")
        || s[3..].contains([':', '/'])
        || s.split('\\').any(|a| matches!(a, "." | ".."))
    {
        return Err("blocked".into());
    }
    let drive: Vec<u16> = s[..3].encode_utf16().chain(Some(0)).collect();
    let ty = unsafe { windows_sys::Win32::Storage::FileSystem::GetDriveTypeW(drive.as_ptr()) };
    if !matches!(ty, 2 | 3 | 6) {
        return Err("blocked".into());
    }
    let path = PathBuf::from(s);
    for p in path.ancestors() {
        if !clean(p)?.is_dir() {
            return Err("blocked".into());
        }
    }
    Ok(path)
}
pub fn inside(dir: &Path, name: &str) -> Result<PathBuf> {
    let mut path = dir.to_path_buf();
    if name.is_empty() || name == "." {
        return Ok(path);
    }
    for item in name.split(['/', '\\']) {
        if !valid(item) {
            return Err("blocked".into());
        }
        path.push(item);
        clean(&path)?;
    }
    Ok(path)
}
pub fn list(dir: &Path, name: &str) -> Result<Value> {
    let _locks = pin(&inside(dir, name)?)?;
    let mut rows = vec![];
    for e in fs::read_dir(inside(dir, name)?)
        .map_err(|_| "missing")?
        .flatten()
        .take(300)
    {
        let n = e.file_name().to_string_lossy().to_string();
        if !valid(&n) {
            continue;
        }
        if let Ok(m) = clean(&e.path()) {
            rows.push(json!({"name":n,"dir":m.is_dir(),"size":m.len()}))
        }
    }
    rows.sort_by_key(|r| {
        (
            !r["dir"].as_bool().unwrap_or(false),
            r["name"].as_str().unwrap_or("").to_lowercase(),
        )
    });
    Ok(json!(rows))
}
pub fn read(dir: &Path, name: &str, limit: u64) -> Result<Vec<u8>> {
    let path = inside(dir, name)?;
    let _locks = pin(path.parent().ok_or("blocked")?)?;
    let f = fs::OpenOptions::new()
        .read(true)
        .custom_flags(0x00200000)
        .open(&path)
        .map_err(|_| "missing")?;
    use std::os::windows::io::AsRawHandle;
    unsafe {
        use windows_sys::Win32::Storage::FileSystem::*;
        let mut info: BY_HANDLE_FILE_INFORMATION = std::mem::zeroed();
        if GetFileInformationByHandle(f.as_raw_handle(), &mut info) == 0 || info.nNumberOfLinks > 1
        {
            return Err("blocked".into());
        }
    }
    let m = f.metadata().map_err(|_| "missing")?;
    if !m.is_file() || m.file_attributes() & 0x400 != 0 || m.len() > limit {
        return Err("size".into());
    }
    let mut bytes = Vec::new();
    f.take(limit + 1)
        .read_to_end(&mut bytes)
        .map_err(|_| "missing")?;
    if bytes.len() as u64 > limit {
        return Err("size".into());
    }
    Ok(bytes)
}
pub fn text(dir: &Path, name: &str) -> Result<String> {
    let ext = name.rsplit('.').next().unwrap_or("").to_ascii_lowercase();
    if matches!(ext.as_str(), "docx" | "pptx") {
        return super::preview::office_text(&read(dir, name, 4 * 1024 * 1024)?, &ext);
    }
    let data = read(dir, name, 4 * 1024 * 1024)?;
    if name.to_ascii_lowercase().ends_with(".xlsx") {
        return super::docs::preview(&data);
    }
    let value = String::from_utf8(data).map_err(|_| "format")?;
    if value.contains('\0') {
        return Err("format".into());
    }
    Ok(value.chars().take(16000).collect())
}
pub fn output_path(dir: &Path) -> Result<PathBuf> {
    let path = dir.join("outputs");
    if !path.try_exists().map_err(|_| "blocked")? {
        fs::create_dir(&path).map_err(|_| "storage")?;
    }
    if !clean(&path)?.is_dir() {
        return Err("blocked".into());
    }
    Ok(path)
}
pub fn write(dir: &Path, name: &str, bytes: &[u8], check: &str) -> Result<Value> {
    let name = name.strip_prefix("outputs/").unwrap_or(name);
    if !valid(name) || bytes.len() > 32 * 1024 * 1024 || bytes.is_empty() {
        return Err("blocked".into());
    }
    let (stem, ext) = name.rsplit_once('.').ok_or("blocked")?;
    if ![
        "txt", "md", "json", "csv", "xlsx", "docx", "pptx", "pdf", "png", "xml", "html",
    ]
    .contains(&ext)
    {
        return Err("blocked".into());
    }
    let _parent = pin(dir)?;
    let out = output_path(dir)?;
    let _out = pin(&out)?;
    let mut tmp = tempfile::NamedTempFile::new_in(&out).map_err(|_| "storage")?;
    tmp.write_all(bytes)
        .and_then(|_| tmp.as_file().sync_all())
        .map_err(|_| "storage")?;
    for i in 1..1001 {
        let file = if i == 1 {
            name.to_string()
        } else {
            format!("{stem} ({i}).{ext}")
        };
        let asset = out.join(&file);
        if asset.symlink_metadata().is_ok() {
            continue;
        }
        clean(&out)?;
        tmp.persist_noclobber(asset).map_err(|_| "storage")?;
        let relative = format!("outputs/{file}");
        let data = read(dir, &relative, 32 * 1024 * 1024)?;
        if data != bytes {
            return Err("conflict".into());
        }
        return Ok(json!({"path":relative,"hash":hash(bytes),"size":bytes.len(),"verified":check}));
    }
    Err("conflict".into())
}
#[tauri::command]
pub fn inspect(folder: String, path: String, mode: String) -> Result<Value> {
    let dir = root(&folder)?;
    match mode.as_str() {
        "list" => list(&dir, &path),
        "render" => super::preview::render(&dir, &path),
        "preview" => Ok(json!(text(&dir, &path)?)),
        "rules" => {
            let data = read(&dir, "AGENTS.md", 32768)?;
            let text = String::from_utf8(data.clone()).map_err(|_| "format")?;
            let lines: Vec<_> = text
                .lines()
                .take(1000)
                .map(|line| hash(line.as_bytes()))
                .collect();
            Ok(json!({"text":text,"hash":hash(&data),"lines":lines}))
        }
        _ => Err("blocked".into()),
    }
}
#[tauri::command]
pub fn artifact(
    folder: String,
    path: String,
    digest: String,
    action: String,
    destination: Option<String>,
) -> Result<()> {
    if !path.starts_with("outputs/") || path.matches('/').count() != 1 || path.contains('\\') {
        return Err("blocked".into());
    }
    let dir = root(&folder)?;
    let _locks = pin(&dir.join("outputs"))?;
    let file = inside(&dir, &path)?;
    let bytes = read(&dir, &path, 32 * 1024 * 1024)?;
    if hash(&bytes) != digest {
        return Err("conflict".into());
    }
    match action.as_str() {
        "save" => {
            let dest = PathBuf::from(destination.ok_or("blocked")?);
            if dest.extension() != file.extension() {
                return Err("blocked".into());
            }
            let parent = dest.parent().and_then(Path::to_str).ok_or("blocked")?;
            root(parent)?;
            if !valid(dest.file_name().and_then(|x| x.to_str()).ok_or("blocked")?) {
                return Err("blocked".into());
            }
            let mut out = fs::OpenOptions::new()
                .write(true)
                .create_new(true)
                .open(dest)
                .map_err(|_| "conflict")?;
            out.write_all(&bytes).map_err(|_| "storage")?;
        }
        "reveal" => {
            std::process::Command::new(super::host::win().join("explorer.exe"))
                .arg("/select,")
                .arg(file)
                .spawn()
                .map_err(|_| "missing")?;
        }
        "open" => {
            if ![
                "xlsx", "docx", "pptx", "txt", "pdf", "png", "csv", "md", "json",
            ]
            .contains(&file.extension().and_then(|x| x.to_str()).unwrap_or(""))
            {
                return Err("blocked".into());
            }
            use std::os::windows::ffi::OsStrExt;
            let wide: Vec<_> = file.as_os_str().encode_wide().chain(Some(0)).collect();
            use std::ptr::{null, null_mut};
            if unsafe {
                windows_sys::Win32::UI::Shell::ShellExecuteW(
                    null_mut(),
                    null(),
                    wide.as_ptr(),
                    null(),
                    null(),
                    1,
                )
            } as isize
                <= 32
            {
                return Err("missing".into());
            }
        }
        _ => return Err("blocked".into()),
    }
    Ok(())
}
#[test]
fn confined_and_no_overwrite() {
    for name in [
        "../outside",
        "C:thing",
        ".env",
        "a:b",
        "x.key",
        "NUL.txt",
        "a\\b",
        "secrets.json",
        "agent.exe",
    ] {
        assert!(!valid(name))
    }
    let d = tempfile::tempdir().unwrap();
    let dir = d.path();
    assert!(inside(dir, "../escape").is_err());
    let a = write(dir, "报告.txt", b"original", "ok").unwrap();
    let b = write(dir, "报告.txt", b"new", "ok").unwrap();
    assert_ne!(a["path"], b["path"]);
    assert_eq!(read(dir, "outputs/报告.txt", 100).unwrap(), b"original");
}

#[tauri::command]
pub fn dropped(path: String) -> Result<Value> {
    use base64::Engine;
    let p = Path::new(&path);
    if clean(p)?.is_dir() {
        root(&path)?;
        return Ok(json!({"folder":path}));
    }
    let dir = root(p.parent().and_then(Path::to_str).ok_or("blocked")?)?;
    let name = p.file_name().and_then(|s| s.to_str()).ok_or("blocked")?;
    let ext = p
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    if matches!(ext.as_str(), "png" | "jpeg" | "jpg" | "webp") {
        let data = read(&dir, name, 4194304)?;
        let mime = if ext == "jpg" { "jpeg" } else { &ext };
        return Ok(
            json!({"image":format!("data:image/{mime};base64,{}",base64::engine::general_purpose::STANDARD.encode(data))}),
        );
    }
    if !matches!(
        ext.as_str(),
        "txt"
            | "md"
            | "json"
            | "csv"
            | "xlsx"
            | "docx"
            | "pptx"
            | "html"
            | "xml"
            | "log"
            | "ts"
            | "py"
            | "rs"
    ) {
        return Err("format".into());
    }
    let content = text(&dir, name)?;
    Ok(json!({"text":format!("[{name}]\n{content}")}))
}

#[test]
fn blocks_junctions_and_hardlinks() {
    use std::os::windows::process::CommandExt;
    let root = tempfile::tempdir().unwrap();
    let d = root.path().join("workspace");
    let external = root.path().join("external");
    fs::create_dir(&d).unwrap();
    fs::create_dir(&external).unwrap();
    let target = external.join("file.txt");
    fs::write(&target, "external").unwrap();
    fs::hard_link(&target, d.join("alias.txt")).unwrap();
    assert!(read(&d, "alias.txt", 256).is_err());
    let junction = d.join("outputs");
    let code = std::process::Command::new(super::host::win().join("System32").join("cmd.exe"))
        .current_dir(root.path())
        .raw_arg(r"/D /C mklink /J workspace\outputs external")
        .status()
        .unwrap();
    assert!(code.success());
    assert_eq!(fs::read(junction.join("file.txt")).unwrap(), b"external");
    assert!(read(&d, "outputs/file.txt", 256).is_err());
    assert!(write(&d, "new.txt", b"should fail", "hash").is_err());
    assert!(!external.join("new.txt").exists());
    fs::remove_dir(&junction).unwrap();
}
