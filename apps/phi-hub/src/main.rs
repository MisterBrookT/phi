//! The hub supervisor (brook 11-17: a hub restart must not drop the phone link; phi-perf 12-20: 104 MB as Node, ~1 MB
//! here). svkit runs `node hub-service.ts`, which execs this binary at once, so no Node runtime stays resident in it.
//!
//! It runs the hub in a Node worker and, on new code, hands over to a new worker without a gap for the phone:
//! supervisor -> worker `{type:"start", options, handoff}`; a handoff worker answers "loaded" once its modules and hub
//! plugins load, then waits for "listen". Old worker: "release" -> it closes its HTTP port but keeps its relay sockets ->
//! "released". New worker listens (retrying the port every 50 ms), opens its relay sockets -> "up". Old worker: "stop".
//! The worker protocol is Node's fork IPC: JSON lines over fd 3 (NODE_CHANNEL_FD).
//!
//! New code = `--live` (the ~/.phi/live link) points at another release; handed over once it has been quiet for
//! PHI_HUB_QUIET_MS. New supervisor code (the hash of apps/phi-hub in the live release differs from `--code`, or the
//! release has none: a rollback to before it): it stops and exits, and svkit starts the live release's supervisor. SIGUSR1: hand over now. SIGTERM/SIGINT: stop the worker and exit.
//! Newest supervisor wins: it stops the one recorded in `--pidfile` (if that is still a hub supervisor) and records itself.
//!
//! Usage: phi-hub --pidfile <f> --log <f> --live <link> --code <hash> [--options <json file>] -- <worker argv...>
//! `{root}` in the worker argv is replaced by the release the link points at when the worker starts.
use sha2::{Digest, Sha256};
use std::collections::VecDeque;
use std::io::{BufRead, BufReader, Write};
use std::os::fd::AsRawFd;
use std::os::unix::net::UnixStream;
use std::os::unix::process::CommandExt;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{channel, Receiver, RecvTimeoutError, Sender};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

static STOP: AtomicBool = AtomicBool::new(false);
static HANDOFF: AtomicBool = AtomicBool::new(false);
extern "C" fn on_stop(_: libc::c_int) {
    STOP.store(true, Ordering::SeqCst);
}
extern "C" fn on_usr1(_: libc::c_int) {
    HANDOFF.store(true, Ordering::SeqCst);
}

fn env_ms(k: &str, d: u64) -> Duration {
    Duration::from_millis(
        std::env::var(k)
            .ok()
            .and_then(|v| v.parse().ok())
            .unwrap_or(d),
    )
}

/// `2026-12-20T10:00:00.000Z`, as JS toISOString.
fn iso(t: SystemTime) -> String {
    let ms = t
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0);
    let (days, rem) = (ms.div_euclid(86_400_000), ms.rem_euclid(86_400_000));
    // Civil from days (Howard Hinnant).
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = yoe + era * 400 + i64::from(m <= 2);
    format!(
        "{y:04}-{m:02}-{d:02}T{:02}:{:02}:{:02}.{:03}Z",
        rem / 3_600_000,
        rem / 60_000 % 60,
        rem / 1000 % 60,
        rem % 1000
    )
}

struct Log(Option<PathBuf>);
impl Log {
    fn line(&self, s: &str) {
        let l = format!(
            "{} pid={} hub-service {s}\n",
            iso(SystemTime::now()),
            std::process::id()
        );
        match &self.0 {
            Some(p) => {
                if let Ok(mut f) = std::fs::OpenOptions::new()
                    .create(true)
                    .append(true)
                    .open(p)
                {
                    let _ = f.write_all(l.as_bytes());
                }
            }
            None => eprint!("{l}"),
        }
    }
}

