use super::{files, json, Connection, Result, State, Store, Value};
use rusqlite::params;
use tauri::Manager;

// Old states contain data URLs inline. The first save moves those into a shared table.
pub fn init(db: &Connection) -> Result<()> {
    db.execute_batch(
        "CREATE TABLE IF NOT EXISTS images(hash TEXT PRIMARY KEY, url TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS submissions(thread TEXT PRIMARY KEY,run TEXT NOT NULL,origin TEXT NOT NULL,started INTEGER NOT NULL);
 CREATE TEMP TABLE IF NOT EXISTS staged_keys(handle TEXT PRIMARY KEY,provider TEXT NOT NULL,scope TEXT NOT NULL,cipher BLOB NOT NULL,expires INTEGER NOT NULL);
 CREATE TEMP TABLE IF NOT EXISTS live_images(hash TEXT PRIMARY KEY);
 CREATE TEMP TABLE IF NOT EXISTS live_changes(id INTEGER PRIMARY KEY);",
    )
    .map_err(|_| "storage".to_owned())
}
fn asset(db: &Connection, v: &mut Value, save: bool) -> Result<()> {
    let Some(url) = v.as_str().filter(|s| !s.is_empty()) else {
        return Ok(());
    };
    if save {
        if !url.starts_with("data:image/") || url.len() > 6 * 1024 * 1024 {
            return Err("image".into());
        }
        let hash = files::hash(url.as_bytes());
        db.execute(
            "INSERT OR IGNORE INTO images(hash,url) VALUES(?,?)",
            params![hash, url],
        )
        .map_err(|_| "storage")?;
        db.execute("INSERT OR IGNORE INTO live_images(hash) VALUES(?)", [&hash])
            .map_err(|_| "storage")?;
        *v = json!(format!("image:{hash}"));
    } else if let Some(hash) = url.strip_prefix("image:") {
        let payload: String = db
            .query_row("SELECT url FROM images WHERE hash=?", [hash], |r| r.get(0))
            .map_err(|_| "image")?;
        if files::hash(payload.as_bytes()) != hash {
            return Err("image".into());
        }
        *v = json!(payload);
    }
    Ok(())
}
fn assets(db: &Connection, data: &mut Value, save: bool) -> Result<()> {
    for thread in data["threads"].as_array_mut().into_iter().flatten() {
        let map = |entry: &mut Value| -> Result<()> {
            if let Some(image) = entry.get_mut("image") {
                asset(db, image, save)?
            }
            if let Some(list) = entry.get_mut("moreImages").and_then(Value::as_array_mut) {
                for v in list {
                    asset(db, v, save)?
                }
            }
            Ok(())
        };
        map(thread)?;
        if let Some(messages) = thread.get_mut("messages").and_then(Value::as_array_mut) {
            for m in messages {
                map(m)?;
                if save {
                    for log in m["logs"].as_array().into_iter().flatten() {
                        if let Some(id) = log["change"].as_i64() {
                            db.execute("INSERT OR IGNORE INTO live_changes(id) VALUES(?)", [id])
                                .map_err(|_| "storage")?;
                        }
                    }
                }
            }
        }
    }
    Ok(())
}
pub fn hydrate(db: &Connection, text: &str) -> Result<Value> {
    let mut data: Value = serde_json::from_str(text).map_err(|_| "storage")?;
    if data.get("threads").is_some() {
        assets(db, &mut data, false)?;
    }
    Ok(data)
}
pub fn persist(db: &mut Connection, mut data: Value) -> Result<()> {
    if !data["threads"].is_array() {
        return Err("format".into());
    }
    let tx = db.transaction().map_err(|_| "storage")?;
    tx.execute_batch("DELETE FROM live_images;DELETE FROM live_changes;")
        .map_err(|_| "storage")?;
    assets(&tx, &mut data, true)?;
    let text = data.to_string();
    if text.len() > 64 * 1024 * 1024 {
        return Err("size".into());
    }
    tx.execute("UPDATE state SET data=? WHERE id=1", [text])
        .map_err(|_| "storage")?;
    tx.execute(
        "DELETE FROM images WHERE hash NOT IN (SELECT hash FROM live_images)",
        [],
    )
    .map_err(|_| "storage")?;
    // Removing a conversation from the trash is the only destructive chat operation.
    if let Some(pruned) = data["purged"].as_array() {
        for id in pruned.iter().filter_map(Value::as_str) {
            if data["threads"]
                .as_array()
                .unwrap()
                .iter()
                .any(|t| t["id"] == id)
            {
                continue;
            }
            tx.execute(
                "DELETE FROM changes WHERE thread=? AND id NOT IN (SELECT id FROM live_changes)",
                [id],
            )
            .map_err(|_| "storage")?;
            for table in ["attempts", "receipts", "submissions"] {
                tx.execute(&format!("DELETE FROM {table} WHERE thread=?"), [id])
                    .map_err(|_| "storage")?;
            }
            tx.execute("DELETE FROM audit WHERE thread=?", [id])
                .map_err(|_| "storage")?;
            tx.execute("DELETE FROM paused WHERE thread=?", [id])
                .map_err(|_| "storage")?;
        }
    }
    tx.commit().map_err(|_| "storage".into())
}
#[tauri::command]
pub fn data_info(app: tauri::AppHandle, store: State<Store>) -> Result<Value> {
    let path = app.path().app_local_data_dir().map_err(|_| "storage")?;
    let db = store.db()?;
    let count: i64 = db
        .query_row("SELECT count(*) FROM images", [], |r| r.get(0))
        .map_err(|_| "storage")?;
    Ok(
        json!({"path":path,"version":app.package_info().version.to_string(),"count":count,"bytes":std::fs::metadata(path.join("aether.sqlite")).map(|v|v.len()).unwrap_or(0)}),
    )
}
#[tauri::command]
pub fn clear_key(store: State<Store>, id: String) -> Result<()> {
    let db = store.db()?;
    db.execute("DELETE FROM staged_keys WHERE provider=?", [&id])
        .map_err(|_| "storage")?;
    db.execute("UPDATE providers SET secret=x'' WHERE id=?", [&id])
        .map_err(|_| "storage")?;
    db.execute("DELETE FROM grants WHERE provider=?", [id])
        .map_err(|_| "storage")?;
    Ok(())
}
