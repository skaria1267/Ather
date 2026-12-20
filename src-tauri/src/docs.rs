use super::{files, json, Result, Value};
use base64::Engine;
use calamine::{Reader, Xlsx};
use std::{
    collections::BTreeMap,
    io::{Cursor, Read, Write},
    path::Path,
};
use zip::{write::SimpleFileOptions, ZipArchive, ZipWriter};
fn bad<T>(_: T) -> String {
    "format".into()
}
fn cells(data: &[u8]) -> Result<Vec<Vec<String>>> {
    let mut zip = ZipArchive::new(Cursor::new(data)).map_err(bad)?;
    if zip.len() > 1000 {
        return Err("size".into());
    }
    let mut size = 0u64;
    for i in 0..zip.len() {
        size = size.saturating_add(zip.by_index(i).map_err(bad)?.size());
        if size > 32 * 1024 * 1024 {
            return Err("size".into());
        }
    }
    let mut reader = Xlsx::new(Cursor::new(data)).map_err(bad)?;
    let sheet = reader.worksheet_range_at(0).ok_or("format")?.map_err(bad)?;
    Ok(sheet
        .rows()
        .take(5002)
        .map(|r| r.iter().take(80).map(|v| v.to_string()).collect())
        .collect())
}
pub fn grid(data: &[u8]) -> Result<Vec<Vec<String>>> {
    let mut rows = cells(data)?;
    rows.truncate(200);
    Ok(rows)
}
pub fn preview(data: &[u8]) -> Result<String> {
    Ok(cells(data)?
        .iter()
        .take(200)
        .map(|r| r.join("\t"))
        .collect::<Vec<_>>()
        .join("\n")
        .chars()
        .take(24000)
        .collect())
}
// Rebuild a data-only workbook. Never open an arbitrary spreadsheet in Excel.
pub fn data_copy(data: &[u8]) -> Result<Vec<u8>> {
    use calamine::Data;
    let mut book = Xlsx::new(Cursor::new(data)).map_err(bad)?;
    let sheet = book.worksheet_range_at(0).ok_or("format")?.map_err(bad)?;
    let (r, c) = sheet.start().ok_or("format")?;
    if sheet.height() + r as usize > 5002 || sheet.width() + c as usize > 80 {
        return Err("size".into());
    }
    let mut rows = vec![vec![json!("")]; r as usize];
    for line in sheet.rows() {
        let mut row = vec![json!(""); c as usize];
        for v in line {
            row.push(match v {
                Data::Int(x) => json!(x),
                Data::Float(x) => json!(x),
                _ => json!(v.to_string()),
            });
        }
        rows.push(row);
    }
    workbook(&rows)
}
fn workbook(rows: &[Vec<Value>]) -> Result<Vec<u8>> {
    use rust_xlsxwriter::{Color, Format, Workbook};
    if rows.is_empty() || rows.len() > 5002 {
        return Err("size".into());
    }
    let mut book = Workbook::new();
    let sheet = book.add_worksheet();
    let fmt = Format::new()
        .set_bold()
        .set_background_color(Color::RGB(0x284B99))
        .set_font_color(Color::White);
    for (i, row) in rows.iter().enumerate() {
        if row.is_empty() || row.len() > 80 {
            return Err("format".into());
        }
        for (j, item) in row.iter().enumerate() {
            let r = i as u32;
            let c = j as u16;
            if let Some(v) = item.as_f64() {
                sheet.write_number(r, c, v).map_err(bad)?;
            } else if let Some(v) = item.as_str() {
                if i == 0 {
                    sheet.write_string_with_format(r, c, v, &fmt).map_err(bad)?;
                } else {
                    sheet.write_string(r, c, v).map_err(bad)?;
                }
            } else {
                return Err("format".into());
            }
        }
    }
    for c in 0..rows[0].len() {
        sheet.set_column_width(c as u16, 22).map_err(bad)?;
    }
    sheet.set_freeze_panes(1, 0).map_err(bad)?;
    let bytes = book.save_to_buffer().map_err(bad)?;
    let check = cells(&bytes)?;
    if check.len() != rows.len() {
        return Err("format".into());
    }
    for (a, b) in rows.iter().zip(check) {
        for (i, v) in a.iter().enumerate() {
            let value = b.get(i).ok_or("format")?;
            if let Some(n) = v.as_f64() {
                if value.parse::<f64>().map_err(bad)? != n {
                    return Err("format".into());
                }
            } else if v.as_str() != Some(value.as_str()) {
                return Err("format".into());
            }
        }
    }
    Ok(bytes)
}
fn cents(s: &str) -> Result<i64> {
    let s = s.trim();
    let negative = s.starts_with('-');
    let t = s.strip_prefix('-').unwrap_or(s);
    let (a, b) = t.split_once('.').unwrap_or((t, ""));
    if b.len() > 2 || a.is_empty() || !a.bytes().chain(b.bytes()).all(|c| c.is_ascii_digit()) {
        return Err("format".into());
    }
    let n = format!("{a}{b:0<2}").parse::<i64>().map_err(bad)?;
    if n > 100_000_000_000_000 {
        return Err("size".into());
    }
    Ok(if negative { -n } else { n })
}
pub fn summarize(
    dir: &Path,
    paths: &[String],
    name: &str,
    group: &str,
    amount: &str,
) -> Result<Value> {
    if !name.ends_with(".xlsx") || paths.is_empty() || paths.len() > 16 || amount == group {
        return Err("format".into());
    }
    let mut sums = BTreeMap::<String, i64>::new();
    let mut inputs = BTreeMap::new();
    let mut total = 0i64;
    for path in paths {
        if !path.to_ascii_lowercase().ends_with(".csv")
            || inputs
                .keys()
                .any(|s: &String| s.eq_ignore_ascii_case(&path.replace('\\', "/")))
        {
            return Err("format".into());
        }
        let data = files::read(dir, path, 4 * 1024 * 1024)?;
        inputs.insert(path.replace('\\', "/"), files::hash(&data));
        let mut reader = csv::ReaderBuilder::new()
            .trim(csv::Trim::All)
            .from_reader(&data[..]);
        let head = reader.headers().map_err(bad)?;
        let gi = head.iter().position(|x| x == group).ok_or("format")?;
        let mi = head.iter().position(|x| x == amount).ok_or("format")?;
        for row in reader.records() {
            let row = row.map_err(bad)?;
            let key = &row[gi];
            if key.is_empty() {
                return Err("format".into());
            }
            let val = cents(&row[mi])?;
            let acc = sums.entry(key.to_string()).or_default();
            *acc = acc.checked_add(val).ok_or("size")?;
            total = total.checked_add(val).ok_or("size")?;
            if sums.len() > 5000 || total.unsigned_abs() > 999_999_999_999_999 {
                return Err("size".into());
            }
        }
    }
    if sums.is_empty() {
        return Err("format".into());
    }
    let mut rows = vec![vec![json!(group), json!(amount)]];
    for (k, v) in &sums {
        rows.push(vec![json!(k), json!(*v as f64 / 100.)]);
    }
    rows.push(vec![json!("总计"), json!(total as f64 / 100.)]);
    let data = workbook(&rows)?;
    for (k, h) in &inputs {
        if files::hash(&files::read(dir, k, 4 * 1024 * 1024)?) != *h {
            return Err("conflict".into());
        }
    }
    let mut out = files::write(dir, name, &data, "xlsx")?;
    out["inputs"] = json!(inputs);
    out["total"] = json!(total as f64 / 100.);
    out["groups"] = json!(sums.len());
    out["preview"] = json!(&rows[..rows.len().min(8)]);
    Ok(out)
}
fn xml(s: &str) -> String {
    s.chars()
        .filter(|c| !c.is_control() || *c == '\n' || *c == '\t')
        .collect::<String>()
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
}
fn pack(parts: BTreeMap<String, Vec<u8>>) -> Result<Vec<u8>> {
    let mut zip = ZipWriter::new(Cursor::new(vec![]));
    for (name, data) in parts {
        zip.start_file(name, SimpleFileOptions::default())
            .map_err(bad)?;
        zip.write_all(&data).map_err(bad)?;
    }
    let bytes = zip.finish().map_err(bad)?.into_inner();
    let mut z = ZipArchive::new(Cursor::new(&bytes)).map_err(bad)?;
    for i in 0..z.len() {
        let mut f = z.by_index(i).map_err(bad)?;
        std::io::copy(&mut f, &mut std::io::sink()).map_err(bad)?;
    }
    drop(z);
    Ok(bytes)
}
fn word(text: &str) -> Result<Vec<u8>> {
    let mut parts = BTreeMap::new();
    parts.insert("[Content_Types].xml".into(),br#"<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>"#.to_vec());
    parts.insert("_rels/.rels".into(),br#"<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>"#.to_vec());
    let mut doc = String::from(
        r#"<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>"#,
    );
    for (i, line) in text.lines().enumerate() {
        let style = if i == 0 || line.starts_with('#') {
            r#"<w:b/><w:color w:val="284B99"/><w:sz w:val="34"/>"#
        } else {
            r#"<w:sz w:val="22"/>"#
        };
        doc.push_str(&format!(r#"<w:p><w:pPr><w:spacing w:after="180"/></w:pPr><w:r><w:rPr>{style}</w:rPr><w:t xml:space="preserve">{}</w:t></w:r></w:p>"#,xml(line.trim_start_matches('#').trim())));
    }
    doc.push_str("</w:body></w:document>");
    parts.insert("word/document.xml".into(), doc.into_bytes());
    pack(parts)
}
fn slides(text: &str) -> Result<Vec<u8>> {
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(include_str!("../slide.b64").trim())
        .map_err(bad)?;
    let mut src = ZipArchive::new(Cursor::new(bytes)).map_err(bad)?;
    let mut parts = BTreeMap::new();
    for i in 0..src.len() {
        let mut f = src.by_index(i).map_err(bad)?;
        let mut data = vec![];
        f.read_to_end(&mut data).map_err(bad)?;
        parts.insert(f.name().to_owned(), data);
    }
    let template = String::from_utf8(parts["ppt/slides/slide1.xml"].clone()).map_err(bad)?;
    let mut ids = String::new();
    let mut links = String::new();
    let mut types = String::new();
    for (idx, chunk) in text.replace("\r\n", "\n").split("\n---\n").enumerate() {
        let n = idx + 1;
        if n > 40 {
            return Err("size".into());
        }
        let (title, body) = chunk.trim().split_once('\n').unwrap_or((chunk.trim(), ""));
        let slide = template
            .replace("AE_NUM", &format!("{n:02}"))
            .replace("AE_TITLE", &xml(title))
            .replace(
                "AE_BODY",
                &xml(body).replace('\n', "</a:t></a:r><a:br/><a:r><a:rPr sz=\"2000\"/><a:t>"),
            );
        parts.insert(format!("ppt/slides/slide{n}.xml"), slide.into_bytes());
        if n > 1 {
            parts.insert(
                format!("ppt/slides/_rels/slide{n}.xml.rels"),
                parts["ppt/slides/_rels/slide1.xml.rels"].clone(),
            );
            ids.push_str(&format!(r#"<p:sldId id="{}" r:id="aether{n}"/>"#, 255 + n));
            links.push_str(&format!(r#"<Relationship Id="aether{n}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide{n}.xml"/>"#));
            types.push_str(&format!(r#"<Override PartName="/ppt/slides/slide{n}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>"#));
        }
    }
    for (file, end, extra) in [
        ("ppt/presentation.xml", "</p:sldIdLst>", ids),
        ("ppt/_rels/presentation.xml.rels", "</Relationships>", links),
        ("[Content_Types].xml", "</Types>", types),
    ] {
        let orig = String::from_utf8(parts[file].clone()).map_err(bad)?;
        parts.insert(
            file.into(),
            orig.replace(end, &format!("{extra}{end}")).into_bytes(),
        );
    }
    pack(parts)
}
pub fn document(dir: &Path, name: &str, text: &str) -> Result<Value> {
    if text.trim().is_empty() || text.len() > 512 * 1024 {
        return Err("size".into());
    }
    let ext = name.rsplit('.').next().ok_or("format")?;
    let bytes = match ext {
        "docx" => word(text)?,
        "pptx" => slides(text)?,
        "xlsx" => workbook(&serde_json::from_str::<Vec<Vec<Value>>>(text).map_err(bad)?)?,
        "md" | "txt" | "csv" | "html" => text.as_bytes().to_vec(),
        "json" => {
            serde_json::from_str::<Value>(text).map_err(bad)?;
            text.as_bytes().to_vec()
        }
        _ => return Err("blocked".into()),
    };
    files::write(
        dir,
        name,
        &bytes,
        match ext {
            "xlsx" => "xlsx",
            "docx" | "pptx" => "package",
            _ => "hash",
        },
    )
}
#[test]
fn t01() {
    let tmp = tempfile::tempdir().unwrap();
    let dir = tmp.path().join("测试项目").join("销售 汇总");
    std::fs::create_dir_all(&dir).unwrap();
    let paths: Vec<String> = vec!["一月.csv".into(), "二月.csv".into()];
    for (name, rows) in paths.iter().zip(["甲,120\n乙,80", "甲,30\n乙,70"]) {
        std::fs::write(dir.join(name), format!("产品,金额\n{rows}")).unwrap();
    }
    let go = || summarize(&dir, &paths, "销售汇总.xlsx", "产品", "金额").unwrap();
    let result = go();
    assert_eq!(result["total"], 300.);
    assert_eq!(result["groups"], 2);
    let table = cells(&std::fs::read(dir.join("outputs/销售汇总.xlsx")).unwrap()).unwrap();
    assert!(
        table.contains(&vec!["甲".to_owned(), "150".to_owned()])
            && table.contains(&vec!["乙".to_owned(), "150".to_owned()])
    );
    assert_eq!(go()["path"], "outputs/销售汇总 (2).xlsx");
    for path in paths {
        assert_eq!(
            result["inputs"][&path],
            files::hash(&std::fs::read(dir.join(&path)).unwrap())
        )
    }
    assert_eq!(cents("-0.05").unwrap(), -5);
}
#[test]
fn packages() {
    let dir = tempfile::tempdir().unwrap();
    for name in ["报告.docx", "演示.pptx"] {
        document(
            dir.path(),
            name,
            "测试 & <内容>\n第一行\n---\n第二页\n---\n第三页",
        )
        .unwrap();
    }
    let data = std::fs::read(dir.path().join("outputs/演示.pptx")).unwrap();
    let mut archive = ZipArchive::new(Cursor::new(data)).unwrap();
    assert!(archive.by_name("ppt/slides/slide3.xml").is_ok());
}