/// Hash of what builds a crate: Cargo.toml, Cargo.lock, then src/ files in name order (dirs expanded in place), each
/// as its path then its bytes; hex, first 16. The same as rust-bin.ts crateHash.
fn crate_hash(dir: &Path) -> String {
    fn sources(d: &Path, out: &mut Vec<PathBuf>) {
        let mut v: Vec<PathBuf> = std::fs::read_dir(d)
            .into_iter()
            .flatten()
            .flatten()
            .map(|e| e.path())
            .collect();
        v.sort_by(|a, b| a.file_name().cmp(&b.file_name()));
        for p in v {
            if p.is_dir() {
                sources(&p, out)
            } else {
                out.push(p)
            }
        }
    }
    let mut files: Vec<String> = vec!["Cargo.toml".into(), "Cargo.lock".into()];
    let mut src = vec![];
    sources(&dir.join("src"), &mut src);
    files.extend(
        src.iter()
            .filter_map(|p| p.strip_prefix(dir).ok())
            .map(|p| p.to_string_lossy().into_owned()),
    );
    let mut h = Sha256::new();
    for f in files {
        h.update(f.as_bytes());
        if let Ok(b) = std::fs::read(dir.join(&f)) {
            h.update(&b);
        }
    }
    h.finalize()
        .iter()
        .take(8)
        .map(|b| format!("{b:02x}"))
        .collect()
}

fn alive(pid: i32) -> bool {
    // SAFETY: signal 0 only checks that the process exists.
    pid > 0 && unsafe { libc::kill(pid, 0) } == 0
}
fn kill(pid: i32, sig: libc::c_int) {
    // SAFETY: plain kill(2).
    unsafe {
        libc::kill(pid, sig);
    }
}
fn command_of(pid: i32) -> String {
    std::process::Command::new("ps")
        .args(["-o", "command=", "-p", &pid.to_string()])
        .output()
        .map(|o| String::from_utf8_lossy(&o.stdout).into_owned())
        .unwrap_or_default()
}
/// A hub supervisor of either kind: the Node one (hub-service.ts) or this binary (phi-hub-<hash>).
fn is_hub(cmd: &str) -> bool {
    cmd.contains("hub-service.ts")
        || cmd.split_whitespace().next().is_some_and(|c| {
            c.rsplit('/')
                .next()
                .is_some_and(|n| n.starts_with("phi-hub"))
        })
}

/// Newest supervisor wins: stop the recorded older one (SIGTERM, then SIGKILL after 5 s) and record this pid.
fn take_over(file: &Path, log: &Log) {
    let me = std::process::id() as i32;
    let old: i32 = std::fs::read_to_string(file)
        .ok()
        .and_then(|s| s.trim().parse().ok())
        .unwrap_or(0);
    if old > 0 && old != me && alive(old) && is_hub(&command_of(old)) {
        log.line(&format!("stopping older hub supervisor {old}"));
        kill(old, libc::SIGTERM);
        for _ in 0..50 {
            if !alive(old) {
                break;
            }
            std::thread::sleep(Duration::from_millis(100));
        }
        if alive(old) {
            kill(old, libc::SIGKILL);
        }
    }
    if let Some(d) = file.parent() {
        let _ = std::fs::create_dir_all(d);
    }
    let _ = std::fs::write(file, me.to_string());
}

enum Ev {
    Msg(u32, String),
    Exit(u32, i32),
}

struct Worker {
    pid: u32,
    out: UnixStream,
}
impl Worker {
    fn send(&mut self, v: serde_json::Value) {
        let _ = self.out.write_all(format!("{v}\n").as_bytes());
    }
}

struct Sup {
    argv: Vec<String>,
    options: Option<PathBuf>,
    tx: Sender<Ev>,
    rx: Receiver<Ev>,
    log: Log,
    current: Option<Worker>,
    /// Events for workers other than the one being waited on, handled after the wait.
    later: VecDeque<Ev>,
}

enum Wait {
    Got,
    Exited(i32),
    Timeout,
    Stop,
}

