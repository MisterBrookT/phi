//! The terminal host (brook 12-11: "every tab is a terminal"; phi-perf 12-20: Rust, ~/.phi/workers/rust-hub.md phase 1).
//! One pty shell per tab, one WebSocket per attached page, a 4 MB ring per tab so a reloaded page gets what it missed.
//! Its own process (like a tmux server), so tabs outlive hub handoffs. It listens only on a unix socket (mode 0600); the
//! hub (plugins/remote/hub/term-proxy.ts) is the one door. Same protocol as the Node host it replaced:
//! HTTP `/tabs`, `/open-session`, `/history`, `/meta`, `/home`, `/ui`, `/open`, `/quit`, `/tabs/<id>[/info|git|files|close]`, `/hello`
//! (optionally under `/api/term`), headers `x-phi-hub` and `x-phi-host-code`; WebSocket `/ws/<tab>?from=n` whose first
//! text frame is `{"start","reset","seen"}`, then output (what comes before `seen` is a replay: answer nothing in it); page frames `{"t":"i","d"}` input and
//! `{"t":"r",cols,rows}` resize.
//! Exits: no hub alive for PHI_TERM_ORPHAN_GRACE_MS; no tab and idle PHI_TERM_IDLE_MS; no tab and a hub from another
//! release (its x-phi-host-code differs from this host's --code), checked every PHI_TERM_WATCH_MS. A tab opened by the
//! terminal view (`/open-session` with `device`) closes with no page connected: a shell after PHI_TERM_VIEW_MS, a view attached
//! to a Pi after 10 s at most; the Pi lives on.
//! A session's shell (`shell`) does too, but only when nothing runs in it.
mod kv;
mod procs;
mod sessions;

use futures_util::{SinkExt, StreamExt};
use http_body_util::{BodyExt, Full};
use hyper::body::{Bytes, Incoming};
use hyper::{Request, Response, StatusCode};
use hyper_util::rt::TokioIo;
use portable_pty::{ChildKiller, CommandBuilder, MasterPty, PtySize};
use procs::Proc;
use serde_json::{json, Value};
use sessions::{PiSession, Sessions};
use std::collections::{HashMap, HashSet, VecDeque};
use std::io::{Read, Write};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tokio::net::UnixListener;
use tokio::sync::mpsc::{unbounded_channel, UnboundedSender};
use tokio_tungstenite::tungstenite::protocol::frame::coding::CloseCode;
use tokio_tungstenite::tungstenite::protocol::{CloseFrame, Role};
use tokio_tungstenite::tungstenite::Message;
use tokio_tungstenite::WebSocketStream;

/// mimalloc, purging freed pages at once (purge_delay 0, set first thing in main):
/// system malloc kept a closed tab's ring and socket buffers, 15 MB with no tab open in the 12-20 live check; this way
/// the host goes back to ~2 MB after each closed tab (3 rounds of a 3 MB tab measured, no growth).
#[global_allocator]
static GLOBAL: mimalloc::MiMalloc = mimalloc::MiMalloc;

const SHELLS: [&str; 7] = ["zsh", "bash", "fish", "sh", "-zsh", "-bash", "login"];
const UI_KEY: &str = "term-ui";

fn now_ms() -> f64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as f64)
        .unwrap_or(0.0)
}
fn env_num(k: &str, d: u64) -> u64 {
    std::env::var(k)
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(d)
}
/// Offsets in the protocol count UTF-16 units, as the page's JavaScript strings do.
fn u16len(s: &str) -> usize {
    s.encode_utf16().count()
}

enum Out {
    Text(String),
    Close,
}

struct Tab {
    id: String,
    pid: i64,
    writer: Box<dyn Write + Send>,
    master: Box<dyn MasterPty + Send>,
    killer: Box<dyn ChildKiller + Send + Sync>,
    chunks: VecDeque<String>,
    size: usize,
    total: usize,
    /// How far a page has been sent the output. What it asks of a terminal up to here has its answer: a replay must not get one again.
    seen: usize,
    clients: HashMap<u64, UnboundedSender<Out>>,
    cwd: String,
    created: f64,
    last_out: f64,
    view: bool,
    osc: Option<String>,
    was_running: bool,
    done_at: f64,
    cmd: Option<String>,
    /// The device whose terminal view opened it (`/open-session` with `device`): its next open gets this tab back.
    device: Option<String>,
    /// When its last page left (or it was made): a device's tab nobody watches for PHI_TERM_VIEW_MS closes.
    left: Instant,
    /// Asked to close: SIGHUP is sent, SIGKILL follows.
    closing: bool,
}

struct Host {
    tabs: HashMap<String, Tab>,
    next_id: u64,
    next_client: u64,
    last_use: Instant,
    hubs: HashSet<i64>,
    wanted: String,
    sessions: Sessions,
    roots: HashMap<String, Option<String>>,
    meta: Option<(Instant, Value)>,
}
type Shared = Arc<Mutex<Host>>;

struct Opts {
    socket: String,
    parent: Option<i64>,
    code: String,
    ring: usize,
}

/// Primary Device Attributes queries (ESC [ c, ESC [ 0 c) in a chunk: how many, and the chunk without them.
/// brook 12-20: fish asks at start and warns after 2 s without an answer. A tab's shell starts before a page
/// attaches, so the host answers every one itself (as tmux does for its clients) and passes none on: a page never
/// answers twice, nor answers a replayed old one into the shell as typed text.
const DA1_REPLY: &str = "\x1b[?62;22c";
fn strip_da1(d: &str) -> (usize, String) {
    let n = d.matches("\x1b[c").count() + d.matches("\x1b[0c").count();
    if n == 0 {
        return (0, d.to_string());
    }
    (n, d.replace("\x1b[0c", "").replace("\x1b[c", ""))
}

