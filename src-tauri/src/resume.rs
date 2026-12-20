//! The first run owns the checkpoint until the chain completes or is dismissed.
//! Only non-sensitive operation fingerprints and file metadata are retained here.
use super::{agent::Options, files, json, network::s, Connection, Provider, Result, Value};
use rusqlite::{params, OptionalExtension};

pub fn migrate(db: &Connection) -> Result<()> {
    db.execute_batch(
        "CREATE TABLE IF NOT EXISTS attempts(
      run TEXT PRIMARY KEY,thread TEXT NOT NULL,root TEXT NOT NULL,scope TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS attempts_root ON attempts(thread,root);
      CREATE TABLE IF NOT EXISTS receipts(
      thread TEXT NOT NULL,root TEXT NOT NULL,signature TEXT NOT NULL,target TEXT NOT NULL,
      path TEXT NOT NULL,digest TEXT NOT NULL,PRIMARY KEY(thread,root,signature));",
    )
    .map_err(|_| "storage".into())
}
fn scope(p: &Provider) -> String {
    files::hash(
        json!([p.id, p.base, p.protocol, p.raw, p.extra["proxy"]])
            .to_string()
            .as_bytes(),
    )
}
pub fn begin(
    db: &mut Connection,
    o: &mut Options,
    id: &str,
    p: &Provider,
    model: &str,
) -> Result<()> {
    let tx = db.transaction().map_err(|_| "storage")?;
    let prior = tx
        .query_row(
            "SELECT run,provider,model,folder FROM paused WHERE thread=?",
            [&o.thread],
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
        .map_err(|_| "storage")?;
    let key = scope(p);
    if let Some((root, provider, previous, folder)) = prior {
        if !o.recovery || root != o.previous_run {
            return Err("paused".into());
        }
        if provider != p.id || previous != model || folder != o.folder {
            return Err("conflict".into());
        }
        let old: Option<String> = tx
            .query_row("SELECT scope FROM attempts WHERE run=?", [&root], |r| {
                r.get(0)
            })
            .optional()
            .map_err(|_| "storage")?;
        if old.as_ref().is_some_and(|v| v != &key) {
            return Err("conflict".into());
        }
        if o.resume_files {
            if old.is_none()
                || o.mode != "auto"
                || folder.is_empty()
                || !pending(&tx, &o.thread, &root)?.is_empty()
            {
                return Err("blocked".into());
            }
            let dir = files::root(&folder)?;
            let mut q=tx.prepare("SELECT path,digest FROM changes WHERE thread=? AND run IN (SELECT run FROM attempts WHERE root=? AND thread=?)").map_err(|_|"storage")?;
            let rows = q
                .query_map(params![o.thread, root, o.thread], |r| {
                    Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))
                })
                .map_err(|_| "storage")?;
            for row in rows {
                let (path, digest) = row.map_err(|_| "storage")?;
                if files::hash(&files::read(&dir, &path, 32 * 1024 * 1024)?) != digest {
                    return Err("conflict".into());
                }
            }
        }
    } else {
        if o.recovery || o.resume_files {
            return Err("paused".into());
        }
        if !o.active() {
            return Ok(());
        }
        o.previous_run = id.into();
        tx.execute(
            "INSERT INTO paused(thread,run,provider,model,folder) VALUES(?,?,?,?,?)",
            params![o.thread, id, p.id, model, o.folder],
        )
        .map_err(|_| "storage")?;
    }
    tx.execute(
        "INSERT INTO attempts(run,thread,root,scope) VALUES(?,?,?,?)",
        params![id, o.thread, o.previous_run, key],
    )
    .map_err(|_| "storage")?;
    tx.commit().map_err(|_| "storage".into())
}
pub fn pending(db: &Connection, thread: &str, root: &str) -> Result<Vec<String>> {
    let mut q=db.prepare("SELECT data FROM audit WHERE thread=? AND (json_extract(data,'$.run')=? OR json_extract(data,'$.run') IN (SELECT run FROM attempts WHERE thread=? AND root=?)) ORDER BY rowid").map_err(|_|"storage")?;
    let rows = q
        .query_map(params![thread, root, thread, root], |r| {
            r.get::<_, String>(0)
        })
        .map_err(|_| "storage")?;
    let mut open = std::collections::BTreeMap::new();
    for row in rows {
        let item: Value =
            serde_json::from_str(&row.map_err(|_| "storage")?).map_err(|_| "format")?;
        let key = (s(&item["run"]).to_owned(), item["op"].as_u64());
        match s(&item["kind"]) {
            "intent"
                if !matches!(
                    s(&item["name"]),
                    "list_directory" | "read_file" | "search_files" | "read_webpage" | "web_search"
                ) =>
            {
                open.insert(key, s(&item["name"]).to_string());
            }
            "result"
                if item["error"].is_null()
                    || matches!(
                        s(&item["error"]),
                        "denied"
                            | "blocked"
                            | "web_url"
                            | "web_domain"
                            | "web_network"
                            | "web_virtual"
                            | "browser_dns"
                            | "browser_virtual"
                            | "browser_address"
                            | "browser_launch"
                            | "browser_component"
                            | "browser_missing"
                            | "browser_control"
                            | "browser_redirect"
                            | "browser_redirect_limit"
                            | "browser_redirect_loop"
                            | "browser_busy"
                            | "browser_closed"
                            | "web_redirect"
                    ) =>
            {
                open.remove(&key);
            }
            _ => {}
        }
    }
    Ok(open.into_values().collect())
}
pub fn fingerprint(name: &str, args: &Value) -> Option<(String, String)> {
    let target = match name {
        "write_file" | "summarize_csv" => s(&args["path"]),
        "edit_file" => s(&args["copy"]),
        _ => return None,
    };
    let name_hash = files::hash(json!([name, args]).to_string().as_bytes());
    Some((
        name_hash,
        target.trim_start_matches("outputs/").to_lowercase(),
    ))
}
pub fn remember(db: &Connection, o: &Options, op: &(String, String), file: &Value) -> Result<()> {
    db.execute("INSERT OR IGNORE INTO receipts(thread,root,signature,target,path,digest) VALUES(?,?,?,?,?,?)",
        params![o.thread,o.previous_run,op.0,op.1,s(&file["path"]),s(&file["hash"])]).map_err(|_|"storage")?;
    Ok(())
}
pub fn reuse(db: &Connection, o: &Options, op: &(String, String)) -> Result<Option<Value>> {
    let row=db.query_row("SELECT signature,path,digest FROM receipts WHERE thread=? AND root=? AND (signature=? OR target=?) ORDER BY signature=? DESC LIMIT 1",
        params![o.thread,o.previous_run,op.0,op.1,op.0],|r|Ok((r.get::<_,String>(0)?,r.get::<_,String>(1)?,r.get::<_,String>(2)?))).optional().map_err(|_|"storage")?;
    let Some((sig, path, digest)) = row else {
        return Ok(None);
    };
    if sig != op.0 {
        return Err("conflict".into());
    }
    let data = files::read(&files::root(&o.folder)?, &path, 32 * 1024 * 1024)?;
    if files::hash(&data) != digest {
        return Err("conflict".into());
    }
    Ok(Some(
        json!({"path":path,"size":data.len(),"hash":digest,"verified":"hash","reused":true}),
    ))
}
#[test]
fn reuse_requires_identical_payload_and_bytes() {
    let db = Connection::open_in_memory().unwrap();
    migrate(&db).unwrap();
    let dir = tempfile::tempdir().unwrap();
    let o = Options {
        folder: dir.path().to_str().unwrap().into(),
        previous_run: "first".into(),
        thread: "t".into(),
        ..Default::default()
    };
    let f = files::write(dir.path(), "done.txt", b"done", "hash").unwrap();
    let op = fingerprint("write_file", &json!({"path":"done.txt","content":"done"})).unwrap();
    remember(&db, &o, &op, &f).unwrap();
    assert!(reuse(&db, &o, &op).unwrap().unwrap()["reused"] == true);
    assert!(reuse(&db, &o, &("different".into(), op.1.clone())).is_err());
    std::fs::write(dir.path().join("outputs/done.txt"), "changed").unwrap();
    assert!(reuse(&db, &o, &op).is_err());
}
