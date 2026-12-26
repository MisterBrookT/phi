//! Phi for Mac: one native window on the local hub page (the same page the phone uses).
//! The hub (plugins/remote/hub) serves everything; this app only opens it, signed in with this Mac's token,
//! and adds what a page cannot: the dock badge, a global show/hide key, and closing to the dock.
//! Its menu is explicit (`menu`): no item takes a key the page uses (`PAGE_KEYS`), so ⌘W closes a tab, not the window.

use std::{env, fs, path::PathBuf, process::Command, thread, time::Duration};
use tauri::{
    menu::{Menu, MenuItem, PredefinedMenuItem, Submenu},
    utils::config::WindowEffectsConfig,
    webview::NewWindowResponse,
    window::Effect,
    AppHandle, Manager, RunEvent, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder,
    WindowEvent,
};
use tauri_plugin_global_shortcut::ShortcutState;

mod web;

#[cfg(target_os = "macos")]
use tauri::TitleBarStyle;

const DEFAULT_PORT: &str = "8787"; // plugins/core/hub-paths.ts remoteDefaultPort
const TOGGLE_KEY: &str = "Control+Alt+P";
const BADGE_EVERY: Duration = Duration::from_secs(5);

/// The hub token file (plugins/core/hub-paths.ts remoteTokenPath).
fn token_path() -> PathBuf {
    PathBuf::from(env::var("HOME").unwrap_or_default()).join(".pi/agent/phi-remote/token")
}

fn hub_base(port: &str) -> String {
    format!("http://127.0.0.1:{port}")
}

/// The page URL: token in the fragment (never sent over the wire; the page stores it and clears the hash).
fn page_url(base: &str, token: &str) -> String {
    format!("{base}/#token={token}")
}

/// Runs in the page before its own scripts: marks it as the Mac app (`<html class="is-mac-app">`) so its glass CSS
/// (plugins/remote/web/core/css/11-layout-wide.ts) turns on. `<html>` does not exist yet, so it waits for the DOM.
/// First-open size: Otty's window, 1747 x 891 (brook 12-11); later opens restore the saved size and position.
const DEFAULT_SIZE: (f64, f64) = (1747.0, 891.0);

#[cfg(target_os = "macos")]
/// Where Otty puts the traffic lights: the close button's left edge 8 pt in and its top 9 pt down (otty-beautiful.png).
const TRAFFIC_LIGHTS: tauri::LogicalPosition<f64> = tauri::LogicalPosition::new(8.0, 9.0);

const MAC_APP_SCRIPT: &str = "document.addEventListener('DOMContentLoaded',()=>document.documentElement.classList.add('is-mac-app'));";

/// The glass, as Otty's glass themes (`[window] material = "glass"`): Liquid Glass (NSGlassEffectView, macOS 26) behind
/// the whole window, untinted, so the wallpaper's colour shows through the sidebar and inspector. It stays live when Phi
/// is not in front. The page draws its own tints on it.
fn glass() -> WindowEffectsConfig {
    WindowEffectsConfig {
        effects: vec![Effect::LiquidGlassRegular],
        ..Default::default()
    }
}

/// Only web addresses leave the app: a terminal's output can hold any link.
fn is_web(url: &Url) -> bool {
    matches!(url.scheme(), "http" | "https")
}

/// How many sessions need brook, from the hub's /api/sessions JSON: an open question (`asks`) or a 4u card (`card`),
/// the same "needs you" mark the page draws (status-row sessionState). `waiting` is a session waiting on others: not counted.
fn waiting_sessions(sessions: &serde_json::Value) -> i64 {
    let waits = |s: &serde_json::Value| {
        s.get("asks").is_some() || s.get("card").is_some_and(|c| !c.is_null())
    };
    sessions
        .as_array()
        .map_or(0, |a| a.iter().filter(|s| waits(s)).count() as i64)
}

/// The dock badge: the count of sessions that need brook, none at zero or when the hub is down.
fn badge_loop(window: WebviewWindow, base: String, token: String) {
    loop {
        let sessions = ureq::get(&format!("{base}/api/sessions"))
            .set("Authorization", &format!("Bearer {token}"))
            .timeout(Duration::from_secs(3))
            .call()
            .ok()
            .and_then(|r| r.into_json::<serde_json::Value>().ok());
        let n = sessions.as_ref().map_or(0, waiting_sessions);
        let _ = window.set_badge_count((n > 0).then_some(n));
        thread::sleep(BADGE_EVERY);
    }
}

fn show(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.set_focus();
    }
}

