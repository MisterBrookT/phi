fn main() {
    // The page's web tabs call these (src/web.rs); capabilities/web-tabs.json lets the hub page (a remote URL) call them.
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(
        tauri_build::AppManifest::new().commands(&[
            "web_show",
            "web_hide",
            "web_close",
            "page_recycle",
        ]),
    ))
    .expect("tauri build");
}
