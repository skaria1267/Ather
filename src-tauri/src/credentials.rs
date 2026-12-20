use super::{json, secret, Provider, Result, State, Store};
use rusqlite::params;
fn scope(p: &Provider) -> String {
    json!([
        p.id,
        p.protocol,
        p.base,
        p.raw,
        p.auth,
        p.header,
        p.extra["proxy"]
    ])
    .to_string()
}
#[tauri::command]
pub fn stage_key(store: State<Store>, p: Provider, value: String) -> Result<String> {
    super::validate(&p)?;
    let value = value.trim();
    if value.is_empty() || value.len() > 8192 || value.chars().any(char::is_control) {
        return Err("key".into());
    }
    let blob = secret::encrypt(value)?;
    let db = store.db()?;
    db.execute(
        "DELETE FROM staged_keys WHERE expires<=unixepoch() OR provider=?",
        [&p.id],
    )
    .map_err(|_| "storage")?;
    db.query_row("INSERT INTO staged_keys(handle,provider,scope,cipher,expires) VALUES(lower(hex(randomblob(24))),?,?,?,unixepoch()+1200) RETURNING handle",params![p.id,scope(&p),blob],|r|r.get(0)).map_err(|_|"storage".into())
}
pub fn resolve(store: &Store, p: &Provider, handle: &str) -> Result<String> {
    let blob: Vec<u8> = store
        .db()?
        .query_row(
            "SELECT cipher FROM staged_keys WHERE handle=? AND scope=? AND expires>unixepoch()",
            params![handle, scope(p)],
            |r| r.get(0),
        )
        .map_err(|_| "rekey")?;
    secret::decrypt(&blob)
}
#[tauri::command]
pub fn discard_key(store: State<Store>, handle: String) -> Result<()> {
    store
        .db()?
        .execute("DELETE FROM staged_keys WHERE handle=?", [handle])
        .map_err(|_| "storage")?;
    Ok(())
}