/// OSC 0/1/2 titles in a chunk (pi sets "π - name - cwd"): the last one.
fn osc_title(d: &str) -> Option<String> {
    let mut last = None;
    let mut rest = d;
    while let Some(i) = rest.find("\x1b]") {
        let after = &rest[i + 2..];
        let b = after.as_bytes();
        if b.len() >= 2 && matches!(b[0], b'0' | b'1' | b'2') && b[1] == b';' {
            let body = &after[2..];
            let end = body.find(['\x07', '\x1b']);
            if let Some(e) = end {
                let term_ok = body.as_bytes()[e] == 0x07 || body[e..].starts_with("\x1b\\");
                if term_ok {
                    last = Some(body[..e].to_string());
                }
            }
        }
        rest = after;
    }
    last
}

fn create_tab(
    host: &Shared,
    o: &Arc<Opts>,
    cwd: Option<String>,
    cmd: Option<String>,
    view: bool,
    typed: Option<String>,
) -> Result<(String, String), String> {
    let home = std::env::var("HOME").unwrap_or_else(|_| "/".into());
    let cwd = cwd
        .filter(|c| std::path::Path::new(c).exists())
        .unwrap_or(home);
    let shell = std::env::var("SHELL").unwrap_or_else(|_| "/bin/zsh".into());
    let pair = portable_pty::native_pty_system()
        .openpty(PtySize {
            rows: 30,
            cols: 100,
            ..Default::default()
        })
        .map_err(|e| e.to_string())?;
    let mut c = CommandBuilder::new(&shell);
    match &cmd {
        Some(x) => c.args(["-lc", x]),
        None => c.args(["-l"]),
    }
    c.cwd(&cwd);
    c.env("TERM", "xterm-256color");
    c.env("COLORTERM", "truecolor");
    c.env("TERM_PROGRAM", "phi");
    let mut child = pair.slave.spawn_command(c).map_err(|e| e.to_string())?;
    drop(pair.slave);
    let pid = child.process_id().map(i64::from).unwrap_or(0);
    let killer = child.clone_killer();
    let mut reader = pair.master.try_clone_reader().map_err(|e| e.to_string())?;
    let mut writer = pair.master.take_writer().map_err(|e| e.to_string())?;
    if let Some(t) = typed {
        let _ = writer.write_all(t.as_bytes());
    }
    let id = {
        let mut h = host.lock().unwrap();
        let id = h.next_id.to_string();
        h.next_id += 1;
        let now = now_ms();
        h.tabs.insert(
            id.clone(),
            Tab {
                id: id.clone(),
                pid,
                writer,
                master: pair.master,
                killer,
                chunks: VecDeque::new(),
                size: 0,
                total: 0,
                seen: 0,
                clients: HashMap::new(),
                cwd: cwd.clone(),
                created: now,
                last_out: now,
                view,
                osc: None,
                was_running: false,
                done_at: 0.0,
                cmd,
                device: None,
                left: Instant::now(),
                closing: false,
            },
        );
        id
    };
    // Output: a thread per pty (blocking reads), UTF-8 decoded across chunk edges.
    let (h2, id2, ring) = (host.clone(), id.clone(), o.ring);
    std::thread::spawn(move || {
        let (mut buf, mut carry) = (vec![0u8; 16 * 1024], Vec::<u8>::new());
        loop {
            let n = match reader.read(&mut buf) {
                Ok(0) | Err(_) => break,
                Ok(n) => n,
            };
            carry.extend_from_slice(&buf[..n]);
            let valid = match std::str::from_utf8(&carry) {
                Ok(_) => carry.len(),
                Err(e) if e.error_len().is_none() => e.valid_up_to(),
                Err(e) => e.valid_up_to() + e.error_len().unwrap_or(1),
            };
            let d = String::from_utf8_lossy(&carry[..valid]).into_owned();
            carry.drain(..valid);
            if d.is_empty() {
                continue;
            }
            let mut h = h2.lock().unwrap();
            let Some(t) = h.tabs.get_mut(&id2) else { break };
            let (asked, kept) = strip_da1(&d);
            if asked > 0 {
                let _ = t.writer.write_all(DA1_REPLY.repeat(asked).as_bytes());
                let _ = t.writer.flush();
            }
            let d = kept;
            if d.is_empty() {
                continue;
            }
            let len = u16len(&d);
            t.size += len;
            t.total += len;
            t.last_out = now_ms();
            if let Some(title) = osc_title(&d) {
                t.osc = Some(title);
            }
            t.chunks.push_back(d.clone());
            while t.size > ring && t.chunks.len() > 1 {
                let gone = t.chunks.pop_front().unwrap();
                t.size -= u16len(&gone);
            }
            t.clients
                .retain(|_, c| c.send(Out::Text(d.clone())).is_ok());
            if !t.clients.is_empty() {
                t.seen = t.total;
            }
        }
    });
    // Exit: close the tab's sockets with 4000 "exit" and drop the tab.
    let (h3, id3) = (host.clone(), id.clone());
    std::thread::spawn(move || {
        let _ = child.wait();
        if let Some(t) = h3.lock().unwrap().tabs.remove(&id3) {
            for c in t.clients.values() {
                let _ = c.send(Out::Close);
            }
        }
    });
    Ok((id, cwd))
}

fn is_pi(p: &Proc) -> bool {
    if p.comm == "pi" {
        return true;
    }
    let two: Vec<&str> = p.args.split_whitespace().take(2).collect();
    two.iter().any(|w| *w == "pi" || w.ends_with("/pi"))
}
fn fg_of(procs: &[Proc]) -> Option<&Proc> {
    procs
        .iter()
        .rev()
        .find(|p| !SHELLS.contains(&p.comm.as_str()) && !p.args.starts_with('('))
        .or(procs.first())
}
fn program_of(fg: Option<&Proc>, pi: Option<&Proc>) -> Value {
    if pi.is_some() {
        return json!("pi");
    }
    match fg {
        Some(f) if !SHELLS.contains(&f.comm.as_str()) => json!(f.comm),
        _ => Value::Null,
    }
}
fn session_of(all: &[PiSession], procs: &[Proc]) -> Option<Value> {
    let by: HashMap<i64, &PiSession> = all
        .iter()
        .filter(|s| !s.ended)
        .filter_map(|s| s.pid.map(|p| (p, s)))
        .collect();
    let s = procs.iter().find_map(|p| by.get(&p.pid))?;
    let parent_name = s
        .parent
        .as_ref()
        .and_then(|p| all.iter().find(|x| &x.id == p))
        .and_then(|x| x.name.clone());
    Some(
        json!({ "id": s.id, "name": s.name, "parent": s.parent, "parentName": parent_name, "busy": s.busy }),
    )
}

