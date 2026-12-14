//! Web tabs on the new page (brook 12-12, docs/page-plugins.md): a real browser view per tab, a Tauri child webview placed
//! over the tab's pane in the main window. The page (features/web-tab) calls `web_show` with the pane's rectangle in CSS
//! pixels whenever it moves or the tab comes to the front, `web_hide` when the tab goes behind (or a menu or sheet opens over
//! it), and `web_close` when the tab closes. Child webviews need tauri's "unstable" feature (`Window::add_child`).
use tauri::{
    webview::WebviewBuilder, AppHandle, LogicalPosition, LogicalSize, Manager, Rect, Runtime,
    WebviewUrl,
};

/// A web tab's view label is "web-<tab id>"; nothing else may be touched through these commands.
pub fn valid_label(label: &str) -> bool {
    label.len() > 4
        && label.len() <= 64
        && label.starts_with("web-")
        && label[4..]
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

/// Only http(s) pages open in a web tab.
pub fn web_url(url: &str) -> Result<tauri::Url, String> {
    let u: tauri::Url = url
        .parse()
        .map_err(|_| format!("not a web address: {url}"))?;
    match u.scheme() {
        "http" | "https" => Ok(u),
        s => Err(format!("not a web address ({s})")),
    }
}

fn rect(x: f64, y: f64, w: f64, h: f64) -> Rect {
    Rect {
        position: LogicalPosition::new(x.max(0.0), y.max(0.0)).into(),
        size: LogicalSize::new(w.max(1.0), h.max(1.0)).into(),
    }
}

/// The title bar's height in points: the window frame minus the area the page gets. With the overlay title bar
/// (main.rs) the page runs under the bar, so this is 0; a window with a system bar gets the bar's height.
fn title_bar<R: Runtime>(window: &tauri::Window<R>) -> f64 {
    #[cfg(target_os = "macos")]
    if let Ok(ns) = window.ns_window() {
        // SAFETY: tauri hands out the live NSWindow of this window; we only read rectangles.
        let w = unsafe { &*(ns as *const objc2_app_kit::NSWindow) };
        let frame = w.frame();
        return (frame.size.height - w.contentRectForFrameRect(frame).size.height).max(0.0);
    }
    let _ = window;
    0.0
}

#[tauri::command]
pub fn web_show<R: Runtime>(
    app: AppHandle<R>,
    label: String,
    url: String,
    x: f64,
    y: f64,
    w: f64,
    h: f64,
) -> Result<(), String> {
    if !valid_label(&label) {
        return Err("bad web tab label".into());
    }
    // x, y: the pane in the page; wry places a child from the window's top edge, above the title bar.
    let window = app.get_window("main").ok_or("no main window")?;
    let r = rect(x, y + title_bar(&window), w, h);
    if let Some(v) = app.get_webview(&label) {
        v.set_bounds(r).map_err(|e| e.to_string())?;
        return v.show().map_err(|e| e.to_string());
    }
    let url = web_url(&url)?;
    window
        .add_child(
            WebviewBuilder::new(&label, WebviewUrl::External(url)),
            r.position,
            r.size,
        )
        .map(|_| ())
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn web_hide<R: Runtime>(app: AppHandle<R>, label: String) -> Result<(), String> {
    match app.get_webview(&label) {
        Some(v) if valid_label(&label) => v.hide().map_err(|e| e.to_string()),
        _ => Ok(()),
    }
}

#[tauri::command]
pub fn web_close<R: Runtime>(app: AppHandle<R>, label: String) -> Result<(), String> {
    match app.get_webview(&label) {
        Some(v) if valid_label(&label) => v.close().map_err(|e| e.to_string()),
        _ => Ok(()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_web_tab_labels() {
        assert!(valid_label("web-mj2k3x"));
        assert!(!valid_label("main"));
        assert!(!valid_label("web-"));
        assert!(!valid_label("web-a/b"));
    }

    #[test]
    fn only_http_pages() {
        assert!(web_url("https://example.com/x").is_ok());
        assert!(web_url("http://localhost:3000/").is_ok());
        assert!(web_url("file:///etc/passwd").is_err());
        assert!(web_url("javascript:alert(1)").is_err());
    }

    #[test]
    fn a_pane_rect_never_goes_negative_or_empty() {
        let r = rect(-5.0, 10.0, 0.0, 300.0);
        assert_eq!(
            r.position,
            tauri::Position::Logical(LogicalPosition::new(0.0, 10.0))
        );
        assert_eq!(r.size, tauri::Size::Logical(LogicalSize::new(1.0, 300.0)));
    }
}
