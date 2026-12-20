use super::{files, json, Result, Value};
use base64::Engine;
use std::{
    io::{Cursor, Read},
    path::Path,
};

fn parts(bytes: &[u8], ext: &str, strict: bool) -> Result<Vec<(usize, String)>> {
    let mut z = zip::ZipArchive::new(Cursor::new(bytes)).map_err(|_| "format")?;
    if z.len() > 1000 {
        return Err("size".into());
    }
    let mut remaining = 32 * 1024 * 1024u64;
    let mut out = vec![];
    for i in 0..z.len() {
        let file = z.by_index(i).map_err(|_| "format")?;
        if file.size() > remaining {
            return Err("size".into());
        }
        let key = file.name().to_ascii_lowercase();
        if strict
            && (key.ends_with(".bin")
                || key.contains("activex")
                || key.contains("connections")
                || key.contains("externallink")
                || key.contains("embedding")
                || key.contains("oleobject")
                || key.contains("customui"))
        {
            return Err("blocked".into());
        }
        let n = match ext {
            "xlsx" if key == "xl/workbook.xml" => Some(1),
            "docx" if key == "word/document.xml" => Some(1),
            "pptx" => key
                .strip_prefix("ppt/slides/slide")
                .and_then(|s| s.strip_suffix(".xml"))
                .and_then(|n| n.parse::<usize>().ok()),
            _ => None,
        };
        if n.is_none() && !(strict && (key.ends_with(".xml") || key.ends_with(".rels"))) {
            remaining -= file.size();
            continue;
        }
        let mut xml = String::new();
        file.take(remaining + 1)
            .read_to_string(&mut xml)
            .map_err(|_| "format")?;
        remaining = remaining.checked_sub(xml.len() as u64).ok_or("size")?;
        if strict {
            let lower = xml.to_ascii_lowercase();
            if lower.contains('\0')
                || [
                    "<!doctype",
                    "<!entity",
                    "targetmode",
                    "macroenabled",
                    "vbaproject",
                    "instrtext",
                    "fldsimple",
                    "attachedtemplate",
                    "oleobject",
                    "externaldata",
                    "altchunk",
                    "actionsound",
                    "javascript:",
                    "ppaction:",
                ]
                .iter()
                .any(|bad| lower.contains(*bad))
            {
                return Err("blocked".into());
            }
        }
        if let Some(n) = n {
            out.push((n, xml))
        }
    }
    if out.is_empty() || out.len() > 100 {
        return Err("format".into());
    }
    out.sort_by_key(|x| x.0);
    Ok(out)
}
pub fn template(bytes: &[u8], ext: &str) -> Result<()> {
    if !matches!(ext, "docx" | "pptx" | "xlsx") {
        return Err("blocked".into());
    }
    parts(bytes, ext, true).map(|_| ())
}
pub fn office_text(bytes: &[u8], ext: &str) -> Result<String> {
    let mut result = String::new();
    for (i, xml) in parts(bytes, ext, false)? {
        if ext == "pptx" {
            result.push_str(&format!("\n[{i}]\n"))
        }
        for part in xml.split('<') {
            let Some((tag, raw)) = part.split_once('>') else {
                continue;
            };
            match tag.split_whitespace().next().unwrap_or_default() {
                "w:t" | "a:t" => result.push_str(
                    &raw.replace("&lt;", "<")
                        .replace("&gt;", ">")
                        .replace("&apos;", "'")
                        .replace("&quot;", "\"")
                        .replace("&amp;", "&"),
                ),
                "/w:p" | "/a:p" => result.push('\n'),
                "/w:tc" => result.push('\t'),
                _ => (),
            }
            if result.len() > 48000 {
                return Ok(result.chars().take(16000).collect());
            }
        }
    }
    Ok(result.chars().take(16000).collect())
}
pub fn render(dir: &Path, path: &str) -> Result<Value> {
    let ext = path.rsplit('.').next().unwrap_or("").to_ascii_lowercase();
    match ext.as_str() {
        "jpg" | "jpeg" | "png" | "webp" => {
            let b = files::read(dir, path, 8 * 1024 * 1024)?;
            let mime = if ext == "jpg" { "jpeg" } else { &ext };
            Ok(
                json!({"image":format!("data:image/{mime};base64,{}",base64::engine::general_purpose::STANDARD.encode(b))}),
            )
        }
        "csv" => {
            let b = files::read(dir, path, 4 * 1024 * 1024)?;
            let mut reader = csv::ReaderBuilder::new()
                .has_headers(false)
                .flexible(true)
                .from_reader(b.as_slice());
            let rows: Vec<Vec<String>> = reader
                .records()
                .take(200)
                .map(|row| {
                    row.map(|r| {
                        r.iter()
                            .take(80)
                            .map(|x| x.chars().take(512).collect())
                            .collect()
                    })
                })
                .collect::<std::result::Result<_, _>>()
                .map_err(|_| "format")?;
            Ok(json!({"grid":rows}))
        }
        "xlsx" => Ok(json!({"grid":super::docs::grid(&files::read(dir,path,8*1024*1024)?)?})),
        _ => Ok(json!(files::text(dir, path)?)),
    }
}
#[tauri::command]
pub fn private_folder(app: tauri::AppHandle, thread: String) -> Result<String> {
    use tauri::Manager;
    if thread.len() != 36 || !thread.chars().all(|x| x.is_ascii_hexdigit() || x == '-') {
        return Err("blocked".into());
    }
    let dir = app
        .path()
        .app_local_data_dir()
        .map_err(|_| "storage")?
        .join("sessions")
        .join(thread);
    std::fs::create_dir_all(&dir).map_err(|_| "storage")?;
    let name = dir.to_str().ok_or("blocked")?;
    files::root(name)?;
    Ok(name.to_string())
}
#[tauri::command]
pub fn folder_summary(folder: String) -> Result<Value> {
    let dir = files::root(&folder)?;
    let _locks = files::pin(&dir)?;
    let mut count = 0usize;
    let mut excluded = 0usize;
    for e in std::fs::read_dir(&dir)
        .map_err(|_| "missing")?
        .flatten()
        .take(300)
    {
        if files::inside(&dir, &e.file_name().to_string_lossy()).is_ok() {
            count += 1
        } else {
            excluded += 1
        }
    }
    Ok(json!({"count":count,"excluded":excluded}))
}
