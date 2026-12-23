mod app_icon;
mod app_menu;
mod commands;
mod fvm;
mod fvm_cli_updater;
mod i18n;
mod proxy;
mod tray;
mod updater;

use commands::AppState;
use fvm::runner::CancelRegistry;
use fvm::watcher::spawn_fvm_watcher;
use std::sync::Arc;
use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app_state = AppState {
        cancel_registry: Arc::new(CancelRegistry::default()),
    };

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(win) = app.get_webview_window("main") {
                let _ = win.unminimize();
                let _ = win.show();
                let _ = win.set_focus();
            }
        }))
        .manage(app_state)
        .setup(|app| {
            let handle = app.handle().clone();
            i18n::init_language(&handle);
            app_icon::init_app_icon(&handle);
            proxy::init_proxy_settings(&handle);
            if let Err(err) = app_menu::init_app_menu(&handle) {
                eprintln!("Warning: failed to initialize macOS app menu: {err}");
            }
            if let Err(err) = tray::init_tray(&handle) {
                eprintln!("Warning: failed to initialize macOS tray icon: {err}");
            }
            spawn_fvm_watcher(handle);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_workspace_snapshot,
            commands::get_releases,
            commands::run_fvm_stream,
            commands::cancel_fvm_request,
            commands::execute_spawn_matrix,
            commands::get_doctor_report,
            commands::fix_zshrc_path,
            commands::set_app_icon,
            commands::get_proxy_settings,
            commands::set_proxy_settings,
            commands::detect_system_proxy,
            commands::test_proxy_connectivity,
            commands::get_app_language,
            commands::set_app_language,
            commands::get_app_version,
            commands::check_for_updates,
            commands::download_update_asset,
            commands::cancel_update_download,
            commands::open_downloaded_update,
            commands::check_fvm_cli_update,
            commands::upgrade_fvm_cli,
            commands::cancel_fvm_cli_upgrade,
        ])
        .run(tauri::generate_context!())
        .expect("error while running FVM Orbit");
}