/// One tab's row for the sidebar and details panel (term-host.ts describe()).
fn describe(
    t: &mut Tab,
    procs: &[Proc],
    where_: &HashMap<i64, String>,
    roots: &HashMap<String, Option<String>>,
    all: &[PiSession],
) -> Value {
    let fg = fg_of(procs);
    let pi = procs.iter().find(|p| is_pi(p));
    let sess = session_of(all, procs);
    let key = pi.or(fg).map(|p| p.pid).unwrap_or(t.pid);
    let cwd = where_.get(&key).cloned().unwrap_or_else(|| t.cwd.clone());
    let running = match &sess {
        Some(s) => s["busy"].as_bool().unwrap_or(false),
        None => {
            pi.is_none()
                && fg.is_some_and(|f| !SHELLS.contains(&f.comm.as_str()))
                && now_ms() - t.last_out < 1500.0
        }
    };
    if t.was_running && !running {
        t.done_at = now_ms();
    }
    t.was_running = running;
    let folder = std::path::Path::new(&cwd)
        .file_name()
        .map(|f| f.to_string_lossy().into_owned())
        .unwrap_or_default();
    let session = sess.map(|s| json!({ "id": s["id"], "name": s["name"], "parent": s["parent"], "parentName": s["parentName"] }));
    json!({
        "id": t.id, "created": t.created, "updated": t.last_out, "cwd": cwd, "root": roots.get(&cwd).cloned().flatten(), "folder": folder,
        "program": program_of(fg, pi), "osc": t.osc, "running": running, "doneAt": t.done_at, "session": session,
        "procs": procs.iter().map(|p| json!({ "pid": p.pid, "comm": p.comm, "etime": p.etime })).collect::<Vec<_>>(),
    })
}

/// The tmux servers a session may live on, as the arguments that pick each (plugins/core/tmux-server.ts has the same rule):
/// PHI_TMUX_SOCKET alone when set; in a test process (PHI_HERMETIC) without it none, never the live server.
fn tmux_servers(socket: Option<String>, test: bool) -> Vec<Vec<String>> {
    match socket.filter(|s| !s.is_empty()) {
        Some(s) => vec![vec!["-S".into(), s]],
        None if test => vec![],
        None => vec![
            vec!["-L".into(), "phi-hub".into()],
            vec!["-L".into(), "phi".into()],
            vec![],
        ],
    }
}

/// `tmux [-L name | -S path] attach -t name`: the server's arguments and the session's name; None for any other command.
fn attach_target(cmd: &str) -> Option<(Vec<String>, String)> {
    let w: Vec<&str> = cmd.split_whitespace().collect();
    let at = if matches!(w.get(1), Some(&"-L") | Some(&"-S")) {
        3
    } else {
        1
    }
    .min(w.len());
    let (server, rest) = (&w[1.min(at)..at], &w[at..]);
    if w.first() != Some(&"tmux")
        || !matches!(rest.first(), Some(&"attach") | Some(&"attach-session"))
        || rest.get(1) != Some(&"-t")
        || rest.len() < 3
    {
        return None;
    }
    let name = rest[2..].join(" ").trim_matches('"').to_string();
    Some((server.iter().map(|s| s.to_string()).collect(), name))
}

/// The rows tmux's bar takes and where (options `status` and `status-position`), or null when tmux did not say: the page
/// then hides nothing.
fn bar(status: &str, position: &str) -> Value {
    let rows = match status {
        "off" => 0,
        "on" => 1,
        n => match n.parse() {
            Ok(n @ 2..=5) => n,
            _ => return Value::Null,
        },
    };
    json!({ "rows": rows, "top": position == "top" })
}

/// What a session's pane shows and its history, with colours: read only, the session and its other clients do not notice.
async fn history(cmd: &str) -> Option<String> {
    let (server, name) = attach_target(cmd)?;
    let at = format!("={name}:");
    let mut args: Vec<&str> = server.iter().map(String::as_str).collect();
    args.extend(["capture-pane", "-e", "-N", "-p", "-S", "-5000", "-t", &at]);
    Some(procs::run("tmux", &args, None).await).filter(|s| !s.is_empty())
}

/// A tab attached to a tmux session shows processes of tmux's server: those of the session's panes.
async fn attached_panes(cmd: Option<&str>, all: &HashMap<i64, Proc>) -> Vec<Proc> {
    let Some((server, name)) = cmd.and_then(attach_target) else {
        return vec![];
    };
    let mut args: Vec<&str> = server.iter().map(String::as_str).collect();
    args.extend(["list-panes", "-s", "-t", &name, "-F", "#{pane_pid}"]);
    let out = procs::run("tmux", &args, None).await;
    out.lines()
        .filter_map(|l| l.trim().parse::<i64>().ok())
        .flat_map(|p| procs::tree(p, all))
        .collect()
}