impl Sup {
    fn spawn(&mut self, root: &Path, handoff: bool) -> std::io::Result<Worker> {
        let (mine, theirs) = UnixStream::pair()?;
        let argv: Vec<String> = self
            .argv
            .iter()
            .map(|a| a.replace("{root}", &root.to_string_lossy()))
            .collect();
        let mut c = std::process::Command::new(&argv[0]);
        c.args(&argv[1..])
            .env("NODE_CHANNEL_FD", "3")
            .env("NODE_CHANNEL_SERIALIZATION_MODE", "json");
        let fd = theirs.as_raw_fd();
        // SAFETY: only async-signal-safe calls (dup2, fcntl) between fork and exec.
        unsafe {
            c.pre_exec(move || {
                if fd == 3 {
                    let fl = libc::fcntl(3, libc::F_GETFD);
                    libc::fcntl(3, libc::F_SETFD, fl & !libc::FD_CLOEXEC);
                } else if libc::dup2(fd, 3) < 0 {
                    return Err(std::io::Error::last_os_error());
                }
                Ok(())
            });
        }
        let mut child = c.spawn()?;
        drop(theirs);
        let pid = child.id();
        let (tx, read) = (self.tx.clone(), mine.try_clone()?);
        std::thread::spawn(move || {
            for line in BufReader::new(read).lines() {
                let Ok(l) = line else { break };
                if tx.send(Ev::Msg(pid, l)).is_err() {
                    return;
                }
            }
            let code = child.wait().ok().and_then(|s| s.code()).unwrap_or(-1);
            let _ = tx.send(Ev::Exit(pid, code));
        });
        let options = self
            .options
            .as_ref()
            .and_then(|p| std::fs::read_to_string(p).ok())
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or(serde_json::json!({}));
        let mut w = Worker { pid, out: mine };
        w.send(serde_json::json!({ "type": "start", "options": options, "handoff": handoff }));
        Ok(w)
    }

    /// Wait for `kind` from worker `pid`. Events of other workers wait in `later`.
    fn wait_for(&mut self, pid: u32, kind: &str, within: Duration) -> Wait {
        let end = Instant::now() + within;
        loop {
            if STOP.load(Ordering::SeqCst) {
                return Wait::Stop;
            }
            let left = end
                .saturating_duration_since(Instant::now())
                .min(Duration::from_millis(100));
            if end <= Instant::now() {
                return Wait::Timeout;
            }
            match self.rx.recv_timeout(left) {
                Ok(Ev::Msg(p, l)) if p == pid => {
                    let t: serde_json::Value = serde_json::from_str(&l).unwrap_or_default();
                    if t["type"] == kind {
                        return Wait::Got;
                    }
                }
                Ok(Ev::Exit(p, code)) if p == pid => return Wait::Exited(code),
                Ok(ev) => self.later.push_back(ev),
                Err(RecvTimeoutError::Timeout) => {}
                Err(RecvTimeoutError::Disconnected) => return Wait::Stop,
            }
        }
    }

    fn start(&mut self, root: &Path) {
        match self.spawn(root, false) {
            Err(e) => self.log.line(&format!("hub worker did not start: {e}")),
            Ok(w) => {
                let pid = w.pid;
                self.current = Some(w);
                match self.wait_for(pid, "up", env_ms("PHI_HUB_UP_MS", 60_000)) {
                    Wait::Got => self.log.line(&format!("hub worker {pid} up")),
                    Wait::Exited(code) => self.later.push_back(Ev::Exit(pid, code)),
                    Wait::Timeout => self
                        .log
                        .line(&format!("hub worker {pid}: no up within 60000 ms")),
                    Wait::Stop => {}
                }
            }
        }
    }

