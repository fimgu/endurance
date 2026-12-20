#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

#[cfg(target_os = "macos")]
mod credentials;
mod pins;

fn main() {
    let builder = tauri::Builder::default();
    #[cfg(target_os = "macos")]
    let builder = builder
        .append_invoke_initialization_script(";window.__ENDURANCE_KEYCHAIN__ = true;")
        .invoke_handler(tauri::generate_handler![
            credentials::save_token,
            credentials::load_token,
            credentials::delete_token,
        ]);

    builder
        .run(tauri::generate_context!())
        .expect("failed to start Endurance");
}