async fn meta_now(host: &Shared) -> Value {
    let all = procs::proc_table().await;
    let list: Vec<(String, i64)> = {
        host.lock()
            .unwrap()
            .tabs
            .values()
            .filter(|t| !t.view)
            .map(|t| (t.id.clone(), t.pid))
            .collect()
    };
    let mut list = list;
    list.sort_by_key(|(id, _)| id.parse::<u64>().unwrap_or(0));
    let trees: Vec<Vec<Proc>> = list
        .iter()
        .map(|(_, pid)| procs::tree(*pid, &all))
        .collect();
    let pids: Vec<i64> = trees
        .iter()
        .filter_map(|p| p.iter().find(|x| is_pi(x)).or(fg_of(p)).map(|x| x.pid))
        .collect();
    let where_ = procs::cwds(&pids).await;
    let need: Vec<String> = {
        let h = host.lock().unwrap();
        where_
            .values()
            .filter(|c| !h.roots.contains_key(*c))
            .cloned()
            .collect::<HashSet<_>>()
            .into_iter()
            .collect()
    };
    for c in need {
        let r = procs::git_root(&c).await;
        host.lock().unwrap().roots.insert(c, r);
    }
    let mut h = host.lock().unwrap();
    let sess = h.sessions.list();
    let roots = h.roots.clone();
    let mut tabs_out = vec![];
    for ((id, _), tree) in list.iter().zip(trees.iter()) {
        if let Some(t) = h.tabs.get_mut(id) {
            tabs_out.push(describe(t, tree, &where_, &roots, &sess));
        }
    }
    let in_tabs: HashSet<String> = tabs_out
        .iter()
        .filter_map(|t| t["session"]["id"].as_str().map(String::from))
        .collect();
    let outside: Vec<Value> = h
        .sessions
        .live()
        .into_iter()
        .filter(|s| !in_tabs.contains(&s.id))
        .map(|s| json!({ "id": s.id, "name": s.name, "cwd": s.cwd, "parent": s.parent, "busy": s.busy, "started": s.last_ts * 1000.0, "pid": s.pid }))
        .collect();
    json!({ "tabs": tabs_out, "sessions": outside })
}

async fn meta(host: &Shared) -> Value {
    if let Some((at, v)) = &host.lock().unwrap().meta {
        if at.elapsed() < Duration::from_secs(1) {
            return v.clone();
        }
    }
    let v = meta_now(host).await;
    host.lock().unwrap().meta = Some((Instant::now(), v.clone()));
    v
}

/// The terminal view's session: which page window asks, and the Pi's pid and cwd, filled in by the hub (term-proxy.ts).
struct View {
    device: String,
    pid: i64,
    cwd: Option<String>,
}

/// Open an outside session here: attach when it runs in tmux, else a shell in its cwd with `pi --session <id>` typed.
/// With `view` (the terminal view in the middle of the page): one tab per device and session, reused on every open and
/// kept off the tab list; a session outside tmux is refused, so no second Pi can start on it.
async fn open_session(
    host: &Shared,
    o: &Arc<Opts>,
    id: &str,
    view: Option<View>,
) -> Result<((String, String), Value), (u16, &'static str)> {
    const FAILED: (u16, &str) = (500, "could not open a terminal");
    // One view opens at a time: two opens at once would both miss the tab to reuse.
    static OPENING: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
    let _one = match &view {
        Some(_) => Some(OPENING.lock().await),
        None => None,
    };
    let (pid, cwd) = match &view {
        Some(v) => (Some(v.pid), v.cwd.clone()),
        None => {
            let mut h = host.lock().unwrap();
            let s = h.sessions.list().into_iter().find(|x| x.id == id);
            s.map(|s| (s.pid, s.cwd)).ok_or((404, "no such session"))?
        }
    };
    let device = view.map(|v| v.device);
    let all = procs::proc_table().await;
    let mut chain = vec![];
    let mut p = pid.and_then(|x| all.get(&x));
    while let Some(x) = p {
        if chain.len() >= 30 {
            break;
        }
        chain.push(x.pid);
        p = all.get(&x.ppid);
    }
    if chain
        .iter()
        .any(|pid| all.get(pid).is_some_and(|x| x.comm == "tmux"))
    {
        for server in tmux_servers(
            std::env::var("PHI_TMUX_SOCKET").ok(),
            std::env::var_os("PHI_HERMETIC").is_some(),
        ) {
            let mut args: Vec<&str> = server.iter().map(String::as_str).collect();
            // In a format an option has its effective value: the session's own, or the global one it inherits.
            args.extend([
                "list-panes",
                "-a",
                "-F",
                "#{pane_pid} #{status} #{status-position} #{session_name}",
            ]);
            for line in procs::run("tmux", &args, None).await.lines() {
                let mut it = line.splitn(4, ' ');
                let (Some(pid), Some(status), Some(position), Some(name)) =
                    (it.next(), it.next(), it.next(), it.next())
                else {
                    continue;
                };
                if !name.is_empty() && chain.contains(&pid.parse::<i64>().unwrap_or(-1)) {
                    let sockarg = server.iter().map(|s| format!("{s} ")).collect::<String>();
                    let cmd = format!(
                        "tmux {sockarg}attach -t {}",
                        serde_json::to_string(name).unwrap_or_default()
                    );
                    if device.is_some() {
                        if let Some(t) = host
                            .lock()
                            .unwrap()
                            .tabs
                            .values_mut()
                            .find(|t| t.device == device && t.cmd.as_ref() == Some(&cmd))
                        {
                            t.left = Instant::now();
                            return Ok(((t.id.clone(), t.cwd.clone()), bar(status, position)));
                        }
                    }
                    let made = create_tab(host, o, cwd.clone(), Some(cmd), device.is_some(), None)
                        .map_err(|_| FAILED)?;
                    if let Some(t) = host.lock().unwrap().tabs.get_mut(&made.0) {
                        t.device = device;
                    }
                    return Ok((made, bar(status, position)));
                }
            }
        }
    }
    if device.is_some() {
        return Err((409, "not in tmux"));
    }
    create_tab(
        host,
        o,
        cwd,
        None,
        false,
        Some(format!("pi --session {id}")),
    )
    .map(|made| (made, Value::Null))
    .map_err(|_| FAILED)
}

/// The shell of a session (`/open-session` with `shell`): one per session in its folder, the same one for every page and
/// device, so what runs in it is always found again. It never holds a Pi of its own.
fn open_shell(
    host: &Shared,
    o: &Arc<Opts>,
    id: &str,
    cwd: Option<String>,
) -> Result<(String, String), (u16, &'static str)> {
    static OPENING: Mutex<()> = Mutex::new(());
    let _one = OPENING.lock().unwrap();
    let device = Some(format!("shell:{id}"));
    if let Some(t) = host
        .lock()
        .unwrap()
        .tabs
        .values_mut()
        .find(|t| t.device == device && t.cmd.is_none() && !t.closing)
    {
        t.left = Instant::now();
        return Ok((t.id.clone(), t.cwd.clone()));
    }
    let made = create_tab(host, o, cwd, None, true, None)
        .map_err(|_| (500, "could not open a terminal"))?;
    if let Some(t) = host.lock().unwrap().tabs.get_mut(&made.0) {
        t.device = device;
    }
    Ok(made)
}