#[cfg(test)]
/// Keys the page handles (plugins/remote/web keyboard shortcuts). A menu item with one of these would take it first.
const PAGE_KEYS: &[&str] = &[
    "Cmd+W",
    "Cmd+T",
    "Cmd+N",
    "Cmd+Shift+T",
    "Cmd+Shift+[",
    "Cmd+Shift+]",
    "Cmd+1",
    "Cmd+2",
    "Cmd+3",
    "Cmd+4",
    "Cmd+5",
    "Cmd+6",
    "Cmd+7",
    "Cmd+8",
    "Cmd+9",
    "Cmd+D",
    "Cmd+Shift+D",
    "Cmd+F",
    "Cmd+G",
    "Cmd+K",
    "Cmd+J",
    "Cmd+,",
    "Cmd+=",
    "Cmd+-",
    "Cmd+0",
    "Cmd+[",
    "Cmd+]",
    "Ctrl+Cmd+Up",
    "Ctrl+Cmd+Down",
    "Ctrl+Cmd+Left",
    "Ctrl+Cmd+Right",
    "Cmd+Shift+Up",
    "Cmd+Shift+Down",
    "Cmd+Shift+Left",
    "Cmd+Shift+Right",
    "Cmd+Shift+P",
    "Cmd+Shift+O",
    "Cmd+Shift+L",
    "Cmd+Shift+I",
    "Cmd+Shift+R",
    "Cmd+Shift+U",
    "Cmd+Shift+F",
    "Cmd+Shift+X",
    "Cmd+Shift+V",
    "Cmd+Shift+Enter",
    "Cmd+.",
    "Cmd+E",
    "Cmd+S",
];

#[cfg(test)]
/// Every key the menu takes: the predefined items' fixed keys (muda) and ours. Checked against PAGE_KEYS in tests.
const MENU_KEYS: &[&str] = &[
    "Cmd+H",       // Hide Phi
    "Alt+Cmd+H",   // Hide Others
    "Cmd+Q",       // Quit
    "Cmd+Z",       // Undo
    "Shift+Cmd+Z", // Redo
    "Cmd+X",       // Cut
    "Cmd+C",       // Copy
    "Cmd+V",       // Paste
    "Cmd+A",       // Select All
    "Cmd+M",       // Minimize
    "Ctrl+Cmd+F",  // Enter Full Screen
    CLOSE_WINDOW_KEY,
];

const CLOSE_WINDOW_ID: &str = "close-window";
const CLOSE_WINDOW_KEY: &str = "Shift+Cmd+W";

/// The app menu, built by hand: Tauri's default one gives Close Window ⌘W, which the page needs to close a tab.
/// Edit stays: WKWebView only gets the clipboard keys through these menu items.
fn menu(app: &AppHandle) -> tauri::Result<Menu<tauri::Wry>> {
    let close = MenuItem::with_id(
        app,
        CLOSE_WINDOW_ID,
        "Close Window",
        true,
        Some(CLOSE_WINDOW_KEY),
    )?;
    Menu::with_items(
        app,
        &[
            &Submenu::with_items(
                app,
                "Phi",
                true,
                &[
                    &PredefinedMenuItem::about(app, None, None)?,
                    &PredefinedMenuItem::separator(app)?,
                    &PredefinedMenuItem::hide(app, None)?,
                    &PredefinedMenuItem::hide_others(app, None)?,
                    &PredefinedMenuItem::separator(app)?,
                    &PredefinedMenuItem::quit(app, None)?,
                ],
            )?,
            &Submenu::with_items(
                app,
                "Edit",
                true,
                &[
                    &PredefinedMenuItem::undo(app, None)?,
                    &PredefinedMenuItem::redo(app, None)?,
                    &PredefinedMenuItem::separator(app)?,
                    &PredefinedMenuItem::cut(app, None)?,
                    &PredefinedMenuItem::copy(app, None)?,
                    &PredefinedMenuItem::paste(app, None)?,
                    &PredefinedMenuItem::select_all(app, None)?,
                ],
            )?,
            &Submenu::with_items(
                app,
                "Window",
                true,
                &[
                    &PredefinedMenuItem::minimize(app, None)?,
                    &PredefinedMenuItem::fullscreen(app, None)?,
                    &PredefinedMenuItem::separator(app)?,
                    &close,
                ],
            )?,
        ],
    )
}

fn toggle(app: &AppHandle) {
    match app.get_webview_window("main") {
        Some(w) if w.is_visible().unwrap_or(false) && w.is_focused().unwrap_or(false) => {
            drop(w.hide())
        }
        _ => show(app),
    }
}

