#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

#[cfg(target_os = "macos")]
mod credentials;
mod pins;
#[cfg(target_os = "macos")]
mod preview;
#[cfg(target_os = "macos")]
mod updates;

fn main() {
    let builder = tauri::Builder::default();
    #[cfg(target_os = "macos")]
    let builder = if std::env::args().nth(1).as_deref() == Some("--local-preview") {
        builder
            .manage(preview::from_stdin())
            .append_invoke_initialization_script(";window.__ENDURANCE_PREVIEW__ = true;")
    } else {
        builder
    };
    #[cfg(target_os = "macos")]
    let builder = builder
        .plugin(tauri_plugin_notification::init())
        .append_invoke_initialization_script(";window.__ENDURANCE_NOTIFICATIONS__ = true;")
        .append_invoke_initialization_script(";window.__ENDURANCE_KEYCHAIN__ = true;")
        .invoke_handler(tauri::generate_handler![
            credentials::save_token,
            credentials::load_token,
            credentials::delete_token,
            preview::take_preview,
        ]);

    #[cfg(target_os = "macos")]
    let builder = builder.setup(updates::setup);

    builder
        .run(tauri::generate_context!())
        .expect("failed to start Endurance");
}