    /// Ok(()) when the new worker serves; Err(kept) when it failed, kept = the old worker still serves.
    fn handoff(&mut self, root: &Path) -> Result<(), bool> {
        let Some(mut old) = self.current.take() else {
            self.start(root);
            return Ok(());
        };
        let t0 = Instant::now();
        let mut next = match self.spawn(root, true) {
            Ok(w) => w,
            Err(e) => {
                self.log.line(&format!(
                    "hub handoff failed: {e}; old worker keeps serving"
                ));
                self.current = Some(old);
                return Err(true);
            }
        };
        let loaded = self.wait_for(next.pid, "loaded", env_ms("PHI_HUB_LOADED_MS", 180_000));
        if !matches!(loaded, Wait::Got) {
            kill(next.pid as i32, libc::SIGKILL);
            let why = match loaded {
                Wait::Exited(code) => format!("worker exited ({code}) before loaded"),
                _ => format!(
                    "no loaded within {} ms",
                    env_ms("PHI_HUB_LOADED_MS", 180_000).as_millis()
                ),
            };
            self.log.line(&format!(
                "hub handoff failed: {why}; old worker keeps serving"
            ));
            self.current = Some(old);
            return Err(true);
        }
        // Both at once: the new worker retries its listen every 50 ms until the old one has let the port go.
        old.send(serde_json::json!({ "type": "release" }));
        next.send(serde_json::json!({ "type": "listen" }));
        let (np, op) = (next.pid, old.pid);
        match self.wait_for(np, "up", Duration::from_secs(30)) {
            Wait::Got => {
                old.send(serde_json::json!({ "type": "stop" }));
                self.current = Some(next);
                std::thread::spawn(move || {
                    std::thread::sleep(Duration::from_secs(10));
                    kill(op as i32, libc::SIGKILL);
                });
                self.log.line(&format!(
                    "hub handoff {op} -> {np} in {} ms",
                    t0.elapsed().as_millis()
                ));
                Ok(())
            }
            w => {
                // The old worker gave up its port: replace it the plain way (a fresh worker runs the new code).
                kill(np as i32, libc::SIGKILL);
                kill(op as i32, libc::SIGKILL);
                self.log.line(&format!(
                    "hub handoff failed: {}",
                    if matches!(w, Wait::Exited(_)) {
                        "worker exited before up"
                    } else {
                        "no up within 30000 ms"
                    }
                ));
                if !matches!(w, Wait::Stop) {
                    self.start(root);
                }
                Err(false)
            }
        }
    }

    fn stop(&mut self) -> ! {
        if let Some(w) = self.current.take() {
            kill(w.pid as i32, libc::SIGTERM);
            let end = Instant::now() + Duration::from_secs(3);
            while Instant::now() < end && alive(w.pid as i32) {
                std::thread::sleep(Duration::from_millis(50));
            }
        }
        std::process::exit(0)
    }
}