fn reply(code: u16, v: Value) -> Response<Full<Bytes>> {
    Response::builder()
        .status(code)
        .header("content-type", "application/json")
        .body(Full::new(Bytes::from(v.to_string())))
        .unwrap()
}

async fn tab_route(host: &Shared, path: &str, q: &HashMap<String, String>) -> (u16, Value) {
    let parts: Vec<&str> = path.trim_start_matches('/').split('/').collect();
    let ok_shape = parts.first() == Some(&"tabs")
        && parts
            .get(1)
            .is_some_and(|x| !x.is_empty() && x.chars().all(|c| c.is_ascii_digit()))
        && (parts.len() == 2
            || (parts.len() == 3 && ["info", "git", "files", "close"].contains(&parts[2])));
    if !ok_shape {
        return (404, json!({ "error": "not found" }));
    }
    let (id, sub) = (parts[1], parts.get(2).copied());
    if sub == Some("close") {
        if let Some(t) = host.lock().unwrap().tabs.get_mut(id) {
            close_tab(host, t);
        }
        return (200, json!({ "ok": true }));
    }
    let Some((pid, cmd)) = host
        .lock()
        .unwrap()
        .tabs
        .get(id)
        .map(|t| (t.pid, t.cmd.clone()))
    else {
        return (404, json!({ "error": "not found" }));
    };
    let all = procs::proc_table().await;
    let own = procs::tree(pid, &all);
    let sess = { host.lock().unwrap().sessions.list() };
    let procs_ = if session_of(&sess, &own).is_some() {
        own
    } else {
        [own, attached_panes(cmd.as_deref(), &all).await].concat()
    };
    let key = procs_
        .iter()
        .find(|p| is_pi(p))
        .or(fg_of(&procs_))
        .map(|p| p.pid)
        .unwrap_or(pid);
    let where_ = procs::cwds(&[key]).await;
    let d = {
        let mut h = host.lock().unwrap();
        let roots = h.roots.clone();
        match h.tabs.get_mut(id) {
            Some(t) => describe(t, &procs_, &where_, &roots, &sess),
            None => return (404, json!({ "error": "not found" })),
        }
    };
    let cwd = d["cwd"].as_str().unwrap_or("").to_string();
    match sub {
        None => (200, json!({ "id": id, "cwd": cwd })),
        Some("info") => {
            let mut d = d;
            d["ports"] =
                json!(procs::ports(&procs_.iter().map(|p| p.pid).collect::<Vec<_>>()).await);
            (200, d)
        }
        Some("git") => (200, procs::git(&cwd).await),
        _ => {
            let dir = std::path::Path::new(&cwd).join(
                q.get("dir")
                    .map(String::as_str)
                    .filter(|d| !d.is_empty())
                    .unwrap_or("."),
            );
            let dir = normalize(&dir);
            (200, json!({ "dir": dir, "entries": procs::files(&dir) }))
        }
    }
}

/// path.resolve: absolute, with . and .. folded.
fn normalize(p: &std::path::Path) -> String {
    let mut out: Vec<String> = vec![];
    for c in p.components() {
        match c {
            std::path::Component::ParentDir => {
                out.pop();
            }
            std::path::Component::Normal(x) => out.push(x.to_string_lossy().into_owned()),
            _ => {}
        }
    }
    format!("/{}", out.join("/"))
}

