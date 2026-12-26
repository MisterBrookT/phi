//! What runs in a tab: the process tree under its shell, cwd, listening ports, git state, files.
//! One async `ps` and one `lsof` per refresh, like the Node host (term-procs.ts): a shell never waits on the sidebar.
use serde_json::{json, Value};
use std::collections::HashMap;
use std::time::Duration;
use tokio::process::Command;

#[derive(Clone, Debug, PartialEq)]
pub struct Proc {
    pub pid: i64,
    pub ppid: i64,
    pub etime: String,
    pub comm: String,
    pub args: String,
}

/// `cmd args` stdout, "" on failure or after 5 s.
pub async fn run(cmd: &str, args: &[&str], cwd: Option<&str>) -> String {
    let mut c = Command::new(cmd);
    c.args(args)
        .kill_on_drop(true)
        .stdin(std::process::Stdio::null())
        .stderr(std::process::Stdio::null());
    if let Some(d) = cwd {
        c.current_dir(d);
    }
    match tokio::time::timeout(Duration::from_secs(5), c.output()).await {
        Ok(Ok(o)) => String::from_utf8_lossy(&o.stdout).into_owned(),
        _ => String::new(),
    }
}

/// `ps -A -o pid=,ppid=,stat=,etime=,args=`. A process that has ended but is not reaped yet (state Z) is left out: dash, the sh
/// of Debian, reaps a background job only at its next prompt, and until then the shell would look busy. The name comes from the command line: ps cuts its own comm at 16 chars, and on Linux
/// tmux's server has the comm "tmux: server", with a space in it.
pub fn parse_ps(text: &str) -> HashMap<i64, Proc> {
    let mut out = HashMap::new();
    for line in text.lines() {
        let mut it = line.split_whitespace();
        let (Some(pid), Some(ppid), Some(stat), Some(etime)) =
            (it.next(), it.next(), it.next(), it.next())
        else {
            continue;
        };
        if stat.starts_with('Z') {
            continue;
        }
        let (Ok(pid), Ok(ppid)) = (pid.parse::<i64>(), ppid.parse::<i64>()) else {
            continue;
        };
        let args: Vec<&str> = it.collect();
        if args.is_empty() {
            continue;
        }
        let args = args.join(" ");
        let comm = args
            .split(' ')
            .next()
            .unwrap_or("")
            .rsplit('/')
            .next()
            .unwrap_or("")
            .to_string();
        out.insert(
            pid,
            Proc {
                pid,
                ppid,
                etime: etime.to_string(),
                comm,
                args,
            },
        );
    }
    out
}

pub async fn proc_table() -> HashMap<i64, Proc> {
    parse_ps(&run("ps", &["-A", "-o", "pid=,ppid=,stat=,etime=,args="], None).await)
}

/// The shell and everything under it, shell first (breadth first, as term-procs.ts tree()).
pub fn tree(pid: i64, all: &HashMap<i64, Proc>) -> Vec<Proc> {
    let mut kids: HashMap<i64, Vec<i64>> = HashMap::new();
    let mut ids: Vec<&Proc> = all.values().collect();
    ids.sort_by_key(|p| p.pid);
    for p in ids {
        kids.entry(p.ppid).or_default().push(p.pid);
    }
    let (mut out, mut todo) = (Vec::new(), std::collections::VecDeque::from([pid]));
    while let Some(x) = todo.pop_front() {
        if let Some(p) = all.get(&x) {
            out.push(p.clone());
        }
        for k in kids.get(&x).into_iter().flatten() {
            todo.push_back(*k);
        }
    }
    out
}

/// cwd of many pids in one lsof call.
pub async fn cwds(pids: &[i64]) -> HashMap<i64, String> {
    let mut out = HashMap::new();
    if pids.is_empty() {
        return out;
    }
    let list = pids
        .iter()
        .map(|p| p.to_string())
        .collect::<Vec<_>>()
        .join(",");
    let mut pid = 0;
    for l in run("lsof", &["-a", "-d", "cwd", "-p", &list, "-Fpn"], None)
        .await
        .lines()
    {
        if let Some(r) = l.strip_prefix('p') {
            pid = r.parse().unwrap_or(0);
        } else if let Some(r) = l.strip_prefix('n') {
            out.insert(pid, r.to_string());
        }
    }
    out
}

