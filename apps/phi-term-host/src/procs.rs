//! What runs in a tab: the process tree under its shell, from one async `ps`.
use std::collections::HashMap;
use std::time::Duration;
use tokio::process::Command;

#[derive(Clone, Debug, PartialEq)]
pub struct Proc {
    pub pid: i64,
    pub ppid: i64,
    pub comm: String,
}

/// `cmd args` stdout, "" on failure or after 5 s.
pub async fn run(cmd: &str, args: &[&str]) -> String {
    let mut c = Command::new(cmd);
    c.args(args)
        .kill_on_drop(true)
        .stdin(std::process::Stdio::null())
        .stderr(std::process::Stdio::null());
    match tokio::time::timeout(Duration::from_secs(5), c.output()).await {
        Ok(Ok(o)) => String::from_utf8_lossy(&o.stdout).into_owned(),
        _ => String::new(),
    }
}

/// `ps -A -o pid=,ppid=,stat=,args=`. A process that has ended but is not reaped yet (state Z) is left out: dash, the sh
/// of Debian, reaps a background job only at its next prompt, and until then the shell would look busy. The name comes from the command line: ps cuts its own comm at 16 chars, and on Linux
/// tmux's server has the comm "tmux: server", with a space in it.
pub fn parse_ps(text: &str) -> HashMap<i64, Proc> {
    let mut out = HashMap::new();
    for line in text.lines() {
        let mut it = line.split_whitespace();
        let (Some(pid), Some(ppid), Some(stat)) = (it.next(), it.next(), it.next()) else {
            continue;
        };
        if stat.starts_with('Z') {
            continue;
        }
        let (Ok(pid), Ok(ppid)) = (pid.parse::<i64>(), ppid.parse::<i64>()) else {
            continue;
        };
        let Some(cmd) = it.next() else { continue };
        let comm = cmd.rsplit('/').next().unwrap_or("").to_string();
        out.insert(pid, Proc { pid, ppid, comm });
    }
    out
}

pub async fn proc_table() -> HashMap<i64, Proc> {
    parse_ps(&run("ps", &["-A", "-o", "pid=,ppid=,stat=,args="]).await)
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
        let all = parse_ps("  1 0 Ss /sbin/launchd\n 10 1 Ss+ -zsh\n 11 10 S /opt/homebrew/bin/node x.js\n 12 10 S+ pi\n 13 1 Ss tmux -L phi-hub start-server\n 14 10 Z <defunct>\n 15 10 ZN [sleep] <defunct>\n bad line\n");
        assert_eq!(all[&11].comm, "node");
        assert_eq!(all[&10].comm, "-zsh");
        assert_eq!(all[&13].comm, "tmux");
        let t: Vec<i64> = tree(10, &all).iter().map(|p| p.pid).collect();
        assert_eq!(t, vec![10, 11, 12]);
    }
}
