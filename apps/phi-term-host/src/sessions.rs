//! Pi sessions from the state event log (state/index.ts): `<root>/session/<id>.jsonl`, events `started` (pid, name, cwd,
//! parent), `busy`, `idle`, `ended`. The 300 most recently written files plus the parents they name, folded and cached
//! for PHI_TERM_SESSIONS_MS (default 3 s); folds are kept per file while its mtime is unchanged (as term-procs.ts).
use std::collections::HashMap;
use std::path::PathBuf;
use std::time::{Instant, SystemTime};

#[derive(Clone, Debug, Default, PartialEq)]
pub struct PiSession {
    pub id: String,
    pub name: Option<String>,
    pub cwd: Option<String>,
    pub parent: Option<String>,
    pub pid: Option<i64>,
    pub busy: bool,
    pub ended: bool,
    pub last_ts: f64,
}

const RECENT: usize = 300;

pub fn state_root() -> PathBuf {
    if let Ok(r) = std::env::var("STATE_EVENTS") {
        if !r.is_empty() {
            return r.into();
        }
    }
    let home = std::env::var("HOME").unwrap_or_default();
    PathBuf::from(home).join(if cfg!(target_os = "macos") {
        ".phi/state/events"
    } else {
        ".cache/mlkit/events"
    })
}

fn one(x: &str) -> bool {
    !x.is_empty() && x != "." && x != ".." && !x.contains('/') && !x.contains('\\')
}

/// One event, only the fields a fold needs (a session file can be several MB; nothing else is kept).
#[derive(serde::Deserialize)]
struct Ev {
    v: Option<i64>,
    ts: Option<f64>,
    #[serde(default)]
    event: String,
    pid: Option<f64>,
    name: Option<serde_json::Value>,
    cwd: Option<serde_json::Value>,
    parent: Option<serde_json::Value>,
}

fn fold_lines<I: Iterator<Item = String>>(id: &str, lines: I) -> PiSession {
    let mut evs: Vec<(f64, Ev)> = lines
        .filter_map(|l| serde_json::from_str::<Ev>(&l).ok())
        .filter(|e| e.v == Some(1) && e.ts.is_some_and(f64::is_finite))
        .map(|mut e| {
            if !matches!(e.event.as_str(), "started" | "busy" | "idle" | "ended") {
                e.event.clear();
                (e.name, e.cwd, e.parent) = (None, None, None);
            }
            (e.ts.unwrap_or(0.0), e)
        })
        .collect();
    evs.sort_by(|a, b| a.0.total_cmp(&b.0));
    let mut s = PiSession {
        id: id.to_string(),
        ..Default::default()
    };
    let txt = |v: Option<serde_json::Value>| v.and_then(|x| x.as_str().map(String::from));
    for (ts, e) in evs {
        s.last_ts = ts;
        match e.event.as_str() {
            "busy" => s.busy = true,
            "idle" => s.busy = false,
            "ended" => {
                s.ended = true;
                s.busy = false;
            }
            "started" => {
                s.ended = false;
                if let Some(p) = e.pid {
                    s.pid = Some(p as i64);
                }
                if let Some(v) = txt(e.name) {
                    s.name = Some(v);
                }
                if let Some(v) = txt(e.cwd) {
                    s.cwd = Some(v);
                }
                if let Some(v) = txt(e.parent) {
                    s.parent = Some(v);
                }
            }
            _ => {}
        }
    }
    s
}

#[cfg(test)]
pub fn fold_text(id: &str, text: &str) -> PiSession {
    fold_lines(id, text.lines().map(String::from))
}

#[derive(Default)]
pub struct Sessions {
    folds: HashMap<PathBuf, (SystemTime, PiSession)>,
    cache: Option<(Instant, Vec<PiSession>)>,
}

impl Sessions {
    fn fold(
        &mut self,
        dir: &std::path::Path,
        id: &str,
        at: Option<SystemTime>,
    ) -> Option<PiSession> {
        if !one(id) {
            return None;
        }
        let p = dir.join(format!("{id}.jsonl"));
        let at = at.or_else(|| std::fs::metadata(&p).and_then(|m| m.modified()).ok())?;
        if let Some((t, s)) = self.folds.get(&p) {
            if *t == at {
                return Some(s.clone());
            }
        }
        let s = match std::fs::File::open(&p) {
            Ok(f) => fold_lines(
                id,
                std::io::BufRead::lines(std::io::BufReader::new(f)).map_while(Result::ok),
            ),
            Err(_) => PiSession {
                id: id.to_string(),
                ..Default::default()
            },
        };
        self.folds.insert(p, (at, s.clone()));
        Some(s)
    }

    pub fn list(&mut self) -> Vec<PiSession> {
        let ttl = std::env::var("PHI_TERM_SESSIONS_MS")
            .ok()
            .and_then(|v| v.parse::<u64>().ok())
            .unwrap_or(3000);
        if let Some((at, l)) = &self.cache {
            if at.elapsed().as_millis() < ttl as u128 {
                return l.clone();
            }
        }
        let dir = state_root().join("session");
        let mut recent: Vec<(String, SystemTime)> = std::fs::read_dir(&dir)
            .into_iter()
            .flatten()
            .flatten()
            .filter_map(|e| {
                let n = e.file_name().to_string_lossy().into_owned();
                let id = n.strip_suffix(".jsonl")?.to_string();
                Some((id, e.metadata().and_then(|m| m.modified()).ok()?))
            })
            .collect();
        recent.sort_by_key(|x| std::cmp::Reverse(x.1));
        recent.truncate(RECENT);
        let mut by: HashMap<String, PiSession> = HashMap::new();
        for (id, at) in &recent {
            if let Some(s) = self.fold(&dir, id, Some(*at)) {
                by.insert(id.clone(), s);
            }
        }
        // A worker nests under its parent only when the parent is listed: add parents outside the window.
        let parents: Vec<String> = by
            .values()
            .filter_map(|s| s.parent.clone())
            .filter(|p| !by.contains_key(p))
            .collect();
        for p in parents {
            if let Some(s) = self.fold(&dir, &p, None) {
                if s.last_ts > 0.0 {
                    by.insert(p, s);
                }
            }
        }
        let mut list: Vec<PiSession> = by.into_values().collect();
        list.sort_by(|a, b| a.id.cmp(&b.id));
        if self.folds.len() > RECENT * 4 {
            let keep: std::collections::HashSet<PathBuf> = recent
                .iter()
                .map(|(id, _)| dir.join(format!("{id}.jsonl")))
                .collect();
            self.folds.retain(|k, _| keep.contains(k));
        }
        self.cache = Some((Instant::now(), list.clone()));
        list
    }

    /// Sessions still running: not ended and their process alive.
    pub fn live(&mut self) -> Vec<PiSession> {
        self.list()
            .into_iter()
            .filter(|s| !s.ended && s.pid.is_some_and(crate::procs::alive))
            .collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn fold_follows_started_busy_idle_ended() {
        let t = r#"{"v":1,"ts":2,"event":"busy"}
{"v":1,"ts":1,"event":"started","pid":42,"name":"n","cwd":"/w"}
{"v":2,"ts":3,"event":"ended"}
not json"#;
        let s = fold_text("a", t);
        assert_eq!(
            (s.pid, s.name.as_deref(), s.busy, s.ended, s.last_ts),
            (Some(42), Some("n"), true, false, 2.0)
        );
    }
}