pub async fn ports(pids: &[i64]) -> Vec<String> {
    if pids.is_empty() {
        return vec![];
    }
    let list = pids
        .iter()
        .map(|p| p.to_string())
        .collect::<Vec<_>>()
        .join(",");
    let mut out: Vec<String> = Vec::new();
    for l in run(
        "lsof",
        &[
            "-a",
            "-iTCP",
            "-sTCP:LISTEN",
            "-P",
            "-n",
            "-p",
            &list,
            "-Fn",
        ],
        None,
    )
    .await
    .lines()
    {
        if let Some(n) = l.strip_prefix('n') {
            if !out.iter().any(|x| x == n) {
                out.push(n.to_string());
            }
        }
    }
    out
}

pub async fn git_root(cwd: &str) -> Option<String> {
    let r = run("git", &["rev-parse", "--show-toplevel"], Some(cwd)).await;
    let r = r.trim();
    (!r.is_empty()).then(|| r.to_string())
}

pub async fn git(cwd: &str) -> Value {
    let branch = run("git", &["branch", "--show-current"], Some(cwd))
        .await
        .trim()
        .to_string();
    if branch.is_empty() && git_root(cwd).await.is_none() {
        return json!({ "repo": false });
    }
    let files: Vec<Value> = run("git", &["status", "--porcelain"], Some(cwd))
        .await
        .lines()
        .filter(|l| !l.is_empty())
        .map(|l| json!({ "status": l.get(0..2).unwrap_or("").trim(), "path": l.get(3..).unwrap_or("") }))
        .collect();
    json!({ "repo": true, "branch": if branch.is_empty() { "(detached)".to_string() } else { branch }, "files": files })
}

pub fn files(dir: &str) -> Value {
    let Ok(rd) = std::fs::read_dir(dir) else {
        return json!([]);
    };
    let mut v: Vec<(String, bool)> = rd
        .flatten()
        .filter_map(|e| {
            let name = e.file_name().to_string_lossy().into_owned();
            if name.starts_with('.') && name != ".github" {
                return None;
            }
            Some((name, e.file_type().map(|t| t.is_dir()).unwrap_or(false)))
        })
        .collect();
    v.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| locale_cmp(&a.0, &b.0)));
    v.truncate(500);
    json!(v
        .into_iter()
        .map(|(name, dir)| json!({ "name": name, "dir": dir }))
        .collect::<Vec<_>>())
}

/// Close to JS localeCompare for file names: case-insensitive first, then case.
fn locale_cmp(a: &str, b: &str) -> std::cmp::Ordering {
    a.to_lowercase()
        .cmp(&b.to_lowercase())
        .then_with(|| b.cmp(a))
}

pub fn alive(pid: i64) -> bool {
    if pid <= 0 {
        return false;
    }
    // SAFETY: kill(pid, 0) only checks for existence.
    let r = unsafe { libc_kill(pid as i32, 0) };
    r == 0 || std::io::Error::last_os_error().raw_os_error() == Some(1) // EPERM: alive, not ours
}
/// SIGKILL to a tab's shell and what runs in its process group (the shell leads its own session, so its pid is the group's).
pub fn kill_group(pid: i64) {
    if pid > 1 {
        // SAFETY: a plain kill(2); a group that is already gone is an error we ignore.
        unsafe { libc_kill(-(pid as i32), 9) };
    }
}
extern "C" {
    #[link_name = "kill"]
    fn libc_kill(pid: i32, sig: i32) -> i32;
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn ps_lines_parse_and_tree_is_breadth_first() {
        let all = parse_ps("  1 0 Ss 01:00 /sbin/launchd\n 10 1 Ss+ 00:05 -zsh\n 11 10 S 00:01 /opt/homebrew/bin/node x.js\n 12 10 S+ 00:01 pi\n 13 1 Ss 00:01 tmux -L phi-hub start-server\n 14 10 Z 00:01 <defunct>\n 15 10 ZN 00:01 [sleep] <defunct>\n bad line\n");
        assert_eq!(all[&11].comm, "node");
        assert_eq!(all[&10].comm, "-zsh");
        assert_eq!(all[&13].comm, "tmux");
        let t: Vec<i64> = tree(10, &all).iter().map(|p| p.pid).collect();
        assert_eq!(t, vec![10, 11, 12]);
    }
}