/// The release the link points at, if it looks like one (has plugins/).
fn release(link: &Path) -> Option<PathBuf> {
    std::fs::canonicalize(link)
        .ok()
        .filter(|r| r.join("plugins").is_dir())
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let split = args.iter().position(|a| a == "--").unwrap_or(args.len());
    let (own, argv) = (
        &args[..split],
        args.get(split + 1..)
            .map(<[String]>::to_vec)
            .unwrap_or_default(),
    );
    let arg = |k: &str| {
        own.iter()
            .position(|a| a == k)
            .and_then(|i| own.get(i + 1))
            .cloned()
    };
    let (Some(live), false) = (arg("--live"), argv.is_empty()) else {
        eprintln!("usage: phi-hub --pidfile <f> --log <f> --live <link> --code <hash> [--options <f>] -- <worker argv>");
        std::process::exit(2);
    };
    let live = PathBuf::from(live);
    let code = arg("--code").unwrap_or_default();
    let log = Log(arg("--log").map(PathBuf::from));
    // SAFETY: the handlers only store to atomics.
    unsafe {
        libc::signal(libc::SIGTERM, on_stop as *const () as libc::sighandler_t);
        libc::signal(libc::SIGINT, on_stop as *const () as libc::sighandler_t);
        libc::signal(libc::SIGUSR1, on_usr1 as *const () as libc::sighandler_t);
    }
    if let Some(p) = arg("--pidfile") {
        take_over(Path::new(&p), &log);
    }
    let Some(mut root) = release(&live) else {
        log.line(&format!("{}: no release there", live.display()));
        std::process::exit(1);
    };
    let (tx, rx) = channel();
    let mut sup = Sup {
        argv,
        options: arg("--options").map(PathBuf::from),
        tx,
        rx,
        log,
        current: None,
        later: VecDeque::new(),
    };
    sup.start(&root);

    let check = env_ms("PHI_HUB_CHECK_MS", 10_000);
    let quiet = env_ms("PHI_HUB_QUIET_MS", 90_000);
    let (retry_min, retry_max) = (
        env_ms("PHI_HUB_RETRY_MS", 60_000),
        env_ms("PHI_HUB_RETRY_MAX_MS", 15 * 60_000),
    );
    let mut backoff = retry_min;
    let mut retry_at: Option<Instant> = None;
    let (mut seen, mut changed_at) = (root.clone(), Instant::now());
    let (mut self_seen, mut self_at) = (code.clone(), Instant::now());
    let mut next_check = Instant::now() + check;
    let mut restart_at: Option<Instant> = None;
    loop {
        if STOP.load(Ordering::SeqCst) {
            sup.stop();
        }
        let ev = sup
            .later
            .pop_front()
            .map(Ok)
            .unwrap_or_else(|| sup.rx.recv_timeout(Duration::from_millis(100)));
        if let Ok(Ev::Exit(pid, code)) = ev {
            if sup.current.as_ref().is_some_and(|w| w.pid == pid) {
                sup.current = None;
                sup.log.line(&format!(
                    "hub worker {pid} exited ({code}); starting a new one"
                ));
                restart_at = Some(Instant::now() + Duration::from_secs(1));
            }
        }
        let now = Instant::now();
        if restart_at.is_some_and(|t| now >= t) && sup.current.is_none() {
            restart_at = None;
            sup.start(&root);
        }
        let mut go = HANDOFF.swap(false, Ordering::SeqCst) || retry_at.is_some_and(|t| now >= t);
        if now >= next_check {
            next_check = now + check;
            // New supervisor code in the live release: exit, and svkit starts it.
            if let Some(r) = release(&live) {
                // A release without apps/phi-hub (a rollback to before it) runs the Node supervisor: exit for it too.
                let dir = r.join("apps/phi-hub");
                if !code.is_empty() {
                    let s = if dir.is_dir() {
                        crate_hash(&dir)
                    } else {
                        "none".to_string()
                    };
                    if s == "none" {
                        // A rollback is not a burst of commits: no quiet wait, the old supervisor takes over now.
                        sup.log.line("live release has no Rust supervisor (rolled back), exiting for the Node one");
                        sup.stop();
                    } else if s != code {
                        if s != self_seen {
                            (self_seen, self_at) = (s, now);
                        } else if now - self_at >= quiet {
                            sup.log.line("hub supervisor code changed, restarting");
                            sup.stop();
                        }
                    }
                }
                if r != root {
                    if r != seen {
                        (seen, changed_at) = (r, now);
                    } else if now - changed_at >= quiet {
                        root = r;
                        sup.log
                            .line("hub code changed, handing over to a new worker");
                        go = true;
                    }
                }
            }
        }
        if go {
            retry_at = None;
            match sup.handoff(&root) {
                Ok(()) => backoff = retry_min,
                Err(true) => {
                    sup.log
                        .line(&format!("retrying the handoff in {} s", backoff.as_secs()));
                    retry_at = Some(Instant::now() + backoff);
                    backoff = (backoff * 2).min(retry_max);
                }
                Err(false) => backoff = retry_min,
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn iso_time_and_hub_commands() {
        assert_eq!(
            iso(UNIX_EPOCH + Duration::from_millis(1_797_758_104_049)),
            "2026-12-20T09:15:04.049Z"
        );
        assert!(is_hub(
            "/opt/homebrew/bin/node /x/plugins/remote/hub/hub-service.ts"
        ));
        assert!(is_hub("/u/.phi/bin/phi-hub-0123abcd --live x"));
        assert!(!is_hub("/usr/bin/vim hub.txt"));
    }
}
