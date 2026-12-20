use super::{files, json, network::s, Result, Store, Value};
use rusqlite::{params, Connection};
use std::{fs, io::Write, os::windows::fs::OpenOptionsExt, path::Path};
pub fn migrate(db: &Connection) -> Result<()> {
    db.execute_batch("BEGIN IMMEDIATE;
 CREATE TABLE IF NOT EXISTS changes(id INTEGER PRIMARY KEY,thread TEXT NOT NULL,run TEXT NOT NULL,folder TEXT NOT NULL,path TEXT NOT NULL,digest TEXT NOT NULL,original BLOB,prev TEXT,prior_hash TEXT,state TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS grants(id INTEGER PRIMARY KEY,folder TEXT,provider TEXT,base TEXT,path TEXT,digest TEXT,UNIQUE(folder,provider,base,path));
 CREATE TABLE IF NOT EXISTS paused(thread TEXT PRIMARY KEY,run TEXT,provider TEXT,model TEXT,folder TEXT);
 PRAGMA user_version=3;COMMIT;").map_err(|_|"storage".into())
}
pub fn track(db: &Connection, thread: &str, run: &str, dir: &str, file: &Value) -> Result<i64> {
    db.execute("INSERT INTO changes(thread,run,folder,path,digest,prev,prior_hash,state) VALUES(?,?,?,?,?,?,?,'new')",
 params![thread,run,dir,s(&file["path"]),s(&file["hash"]),file["original"].as_str(),file["originalHash"].as_str()]).map_err(|_|"storage")?;
    Ok(db.last_insert_rowid())
}
fn get(db: &Connection, id: i64) -> Result<(Value, Option<Vec<u8>>)> {
    db.query_row("SELECT thread,folder,path,digest,prev,prior_hash,state,original FROM changes WHERE id=?",[id],|r|Ok((json!({"thread":r.get::<_,String>(0)?,"folder":r.get::<_,String>(1)?,"path":r.get::<_,String>(2)?,"hash":r.get::<_,String>(3)?,"original":r.get::<_,Option<String>>(4)?,"originalHash":r.get::<_,Option<String>>(5)?,"state":r.get::<_,String>(6)?}),r.get(7)?))).map_err(|_|"missing".into())
}
fn replace(dir: &Path, name: &str, expected: &str, new: &[u8]) -> Result<()> {
    let path = files::inside(dir, name)?;
    let folder = path.parent().ok_or("blocked")?;
    let _locks = files::pin(folder)?;
    let mut stage = tempfile::NamedTempFile::new_in(folder).map_err(|_| "storage")?;
    stage
        .write_all(new)
        .and_then(|_| stage.as_file().sync_all())
        .map_err(|_| "storage")?;
    // Keep a handle without write sharing until the same-volume replacement.
    let _guard = fs::OpenOptions::new()
        .read(true)
        .share_mode(1 | 4)
        .open(&path)
        .map_err(|_| "conflict")?;
    if files::hash(&files::read(dir, name, 32 * 1024 * 1024)?) != expected {
        return Err("conflict".into());
    }
    // Windows cannot replace an open destination even with FILE_SHARE_DELETE.
    drop(_guard);
    stage.persist(&path).map_err(|_| "conflict")?;
    if files::hash(&files::read(dir, name, 32 * 1024 * 1024)?) != files::hash(new) {
        return Err("conflict".into());
    }
    Ok(())
}
fn operate(db: &Connection, id: i64, action: &str) -> Result<Value> {
    let (row, snapshot) = get(db, id)?;
    let dir = files::root(s(&row["folder"]))?;
    let path = s(&row["path"]);
    let digest = s(&row["hash"]);
    let orig = s(&row["original"]);
    let prior = s(&row["originalHash"]);
    let mut state = s(&row["state"]);
    let set = |new: &str| {
        db.execute("UPDATE changes SET state=? WHERE id=?", params![new, id])
            .map_err(|_| "storage".to_owned())
    };
    if matches!(state, "applying" | "restoring") {
        let data = files::read(&dir, orig, 524288)?;
        let h = files::hash(&data);
        state = if h == digest {
            "applied"
        } else if h == prior {
            "new"
        } else {
            return Err("conflict".into());
        };
        set(state)?;
    }
    if state == "moving" {
        state = if files::inside(&dir, path).is_err() {
            "removed"
        } else {
            "new"
        };
        set(state)?;
    }
    if action == "restore" && state == "removed" {
        let bytes = snapshot.ok_or("missing")?;
        if files::hash(&bytes) != digest {
            return Err("conflict".into());
        }
        let v = files::write(&dir, path, &bytes, "hash")?;
        db.execute(
            "UPDATE changes SET path=?,state='new',original=NULL WHERE id=?",
            params![s(&v["path"]), id],
        )
        .map_err(|_| "storage")?;
        return Ok(v);
    }
    if action == "status" {
        return Ok(json!({"state":state,"path":path,"hash":digest}));
    }
    if action == "undo" && state == "applied" {
        let bytes = snapshot.ok_or("missing")?;
        if files::hash(&bytes) != prior {
            return Err("conflict".into());
        }
        set("restoring")?;
        replace(&dir, orig, digest, &bytes)?;
        set("new")?;
        return Ok(json!({"state":"new"}));
    }
    if state != "new" || !path.starts_with("outputs/") {
        return Err("blocked".into());
    }
    let bytes = files::read(&dir, path, 32 * 1024 * 1024)?;
    if files::hash(&bytes) != digest {
        return Err("conflict".into());
    }
    if action == "undo" {
        let _locks = files::pin(&dir.join("outputs"))?;
        let file = files::inside(&dir, path)?;
        let _guard = fs::OpenOptions::new()
            .read(true)
            .share_mode(1 | 4)
            .open(&file)
            .map_err(|_| "conflict")?;
        db.execute(
            "UPDATE changes SET original=?,state='moving' WHERE id=?",
            params![bytes, id],
        )
        .map_err(|_| "storage")?;
        if files::hash(&files::read(&dir, path, 32 * 1024 * 1024)?) != digest {
            return Err("conflict".into());
        }
        fs::remove_file(file).map_err(|_| "conflict")?;
        set("removed")?;
        return Ok(json!({"state":"removed"}));
    }
    if !["txt", "md", "json", "csv"].contains(&orig.rsplit('.').next().unwrap_or(""))
        || orig.eq_ignore_ascii_case("AGENTS.md")
        || orig.rsplit('.').next() != path.rsplit('.').next()
    {
        return Err("blocked".into());
    }
    let before = files::read(&dir, orig, 524288)?;
    if files::hash(&before) != prior {
        return Err("conflict".into());
    }
    if action == "diff" {
        return Ok(
            json!({"before":String::from_utf8(before).map_err(|_|"format")?,"after":String::from_utf8(bytes).map_err(|_|"format")?,"path":orig}),
        );
    }
    if action != "apply" || digest == prior {
        return Err("blocked".into());
    }
    db.execute(
        "UPDATE changes SET original=?,state='applying' WHERE id=?",
        params![before, id],
    )
    .map_err(|_| "storage")?;
    replace(&dir, orig, prior, &bytes)?;
    set("applied")?;
    Ok(json!({"state":"applied"}))
}
#[tauri::command]
pub fn change(store: tauri::State<Store>, id: i64, action: String) -> Result<Value> {
    let db = store.db()?;
    operate(&db, id, &action)
}
#[tauri::command]
pub fn permissions(
    store: tauri::State<Store>,
    folder: String,
    revoke: Option<i64>,
) -> Result<Value> {
    let db = store.db()?;
    if let Some(id) = revoke {
        db.execute(
            "DELETE FROM grants WHERE id=? AND folder=?",
            params![id, folder],
        )
        .map_err(|_| "storage")?;
    }
    let mut st = db
        .prepare("SELECT id,base,path FROM grants WHERE folder=?")
        .map_err(|_| "storage")?;
    let rows=st.query_map([folder],|r|Ok(json!({"id":r.get::<_,i64>(0)?,"base":r.get::<_,String>(1)?,"path":r.get::<_,String>(2)?}))).map_err(|_|"storage")?;
    Ok(json!(rows.flatten().collect::<Vec<_>>()))
}
#[test]
fn undo_redo_conflict() {
    let tmp = tempfile::tempdir().unwrap();
    let dir = tmp.path();
    let file = dir.join("a.txt");
    fs::write(&file, "original").unwrap();
    let db = Connection::open_in_memory().unwrap();
    super::init(&db).unwrap();
    let mut copy = files::write(dir, "b.txt", b"updated", "hash").unwrap();
    copy["original"] = json!("a.txt");
    copy["originalHash"] = json!(files::hash(b"original"));
    let id = track(&db, "t", "r", dir.to_str().unwrap(), &copy).unwrap();
    operate(&db, id, "apply").unwrap();
    assert_eq!(fs::read(&file).unwrap(), b"updated");
    fs::write(&file, b"external").unwrap();
    assert!(operate(&db, id, "undo").is_err());
    assert_eq!(fs::read(&file).unwrap(), b"external");
    fs::write(&file, "updated").unwrap();
    operate(&db, id, "undo").unwrap();
    assert_eq!(fs::read(&file).unwrap(), b"original");
    operate(&db, id, "undo").unwrap();
    assert!(!dir.join("outputs/b.txt").exists());
    operate(&db, id, "restore").unwrap();
    assert_eq!(fs::read(dir.join("outputs/b.txt")).unwrap(), b"updated")
}

#[tauri::command]
pub fn recover(store: tauri::State<Store>, thread: String, dismiss: bool) -> Result<Value> {
    let db = store.db()?;
    if dismiss {
        let tx = db.unchecked_transaction().map_err(|_| "storage")?;
        tx.execute("DELETE FROM receipts WHERE thread=?", [&thread])
            .map_err(|_| "storage")?;
        tx.execute("DELETE FROM attempts WHERE thread=?", [&thread])
            .map_err(|_| "storage")?;
        tx.execute("DELETE FROM submissions WHERE thread=?", [&thread])
            .map_err(|_| "storage")?;
        tx.execute("DELETE FROM paused WHERE thread=?", [thread])
            .map_err(|_| "storage")?;
        tx.commit().map_err(|_| "storage")?;
        return Ok(Value::Null);
    }
    use rusqlite::OptionalExtension;
    let Some((run, provider, model, folder)) = db
        .query_row(
            "SELECT run,provider,model,folder FROM paused WHERE thread=?",
            [&thread],
            |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, String>(3)?,
                ))
            },
        )
        .optional()
        .map_err(|_| "storage")?
    else {
        return Ok(Value::Null);
    };
    let mut stmt = db
        .prepare("SELECT path,digest FROM changes WHERE thread=?1 AND (run=?2 OR run IN (SELECT run FROM attempts WHERE thread=?1 AND root=?2))")
        .map_err(|_| "storage")?;
    let rows = stmt
        .query_map(params![thread, run], |r| {
            Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))
        })
        .map_err(|_| "storage")?;
    let mut found = vec![];
    for row in rows {
        let (path, digest) = row.map_err(|_| "storage")?;
        let ok = files::root(&folder)
            .and_then(|dir| files::read(&dir, &path, 32 * 1024 * 1024))
            .is_ok_and(|bytes| files::hash(&bytes) == digest);
        found.push(json!({"path":path,"matches":ok}));
    }
    let pending = super::resume::pending(&db, &thread, &run)?;
    let known: bool = db
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM attempts WHERE run=?)",
            [&run],
            |r| r.get(0),
        )
        .map_err(|_| "storage")?;
    let uncertain: Option<String> = db
        .query_row(
            "SELECT origin FROM submissions WHERE thread=?",
            [thread],
            |r| r.get(0),
        )
        .optional()
        .map_err(|_| "storage")?;
    Ok(
        json!({"pending":pending,"known":known,"uncertain":uncertain,"files":found,"provider":provider,"model":model,"folder":folder,"run":run}),
    )
}
#[tauri::command]
pub fn export_json(path: String, data: Value) -> Result<()> {
    let p = Path::new(&path);
    if p.extension().and_then(|x| x.to_str()) != Some("json") {
        return Err("blocked".into());
    }
    files::root(p.parent().and_then(|x| x.to_str()).ok_or("blocked")?)?;
    let mut file = fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(p)
        .map_err(|_| "conflict")?;
    serde_json::to_writer_pretty(&mut file, &data).map_err(|_| "storage".into())
}
#[tauri::command]
pub fn relocate(store: tauri::State<Store>, id: i64, path: String) -> Result<Value> {
    let db = store.db()?;
    let (row, _) = get(&db, id)?;
    let p = Path::new(&path);
    let name = p.file_name().and_then(|v| v.to_str()).ok_or("blocked")?;
    let dir = files::root(s(&row["folder"]))?;
    if p.parent() != Some(&dir.join("outputs"))
        || p.extension() != Path::new(s(&row["path"])).extension()
    {
        return Err("blocked".into());
    }
    let new = format!("outputs/{name}");
    let bytes = files::read(&dir, &new, 32 * 1024 * 1024)?;
    if files::hash(&bytes) != s(&row["hash"]) {
        return Err("conflict".into());
    }
    db.execute("UPDATE changes SET path=? WHERE id=?", params![new, id])
        .map_err(|_| "storage")?;
    Ok(json!({"path":new}))
}
#[test]
fn v2_migrate() {
    let db = Connection::open_in_memory().unwrap();
    db.execute_batch("CREATE TABLE state(id INTEGER PRIMARY KEY,data TEXT NOT NULL); INSERT INTO state VALUES(1,'prior'); PRAGMA user_version=2;").unwrap();
    super::init(&db).unwrap();
    super::init(&db).unwrap();
    assert_eq!(
        db.query_row("SELECT data FROM state", [], |r| r.get::<_, String>(0))
            .unwrap(),
        "prior"
    );
    assert_eq!(
        db.query_row("PRAGMA user_version", [], |r| r.get::<_, i32>(0))
            .unwrap(),
        3
    )
}

#[tauri::command]
pub fn revoke_folder(store: tauri::State<Store>, folder: String) -> Result<()> {
    store
        .db()?
        .execute("DELETE FROM grants WHERE folder=?", [folder])
        .map_err(|_| "storage")?;
    Ok(())
}
#[tauri::command]
pub fn show_folder(folder: String) -> Result<()> {
    let dir = files::root(&folder)?;
    let _locks = files::pin(&dir)?;
    std::process::Command::new(super::host::win().join("explorer.exe"))
        .arg(dir)
        .spawn()
        .map_err(|_| "missing")?;
    Ok(())
}
