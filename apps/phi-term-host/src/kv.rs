//! phi.db kv (plugins/core/phidb.ts): the page layout lives under key "term-ui". Same schema and pragmas.
use rusqlite::{params, Connection};
use serde_json::Value;
use std::path::PathBuf;

pub fn phi_home() -> PathBuf {
    match std::env::var("PHI_HOME") {
        Ok(h) if !h.is_empty() => h.into(),
        _ => PathBuf::from(std::env::var("HOME").unwrap_or_default()).join(".phi"),
    }
}

fn open() -> rusqlite::Result<Connection> {
    let h = phi_home();
    let _ = std::fs::create_dir_all(&h);
    let db = Connection::open(h.join("phi.db"))?;
    db.busy_timeout(std::time::Duration::from_secs(5))?;
    db.pragma_update(None, "journal_mode", "WAL")?;
    db.pragma_update(None, "synchronous", "NORMAL")?;
    db.execute_batch(
        "CREATE TABLE IF NOT EXISTS kv(key TEXT PRIMARY KEY, value TEXT, updated INTEGER);
         CREATE TABLE IF NOT EXISTS log(id INTEGER PRIMARY KEY, at INTEGER, kind TEXT, data TEXT);
         CREATE INDEX IF NOT EXISTS log_kind_at ON log(kind, at);",
    )?;
    Ok(db)
}

pub fn get(key: &str) -> Value {
    open()
        .and_then(|db| {
            db.query_row("SELECT value FROM kv WHERE key=?", [key], |r| {
                r.get::<_, String>(0)
            })
        })
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or(Value::Object(Default::default()))
}

pub fn set(key: &str, v: &Value) {
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0);
    if let Ok(db) = open() {
        let _ = db.execute(
            "INSERT INTO kv(key,value,updated) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated=excluded.updated",
            params![key, v.to_string(), now],
        );
    }
}
