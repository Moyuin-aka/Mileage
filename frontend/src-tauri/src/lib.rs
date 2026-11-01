#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // The webview blocks window.open, so "open the release page" needs a
        // real hand-off to the system browser.
        .plugin(tauri_plugin_opener::init())
        // In-app updates: check, download, install.
        .plugin(tauri_plugin_updater::Builder::new().build())
        // relaunch() after an update is installed.
        .plugin(tauri_plugin_process::init())
        .run(tauri::generate_context!())
        .expect("error while running Mileage desktop client");
}