/// `Phi --run <cmd> [args]`: run a command as a child of Phi and exit with its code, before Tauri starts (no window,
/// no Dock icon). launchd jobs (the 4u daemon, msgsync) run through it, so macOS grants them Phi's Full Disk Access.
/// Same as a tiny launcher: posix_spawn, forward SIGTERM/INT/HUP to the child, return its exit code (127 if it cannot start).
mod run {
    use std::{
        ffi::CString,
        ptr,
        sync::atomic::{AtomicI32, Ordering},
    };

    static CHILD: AtomicI32 = AtomicI32::new(0);

    extern "C" fn forward(sig: libc::c_int) {
        let pid = CHILD.load(Ordering::SeqCst);
        if pid > 0 {
            unsafe { libc::kill(pid, sig) };
        }
    }

    extern "C" {
        static environ: *const *mut libc::c_char;
    }

    pub fn run(args: &[String]) -> i32 {
        let Some(cmd) = args.first() else { return 2 };
        let Ok(c_args) = args
            .iter()
            .map(|a| CString::new(a.as_str()))
            .collect::<Result<Vec<_>, _>>()
        else {
            return 2;
        };
        let mut argv: Vec<*mut libc::c_char> =
            c_args.iter().map(|a| a.as_ptr() as *mut _).collect();
        argv.push(ptr::null_mut());
        let path = CString::new(cmd.as_str()).unwrap_or_default();
        unsafe {
            for s in [libc::SIGTERM, libc::SIGINT, libc::SIGHUP] {
                libc::signal(s, forward as *const () as libc::sighandler_t);
            }
            let mut pid: libc::pid_t = 0;
            if libc::posix_spawn(
                &mut pid,
                path.as_ptr(),
                ptr::null(),
                ptr::null(),
                argv.as_ptr(),
                environ,
            ) != 0
            {
                return 127;
            }
            CHILD.store(pid, Ordering::SeqCst);
            let mut st: libc::c_int = 0;
            while libc::waitpid(pid, &mut st, 0) < 0 {}
            if libc::WIFEXITED(st) {
                libc::WEXITSTATUS(st)
            } else {
                1
            }
        }
    }
}

fn main() {
    let args: Vec<String> = env::args().skip(1).collect();
    if args.first().map(String::as_str) == Some("--run") {
        std::process::exit(run::run(&args[1..]));
    }
    let base = hub_base(&env::var("PHI_REMOTE_PORT").unwrap_or_else(|_| DEFAULT_PORT.into()));
    let token = fs::read_to_string(token_path())
        .unwrap_or_default()
        .trim()
        .to_string();
    let url = page_url(&base, &token).parse().expect("hub URL");
    let keys = tauri_plugin_global_shortcut::Builder::new()
        .with_shortcut(TOGGLE_KEY)
        .expect("toggle key")
        .with_handler(|app, _, e| {
            if e.state == ShortcutState::Pressed {
                toggle(app)
            }
        })
        .build();
    tauri::Builder::default()
        .menu(menu)
        // Close Window hides, like the red button (CloseRequested below).
        .on_menu_event(|app, e| {
            if e.id() == CLOSE_WINDOW_ID {
                if let Some(w) = app.get_webview_window("main") {
                    let _ = w.hide();
                }
            }
        })
        .plugin(keys)
        // Remembers the window's size and position across launches, like Otty (brook 12-11).
        .plugin(tauri_plugin_window_state::Builder::default().build())
        // Web tabs of the new page: child browser views over the tab's pane (src/web.rs).
        .invoke_handler(tauri::generate_handler![
            web::web_show,
            web::web_hide,
            web::web_close
        ])
        .setup(move |app| {
            let builder = WebviewWindowBuilder::new(app, "main", WebviewUrl::External(url))
                .title("Phi")
                .inner_size(DEFAULT_SIZE.0, DEFAULT_SIZE.1)
                .transparent(true)
                .effects(glass());
            // Otty's window: no system title bar; the page draws the title centred in its own top strip and the traffic
            // lights float over the sidebar (brook 12-13). The page marks its top strips as drag regions. macOS only.
            #[cfg(target_os = "macos")]
            let builder = builder
                .title_bar_style(TitleBarStyle::Overlay)
                .hidden_title(true)
                .traffic_light_position(TRAFFIC_LIGHTS);
            let window = builder
                .initialization_script(MAC_APP_SCRIPT)
                // A link the page opens in a new window goes to the default browser; without this WebKit drops it.
                .on_new_window(|url, _| {
                    if is_web(&url) {
                        let _ = Command::new("/usr/bin/open").arg(url.as_str()).spawn();
                    }
                    NewWindowResponse::Deny
                })
                // The page puts the session name in document.title; it becomes the window title, as in Otty.
                .on_document_title_changed(|w, t| {
                    let _ = w.set_title(&t);
                })
                .build()?;
            thread::spawn(move || badge_loop(window, base, token));
            Ok(())
        })
        // Closing the window keeps Phi in the dock (and the badge live); quit with Cmd+Q.
        .on_window_event(|w, e| {
            if let WindowEvent::CloseRequested { api, .. } = e {
                api.prevent_close();
                let _ = w.hide();
            }
        })
        .build(tauri::generate_context!())
        .expect("Phi failed to start")
        .run(on_run);
}