fn query(q: Option<&str>) -> HashMap<String, String> {
    q.unwrap_or("")
        .split('&')
        .filter_map(|kv| {
            let mut it = kv.splitn(2, '=');
            let k = it.next()?;
            (!k.is_empty()).then(|| (pct(k), pct(it.next().unwrap_or(""))))
        })
        .collect()
}
fn pct(s: &str) -> String {
    let b = s.replace('+', " ").into_bytes();
    let (mut out, mut i) = (vec![], 0);
    while i < b.len() {
        if b[i] == b'%' && i + 2 < b.len() {
            if let Ok(v) =
                u8::from_str_radix(std::str::from_utf8(&b[i + 1..i + 3]).unwrap_or("zz"), 16)
            {
                out.push(v);
                i += 3;
                continue;
            }
        }
        out.push(b[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn heard(host: &Shared, req: &Request<Incoming>) {
    let mut h = host.lock().unwrap();
    h.last_use = Instant::now();
    if let Some(p) = req
        .headers()
        .get("x-phi-hub")
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.parse::<i64>().ok())
    {
        if p > 0 {
            h.hubs.insert(p);
        }
    }
    if let Some(c) = req
        .headers()
        .get("x-phi-host-code")
        .and_then(|v| v.to_str().ok())
    {
        if !c.is_empty() {
            h.wanted = c.to_string();
        }
    }
}

async fn handle(
    host: Shared,
    o: Arc<Opts>,
    stop: UnboundedSender<()>,
    req: Request<Incoming>,
) -> Result<Response<Full<Bytes>>, hyper::Error> {
    heard(&host, &req);
    if req.uri().path() == "/hello" {
        return Ok(reply(200, json!({ "ok": true })));
    }
    let path = req
        .uri()
        .path()
        .strip_prefix("/api/term")
        .unwrap_or(req.uri().path())
        .to_string();
    if hyper_tungstenite_like::is_upgrade(&req) {
        return Ok(ws_upgrade(host, req, &path));
    }
    let q = query(req.uri().query());
    let method = req.method().as_str().to_string();
    let body = req
        .into_body()
        .collect()
        .await
        .map(|b| b.to_bytes())
        .unwrap_or_default();
    let parse = || -> Result<Value, String> {
        if body.is_empty() {
            Ok(json!({}))
        } else {
            serde_json::from_slice(&body).map_err(|e| e.to_string())
        }
    };
    let out: Result<(u16, Value), String> = async {
        Ok(match (method.as_str(), path.as_str()) {
            ("GET", "/tabs") => {
                let h = host.lock().unwrap();
                let mut v: Vec<(u64, Value)> = h
                    .tabs
                    .values()
                    .filter(|t| !t.view)
                    .map(|t| {
                        (
                            t.id.parse().unwrap_or(0),
                            json!({ "id": t.id, "cwd": t.cwd }),
                        )
                    })
                    .collect();
                v.sort_by_key(|x| x.0);
                (200, json!(v.into_iter().map(|x| x.1).collect::<Vec<_>>()))
            }
            ("POST", "/tabs") => {
                let a = parse()?;
                let from = a["from"]
                    .as_str()
                    .map(String::from)
                    .or_else(|| a["from"].as_i64().map(|n| n.to_string()));
                let from_pid = from.and_then(|f| host.lock().unwrap().tabs.get(&f).map(|t| t.pid));
                let cwd = match (a["cwd"].as_str(), from_pid) {
                    (Some(c), _) => Some(c.to_string()),
                    (None, Some(p)) => procs::cwds(&[p]).await.remove(&p),
                    _ => None,
                };
                let (id, cwd) = create_tab(
                    &host,
                    &o,
                    cwd,
                    a["cmd"].as_str().map(String::from),
                    a["view"].as_bool().unwrap_or(false),
                    None,
                )?;
                (200, json!({ "id": id, "cwd": cwd }))
            }
            ("POST", "/open-session") => {
                let a = parse()?;
                let id = a["id"]
                    .as_str()
                    .map(String::from)
                    .unwrap_or_else(|| a["id"].to_string());
                if a["shell"] == true {
                    // The hub fills in the folder of a session it knows; without one there is nothing to open.
                    let Some(cwd) = a["cwd"].as_str().map(String::from) else {
                        return Ok((404, json!({ "error": "no such session" })));
                    };
                    return Ok(match open_shell(&host, &o, &id, Some(cwd)) {
                        Ok((id, cwd)) => (200, json!({ "id": id, "cwd": cwd })),
                        Err((code, e)) => (code, json!({ "error": e })),
                    });
                }
                let view = match (a["device"].as_str(), a["pid"].as_i64()) {
                    (Some(d), Some(pid)) => Some(View {
                        device: d.into(),
                        pid,
                        cwd: a["cwd"].as_str().map(String::from),
                    }),
                    (Some(_), None) => return Ok((404, json!({ "error": "no such session" }))),
                    _ => None,
                };
                match open_session(&host, &o, &id, view).await {
                    Ok(((id, cwd), bar)) => (200, json!({ "id": id, "cwd": cwd, "bar": bar })),
                    Err((code, e)) => (code, json!({ "error": e })),
                }
            }
            ("POST", "/history") => {
                let id = parse()?["id"].as_str().unwrap_or("").to_string();
                let cmd = host
                    .lock()
                    .unwrap()
                    .tabs
                    .get(&id)
                    .and_then(|t| t.cmd.clone());
                match history(cmd.as_deref().unwrap_or("")).await {
                    Some(text) => (200, json!({ "text": text })),
                    None => (404, json!({ "error": "no history" })),
                }
            }
            ("GET", "/meta") => (200, meta(&host).await),
            ("GET", "/home") => (
                200,
                json!({ "home": std::env::var("HOME").unwrap_or_default() }),
            ),
            ("GET", "/ui") => (200, kv::get(UI_KEY)),
            ("POST", "/ui") => {
                let a = parse()?;
                let mut cur = kv::get(UI_KEY);
                if let (Some(c), Some(n)) = (cur.as_object_mut(), a.as_object()) {
                    for (k, v) in n {
                        c.insert(k.clone(), v.clone());
                    }
                }
                kv::set(UI_KEY, &cur);
                (200, json!({ "ok": true }))
            }
            ("POST", "/open") => {
                let a = parse()?;
                match a["path"].as_str().filter(|p| p.starts_with('/')) {
                    None => (400, json!({ "error": "absolute path needed" })),
                    Some(p) => {
                        let args: Vec<String> = match a["app"].as_str() {
                            Some("finder") => vec!["-R".into(), p.into()],
                            Some(app) if !app.is_empty() => vec!["-a".into(), app.into(), p.into()],
                            _ => vec![p.into()],
                        };
                        let _ = tokio::process::Command::new("open").args(args).spawn();
                        (200, json!({ "ok": true }))
                    }
                }
            }
            ("POST", "/quit") => {
                let _ = stop.send(());
                (200, json!({ "ok": true }))
            }
            _ => tab_route(&host, &path, &q).await,
        })
    }
    .await;
    let _ = o;
    Ok(match out {
        Ok((c, v)) => reply(c, v),
        Err(e) => reply(400, json!({ "error": e })),
    })
}

mod hyper_tungstenite_like {
    use hyper::Request;
    pub fn is_upgrade<B>(req: &Request<B>) -> bool {
        let h = req.headers();
        h.get("upgrade")
            .and_then(|v| v.to_str().ok())
            .is_some_and(|v| v.eq_ignore_ascii_case("websocket"))
    }
}

fn ws_upgrade(host: Shared, mut req: Request<Incoming>, path: &str) -> Response<Full<Bytes>> {
    let tab = path
        .strip_prefix("/ws/")
        .filter(|x| !x.is_empty() && x.chars().all(|c| c.is_ascii_digit()))
        .map(String::from);
    let key = req
        .headers()
        .get("sec-websocket-key")
        .map(|k| tokio_tungstenite::tungstenite::handshake::derive_accept_key(k.as_bytes()));
    let (Some(tab), Some(accept)) = (tab, key) else {
        return reply(400, json!({ "error": "bad upgrade" }));
    };
    if !host.lock().unwrap().tabs.contains_key(&tab) {
        return reply(404, json!({ "error": "not found" }));
    }
    let from: i64 = query(req.uri().query())
        .get("from")
        .and_then(|v| v.parse().ok())
        .unwrap_or(-1);
    let on = hyper::upgrade::on(&mut req);
    tokio::spawn(async move {
        let Ok(up) = on.await else { return };
        let ws = WebSocketStream::from_raw_socket(TokioIo::new(up), Role::Server, None).await;
        serve_ws(host, tab, from, ws).await;
    });
    Response::builder()
        .status(StatusCode::SWITCHING_PROTOCOLS)
        .header("upgrade", "websocket")
        .header("connection", "Upgrade")
        .header("sec-websocket-accept", accept)
        .body(Full::new(Bytes::new()))
        .unwrap()
}

async fn serve_ws<S: tokio::io::AsyncRead + tokio::io::AsyncWrite + Unpin + Send + 'static>(
    host: Shared,
    tab: String,
    from: i64,
    ws: WebSocketStream<S>,
) {
    let (tx, mut rx) = unbounded_channel::<Out>();
    let (cid, first, tail) = {
        let mut h = host.lock().unwrap();
        let cid = h.next_client;
        h.next_client += 1;
        let Some(t) = h.tabs.get_mut(&tab) else {
            return;
        };
        let start = (t.total - t.size) as i64;
        let keep = from >= start && from <= t.total as i64;
        let joined: String = t.chunks.iter().map(String::as_str).collect();
        let skip = if keep { (from - start) as usize } else { 0 };
        let tail = if skip == 0 {
            joined
        } else {
            String::from_utf16_lossy(&joined.encode_utf16().skip(skip).collect::<Vec<u16>>())
        };
        t.clients.insert(cid, tx);
        let seen = std::mem::replace(&mut t.seen, t.total);
        (
            cid,
            json!({ "start": if keep { from } else { start }, "reset": !keep, "seen": seen })
                .to_string(),
            tail,
        )
    };
    let (mut sink, mut stream) = ws.split();
    if sink.send(Message::text(first)).await.is_err() {
        return;
    }
    if !tail.is_empty() && sink.send(Message::text(tail)).await.is_err() {
        return;
    }
    let writer = tokio::spawn(async move {
        while let Some(m) = rx.recv().await {
            let r = match m {
                Out::Text(s) => sink.send(Message::text(s)).await,
                Out::Close => {
                    let _ = sink
                        .send(Message::Close(Some(CloseFrame {
                            code: CloseCode::from(4000),
                            reason: "exit".into(),
                        })))
                        .await;
                    break;
                }
            };
            if r.is_err() {
                break;
            }
        }
    });
    while let Some(Ok(m)) = stream.next().await {
        let Message::Text(t) = m else {
            if matches!(m, Message::Close(_)) {
                break;
            }
            continue;
        };
        let Ok(v) = serde_json::from_str::<Value>(t.as_str()) else {
            continue;
        };
        let mut h = host.lock().unwrap();
        h.last_use = Instant::now();
        let Some(tb) = h.tabs.get_mut(&tab) else {
            break;
        };
        match v["t"].as_str() {
            Some("i") => {
                if let Some(d) = v["d"].as_str() {
                    let _ = tb.writer.write_all(d.as_bytes());
                    let _ = tb.writer.flush();
                }
            }
            Some("r") => {
                let (c, r) = (
                    v["cols"].as_i64().unwrap_or(0),
                    v["rows"].as_i64().unwrap_or(0),
                );
                if c > 0 && r > 0 {
                    let _ = tb.master.resize(PtySize {
                        rows: r.min(300) as u16,
                        cols: c.min(500) as u16,
                        ..Default::default()
                    });
                }
            }
            _ => {}
        }
    }
    if let Some(t) = host.lock().unwrap().tabs.get_mut(&tab) {
        t.clients.remove(&cid);
        t.left = Instant::now();
    }
    writer.abort();
}

fn args() -> Opts {
    let a: Vec<String> = std::env::args().collect();
    let arg = |k: &str| {
        a.iter()
            .position(|x| x == k)
            .and_then(|i| a.get(i + 1))
            .cloned()
    };
    Opts {
        socket: arg("--socket").unwrap_or_else(|| {
            kv::phi_home()
                .join("term.sock")
                .to_string_lossy()
                .into_owned()
        }),
        parent: arg("--parent")
            .and_then(|p| p.parse().ok())
            .filter(|p| *p > 0),
        code: arg("--code").unwrap_or_default(),
        ring: env_num("PHI_TERM_RING", 4_000_000) as usize,
    }
}

/// How long a closed tab's program has to end on SIGHUP before it gets SIGKILL.
fn kill_after() -> Duration {
    Duration::from_millis(env_num("PHI_TERM_KILL_MS", 3_000))
}

/// SIGHUP now; SIGKILL for a program that ignores it, or its tab would stay open and hold back the swap to a new release.
/// The exit thread drops the tab, so a tab still listed has not been reaped and its pid is still its own.
fn close_tab(host: &Shared, t: &mut Tab) {
    if t.closing {
        return;
    }
    t.closing = true;
    let _ = t.killer.kill();
    let (h, id) = (host.clone(), t.id.clone());
    std::thread::spawn(move || {
        std::thread::sleep(kill_after());
        if let Some(t) = h.lock().unwrap().tabs.get(&id) {
            procs::kill_group(t.pid);
        }
    });
}

/// The socket goes first, so a hub can start the next host while the last programs end.
fn stop_all(host: &Shared, socket: &str) -> ! {
    let _ = std::fs::remove_file(socket);
    for t in host.lock().unwrap().tabs.values_mut() {
        let _ = t.killer.kill();
    }
    let end = Instant::now() + kill_after();
    while Instant::now() < end && !host.lock().unwrap().tabs.is_empty() {
        std::thread::sleep(Duration::from_millis(10));
    }
    for t in host.lock().unwrap().tabs.values() {
        procs::kill_group(t.pid);
    }
    std::process::exit(0)
}

#[tokio::main(flavor = "current_thread")]
async fn main() {
    // SAFETY: sets a mimalloc option; any time is allowed, and it is first here, before the work starts.
    // mi_option_purge_delay is 15 in mimalloc.h v2 (right after eager_commit_delay = 14); the -sys crate has no constant.
    unsafe { libmimalloc_sys::mi_option_set(15, 0) };
    let o = Arc::new(args());
    let host: Shared = Arc::new(Mutex::new(Host {
        tabs: HashMap::new(),
        next_id: 1,
        next_client: 1,
        last_use: Instant::now(),
        hubs: o.parent.into_iter().collect(),
        wanted: String::new(),
        sessions: Sessions::default(),
        roots: HashMap::new(),
        meta: None,
    }));
    if let Some(d) = std::path::Path::new(&o.socket).parent() {
        let _ = std::fs::create_dir_all(d);
    }
    let _ = std::fs::remove_file(&o.socket);
    let listener = UnixListener::bind(&o.socket).expect("bind the terminal socket");
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(&o.socket, std::fs::Permissions::from_mode(0o600));
    }
    let (stop_tx, mut stop_rx) = unbounded_channel::<()>();

    // Exits (see the header): orphan check every PHI_TERM_ORPHAN_MS, idle / new release when no tab is open.
    let (h1, o1, s1) = (host.clone(), o.clone(), stop_tx.clone());
    tokio::spawn(async move {
        let every = Duration::from_millis(env_num("PHI_TERM_ORPHAN_MS", 1000));
        let grace = Duration::from_millis(env_num("PHI_TERM_ORPHAN_GRACE_MS", 120_000));
        let mut lonely: Option<Instant> = None;
        loop {
            tokio::time::sleep(every).await;
            let mut h = h1.lock().unwrap();
            h.hubs.retain(|p| procs::alive(*p));
            if o1.parent.is_none() || !h.hubs.is_empty() {
                lonely = None;
                continue;
            }
            if lonely.get_or_insert_with(Instant::now).elapsed() >= grace {
                let _ = s1.send(());
            }
        }
    });
    let (h2, o2, s2) = (host.clone(), o.clone(), stop_tx.clone());
    tokio::spawn(async move {
        let idle = Duration::from_millis(env_num("PHI_TERM_IDLE_MS", 30 * 60_000));
        let every = Duration::from_millis(env_num(
            "PHI_TERM_WATCH_MS",
            (idle.as_millis() as u64 / 4).clamp(200, 30_000),
        ));
        let view = Duration::from_millis(env_num("PHI_TERM_VIEW_MS", 600_000));
        // An attached view holds the session's window at its size, so Otty stays as small as a phone that has left. It has
        // nothing of its own, and the next open attaches again: it only outlives a reload or a short loss of the link.
        let attached = view.min(Duration::from_secs(10));
        let every = every.min(attached / 4);
        loop {
            tokio::time::sleep(every).await;
            let unwatched = |t: &Tab| {
                t.device.is_some()
                    && t.clients.is_empty()
                    && t.left.elapsed() > if t.cmd.is_some() { attached } else { view }
            };
            // A shell nobody watches stays while something runs in it (a build); an attached view has nothing of its own.
            let shells = h2
                .lock()
                .unwrap()
                .tabs
                .values()
                .any(|t| t.cmd.is_none() && unwatched(t));
            let all = if shells {
                procs::proc_table().await
            } else {
                Default::default()
            };
            let mut h = h2.lock().unwrap();
            for t in h.tabs.values_mut() {
                if unwatched(t) && (t.cmd.is_some() || procs::tree(t.pid, &all).len() == 1) {
                    close_tab(&h2, t);
                }
            }
            if !h.tabs.is_empty() {
                continue;
            }
            if (!o2.code.is_empty() && !h.wanted.is_empty() && h.wanted != o2.code)
                || h.last_use.elapsed() > idle
            {
                let _ = s2.send(());
            }
        }
    });
    let mut term = tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())
        .expect("SIGTERM handler");
    loop {
        tokio::select! {
            _ = stop_rx.recv() => { tokio::time::sleep(Duration::from_millis(50)).await; stop_all(&host, &o.socket) }
            _ = term.recv() => stop_all(&host, &o.socket),
            acc = listener.accept() => {
                let Ok((stream, _)) = acc else { continue };
                let (h, o, s) = (host.clone(), o.clone(), stop_tx.clone());
                tokio::spawn(async move {
                    let svc = hyper::service::service_fn(move |req| handle(h.clone(), o.clone(), s.clone(), req));
                    let _ = hyper::server::conn::http1::Builder::new().serve_connection(TokioIo::new(stream), svc).with_upgrades().await;
                });
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn osc_titles_and_utf16_lengths() {
        assert_eq!(
            osc_title("a\x1b]0;π - phi - ~/w\x07b\x1b]2;x\x1b\\"),
            Some("x".into())
        );
        assert_eq!(osc_title("\x1b]7;file://x\x07"), None);
        assert_eq!(u16len("aπ😀"), 4);
    }
    #[test]
    fn da1_queries_are_found_and_dropped() {
        assert_eq!(strip_da1("a\x1b[cb\x1b[0c"), (2, "ab".into()));
        assert_eq!(
            strip_da1("\x1b[?62;22c\x1b[>c"),
            (0, "\x1b[?62;22c\x1b[>c".into())
        );
    }
    #[test]
    fn the_bar_is_what_tmux_says_or_unknown() {
        assert_eq!(bar("off", "bottom"), json!({ "rows": 0, "top": false }));
        assert_eq!(bar("on", "top"), json!({ "rows": 1, "top": true }));
        assert_eq!(bar("5", "bottom"), json!({ "rows": 5, "top": false }));
        for unknown in ["", "1", "6", "#{status}"] {
            assert_eq!(bar(unknown, "bottom"), Value::Null);
        }
    }

    #[test]
    fn a_test_process_never_looks_at_a_live_tmux_server() {
        assert_eq!(
            tmux_servers(Some("/t/x/main".into()), true),
            [["-S", "/t/x/main"]]
        );
        assert!(tmux_servers(None, true).is_empty());
        assert_eq!(tmux_servers(None, false)[0], ["-L", "phi-hub"]);
    }
    #[test]
    fn query_and_paths() {
        let q = query(Some("dir=a%20b&from=3"));
        assert_eq!((q["dir"].as_str(), q["from"].as_str()), ("a b", "3"));
        assert_eq!(normalize(std::path::Path::new("/w/x/../y/./z")), "/w/y/z");
    }
}
