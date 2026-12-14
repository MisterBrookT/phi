//! brook 12-11: "no separate app": the 4u launcher app merges into Phi.app. launchd runs the 4u daemon and msgsync as
//! `Phi --run <cmd> [args]`; the binary spawns the command, forwards signals, returns its exit code, and shows no window.
use std::{process::Command, thread, time::Duration};

const PHI: &str = env!("CARGO_BIN_EXE_phi-mac");

#[test]
fn run_passes_the_exit_code() {
    let st = Command::new(PHI)
        .args(["--run", "/bin/sh", "-c", "exit 7"])
        .status()
        .unwrap();
    assert_eq!(st.code(), Some(7));
    let st = Command::new(PHI)
        .args(["--run", "/nonexistent"])
        .status()
        .unwrap();
    assert_eq!(st.code(), Some(127));
}

#[test]
fn run_forwards_sigterm_to_the_child() {
    let ready = std::env::temp_dir().join(format!("phi-run-{}", std::process::id()));
    let _ = std::fs::remove_file(&ready);
    let script = format!(
        "trap 'exit 42' TERM; touch {}; while :; do sleep 0.05; done",
        ready.display()
    );
    let mut p = Command::new(PHI)
        .args(["--run", "/bin/sh", "-c", &script])
        .spawn()
        .unwrap();
    // Signal only once the child has set its trap.
    for _ in 0..200 {
        if ready.exists() {
            break;
        }
        thread::sleep(Duration::from_millis(50));
    }
    let _ = std::fs::remove_file(&ready);
    unsafe { libc::kill(p.id() as i32, libc::SIGTERM) };
    let st = p.wait().unwrap();
    assert_eq!(st.code(), Some(42), "{st:?}");
}
