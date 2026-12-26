//! The terminal host (brook 12-11: "every tab is a terminal"; phi-perf 12-20: Rust, ~/.phi/workers/rust-hub.md phase 1).
//! One pty shell per tab, one WebSocket per attached page, a 4 MB ring per tab so a reloaded page gets what it missed.
//! Its own process (like a tmux server), so tabs outlive hub handoffs. It listens only on a unix socket (mode 0600); the
//! hub (plugins/remote/hub/term-proxy.ts) is the one door. Same protocol as the Node host it replaced:
//! HTTP `/tabs`, `/tabs/<id>/close`, `/open-session`, `/history`, `/quit`, `/hello`
//! (optionally under `/api/term`), headers `x-phi-hub` and `x-phi-host-code`; WebSocket `/ws/<tab>?from=n` whose first
//! text frame is `{"start","reset","seen"}`, then output (what comes before `seen` is a replay: answer nothing in it); page frames `{"t":"i","d"}` input and
//! `{"t":"r",cols,rows}` resize.
//! Exits: no hub alive for PHI_TERM_ORPHAN_GRACE_MS; no tab and idle PHI_TERM_IDLE_MS; no tab and a hub from another
//! release (its x-phi-host-code differs from this host's --code), checked every PHI_TERM_WATCH_MS. A tab opened by the
//! terminal view (`/open-session` with `device`) closes with no page connected: a shell after PHI_TERM_VIEW_MS, a view attached
//! to a Pi after 10 s at most; the Pi lives on.
//! A session's shell (`shell`) does too, but only when nothing runs in it.
mod procs;

use futures_util::{SinkExt, StreamExt};
use http_body_util::{BodyExt, Full};
use hyper::body::{Bytes, Incoming};
use hyper::{Request, Response, StatusCode};
use hyper_util::rt::TokioIo;
use portable_pty::{ChildKiller, CommandBuilder, MasterPty, PtySize};
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet, VecDeque};
use std::io::{Read, Write};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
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
    writer: std::fs::File,
    master: Box<dyn MasterPty + Send>,
    killer: Box<dyn ChildKiller + Send + Sync>,
    chunks: VecDeque<String>,
    size: usize,
    total: usize,
    /// How far a page has been sent the output. What it asks of a terminal up to here has its answer: a replay must not get one again.
    seen: usize,
    clients: HashMap<u64, UnboundedSender<Out>>,
    cwd: String,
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

/// What types into a terminal. Not portable-pty's own writer: that one writes Enter and Ctrl+D when it is dropped, and a tmux
/// client still attached at that moment passes both on to the session, which sends a draft or ends its Pi (phi 12-27).
fn typist(master: &dyn MasterPty) -> std::io::Result<std::fs::File> {
    let fd = master
        .as_raw_fd()
        .ok_or_else(|| std::io::Error::other("the terminal has no file descriptor"))?;
    // SAFETY: `master` is borrowed for this whole call, so its descriptor stays open while it is duplicated.
    let fd = unsafe { std::os::fd::BorrowedFd::borrow_raw(fd) };
    Ok(fd.try_clone_to_owned()?.into())
}

fn create_tab(
    host: &Shared,
    o: &Arc<Opts>,
    cwd: Option<String>,
    cmd: Option<String>,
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
    let writer = typist(&*pair.master).map_err(|e| e.to_string())?;
    let id = {
        let mut h = host.lock().unwrap();
        let id = h.next_id.to_string();
        h.next_id += 1;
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
    Some(procs::run("tmux", &args).await).filter(|s| !s.is_empty())
}

/// The terminal view of a session: attach to the tmux it runs in. `device` is the page window that asks; the Pi's pid and cwd
/// come from the hub (term-proxy.ts). One tab per device and session, reused on every open; a session outside tmux is
/// refused, so no second Pi can start on it.
async fn open_session(
    host: &Shared,
    o: &Arc<Opts>,
    device: String,
    pid: i64,
    cwd: Option<String>,
) -> Result<((String, String), Value), (u16, &'static str)> {
    // One view opens at a time: two opens at once would both miss the tab to reuse.
    static OPENING: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
    let _one = OPENING.lock().await;
    let device = Some(device);
    let all = procs::proc_table().await;
    let mut chain = vec![];
    let mut p = all.get(&pid);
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
            for line in procs::run("tmux", &args).await.lines() {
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
                    let made = create_tab(host, o, cwd, Some(cmd))
                        .map_err(|_| (500, "could not open a terminal"))?;
                    if let Some(t) = host.lock().unwrap().tabs.get_mut(&made.0) {
                        t.device = device;
                    }
                    return Ok((made, bar(status, position)));
                }
            }
        }
    }
    Err((409, "not in tmux"))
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
    let made = create_tab(host, o, cwd, None).map_err(|_| (500, "could not open a terminal"))?;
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
                let (id, cwd) = create_tab(
                    &host,
                    &o,
                    a["cwd"].as_str().map(String::from),
                    a["cmd"].as_str().map(String::from),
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
                let (Some(device), Some(pid)) = (a["device"].as_str(), a["pid"].as_i64()) else {
                    return Ok((404, json!({ "error": "no such session" })));
                };
                let cwd = a["cwd"].as_str().map(String::from);
                match open_session(&host, &o, device.into(), pid, cwd).await {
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
            ("POST", "/quit") => {
                let _ = stop.send(());
                (200, json!({ "ok": true }))
            }
            _ => match path
                .strip_prefix("/tabs/")
                .and_then(|p| p.strip_suffix("/close"))
            {
                Some(id) => {
                    if let Some(t) = host.lock().unwrap().tabs.get_mut(id) {
                        close_tab(&host, t);
                    }
                    (200, json!({ "ok": true }))
                }
                None => (404, json!({ "error": "not found" })),
            },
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

fn phi_home() -> std::path::PathBuf {
    match std::env::var("PHI_HOME") {
        Ok(h) if !h.is_empty() => h.into(),
        _ => std::path::PathBuf::from(std::env::var("HOME").unwrap_or_default()).join(".phi"),
    }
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
        socket: arg("--socket")
            .unwrap_or_else(|| phi_home().join("term.sock").to_string_lossy().into_owned()),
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
    fn dropping_the_typist_types_nothing() {
        let pair = portable_pty::native_pty_system()
            .openpty(PtySize::default())
            .unwrap();
        let mut slave = std::fs::File::open(pair.master.tty_name().unwrap()).unwrap();
        let mut w = typist(&*pair.master).unwrap();
        w.write_all(b"a\n").unwrap();
        drop(w);
        typist(&*pair.master).unwrap().write_all(b"b\n").unwrap();
        let (mut got, mut buf) = (vec![], [0u8; 16]);
        while !got.ends_with(b"b\n") {
            let n = slave.read(&mut buf).unwrap();
            assert!(n > 0, "a Ctrl+D ended the input");
            got.extend_from_slice(&buf[..n]);
        }
        assert_eq!(got, b"a\nb\n");
    }
    #[test]
    fn utf16_lengths() {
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
    fn query_parts() {
        let q = query(Some("dir=a%20b&from=3"));
        assert_eq!((q["dir"].as_str(), q["from"].as_str()), ("a b", "3"));
    }
}