/// A click on the dock icon brings the hidden window back (macOS only; other systems have no reopen event).
fn on_run(app: &AppHandle, e: RunEvent) {
    #[cfg(target_os = "macos")]
    if let RunEvent::Reopen { .. } = e {
        show(app)
    }
    #[cfg(not(target_os = "macos"))]
    let _ = (app, e);
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn s(v: &[&str]) -> Vec<String> {
        v.iter().map(|x| x.to_string()).collect()
    }

    #[test]
    fn only_web_addresses_leave_the_app() {
        for (url, ok) in [
            ("https://ok.test/a?b=1", true),
            ("http://localhost:3000/", true),
            ("file:///etc/hosts", false),
            ("ssh://host", false),
        ] {
            assert_eq!(super::is_web(&url.parse().unwrap()), ok, "{url}");
        }
    }

    #[test]
    fn run_returns_the_child_exit_code() {
        assert_eq!(run::run(&s(&["/bin/sh", "-c", "exit 7"])), 7);
        assert_eq!(run::run(&s(&["/bin/sh", "-c", "exit 0"])), 0);
        assert_eq!(run::run(&s(&["/nonexistent/cmd"])), 127);
        assert_eq!(run::run(&[]), 2);
    }

    /// A key as a sorted set of modifiers plus the key, so "Shift+Cmd+W" equals "Cmd+Shift+W".
    fn norm(k: &str) -> String {
        let mut parts: Vec<String> = k
            .split('+')
            .map(|p| match p {
                "CmdOrCtrl" | "CommandOrControl" | "Command" | "Super" | "Meta" => "CMD".into(),
                "Control" => "CTRL".into(),
                "Option" => "ALT".into(),
                p => p.to_uppercase(),
            })
            .collect();
        let key = parts.pop().unwrap_or_default();
        parts.sort();
        parts.push(key);
        parts.join("+")
    }

    // brook 12-13: "make sure the app menu does not swallow keys the page needs" (⌘W closed the window, not the tab).
    #[test]
    fn no_menu_key_is_a_page_key() {
        let page: Vec<String> = PAGE_KEYS.iter().map(|k| norm(k)).collect();
        for k in MENU_KEYS {
            assert!(!page.contains(&norm(k)), "menu key {k} is a page key");
        }
        assert!(page.contains(&norm("CmdOrCtrl+W")), "⌘W reaches the page");
        assert_eq!(norm(CLOSE_WINDOW_KEY), norm("Cmd+Shift+W"));
    }

    #[test]
    fn the_first_window_is_otty_sized() {
        assert_eq!(DEFAULT_SIZE, (1747.0, 891.0));
    }

    #[test]
    fn page_url_puts_the_token_in_the_fragment() {
        assert_eq!(
            page_url(&hub_base("8787"), "abc"),
            "http://127.0.0.1:8787/#token=abc"
        );
    }

    #[test]
    fn the_page_is_marked_as_the_mac_app_once_the_dom_exists() {
        assert!(MAC_APP_SCRIPT.contains("classList.add('is-mac-app')"));
        assert!(MAC_APP_SCRIPT.starts_with("document.addEventListener('DOMContentLoaded'"));
    }

    // brook 12-19 (live shots, light mode on his green wallpaper): "Otty's sidebar and inspector are clearly lime green
    // from the desktop; Phi's are flat grey-beige". Otty's glass themes use `material = "glass"`, which its binary draws
    // with NSGlassEffectView (Liquid Glass, macOS 26); the NSVisualEffectView Sidebar material greys the wallpaper out.
    #[test]
    fn the_window_is_liquid_glass_like_otty() {
        let g = glass();
        assert!(matches!(g.effects.as_slice(), [Effect::LiquidGlassRegular]));
        assert!(
            g.color.is_none(),
            "no tint: the wallpaper colour shows, as in Otty"
        );
    }

    #[test]
    fn badge_counts_sessions_that_need_brook() {
        let s = json!([{ "asks": "deploy?" }, { "waiting": 2 }, {}, { "card": { "id": "x" } }, { "card": null }]);
        assert_eq!(
            waiting_sessions(&s),
            2,
            "a question or a card; a session waiting on others is not"
        );
        assert_eq!(waiting_sessions(&json!({ "error": "401" })), 0);
    }
}
