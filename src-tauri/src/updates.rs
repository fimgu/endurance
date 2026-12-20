//! Release builds opt in by including a signed update feed in their Tauri config.
//! Only the native process can check for updates and authorize installation.
use std::time::Duration;
use tauri::{App, AppHandle};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons};
use tauri_plugin_updater::UpdaterExt;

pub fn setup(app: &mut App) -> Result<(), Box<dyn std::error::Error>> {
    if !app.config().plugins.0.contains_key("updater") || cfg!(debug_assertions) {
        return Ok(());
    }

    app.handle().plugin(tauri_plugin_dialog::init())?;
    app.handle()
        .plugin(tauri_plugin_updater::Builder::new().build())?;
    let handle = app.handle().clone();
    tauri::async_runtime::spawn(async move {
        if check(handle).await.is_err() {
            eprintln!("Endurance could not check for updates.");
        }
    });
    Ok(())
}

async fn check(app: AppHandle) -> tauri_plugin_updater::Result<()> {
    let updater = app
        .updater_builder()
        .timeout(Duration::from_secs(120))
        .build()?;
    let Some(update) = updater.check().await? else {
        return Ok(());
    };
    let prompt = format!(
        "Endurance {} is available. Install it for the next launch?",
        update.version
    );
    app.dialog()
        .message(prompt)
        .buttons(MessageDialogButtons::OkCancelCustom(
            "Install".into(),
            "Later".into(),
        ))
        .show(move |accepted| {
            if accepted {
                tauri::async_runtime::spawn(async move {
                    let result = update.download_and_install(|_, _| {}, || {}).await;
                    let message = if result.is_ok() {
                        "Endurance has been updated. Reopen the app when you’re ready."
                    } else {
                        "Endurance could not install the update. Try again on your next launch."
                    };
                    app.dialog().message(message).show(|_| {});
                });
            }
        });
    Ok(())
}
