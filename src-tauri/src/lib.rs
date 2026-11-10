pub mod kicad;
mod assets;
mod recovery;
mod logging;
mod input_devices;
mod routing;

use std::fs;
use std::path::PathBuf;

#[tauri::command]
fn save_project(path: String, contents: String) -> Result<(), String> {
    let path = PathBuf::from(path);
    let data: serde_json::Value =
        serde_json::from_str(&contents).map_err(|error| format!("Invalid project JSON: {error}"))?;
    if data.get("schemaVersion").and_then(|v| v.as_u64()) != Some(2) {
        return Err("Unsupported ProtoCad project schema".into());
    }
    let parent = path.parent().ok_or("Invalid project path")?;
    let temp = parent.join(format!(
        ".{}.tmp",
        path.file_name()
            .and_then(|s| s.to_str())
            .ok_or("Invalid project filename")?
    ));
    fs::write(&temp, contents).map_err(|error| error.to_string())?;
    fs::rename(&temp, &path).map_err(|error| error.to_string())
}

#[tauri::command]
fn load_project(path: String) -> Result<String, String> {
    let contents = fs::read_to_string(&path).map_err(|error| error.to_string())?;
    let doc: serde_json::Value =
        serde_json::from_str(&contents).map_err(|error| format!("Invalid JSON: {error}"))?;
    if doc.get("schemaVersion").and_then(|v| v.as_u64()) != Some(2) {
        return Err("Unsupported ProtoCad project schema".into());
    }
    Ok(contents)
}

#[tauri::command]
fn export_routing_diagnostics(path: String, contents: String) -> Result<(), String> {
    let destination = PathBuf::from(&path);
    if destination.extension().and_then(|s| s.to_str()) != Some("json") {
        return Err("Routing diagnostics must be saved as a JSON file".into());
    }
    let report: serde_json::Value = serde_json::from_str(&contents)
        .map_err(|error| format!("Invalid diagnostic JSON: {error}"))?;
    if !report.get("format").and_then(|v| v.as_str())
        .is_some_and(|format| format.starts_with("protocad-rust-route-diagnostics-")) {
        return Err("Unsupported ProtoCAD routing diagnostics format".into());
    }
    fs::write(&destination, contents)
        .map_err(|error| format!("Could not save routing diagnostics to {}: {error}", destination.display()))
}

#[tauri::command]
fn app_health() -> &'static str {
    "ProtoCad native backend ready"
}

#[tauri::command]
fn open_proto_devtools(app: tauri::AppHandle) -> Result<(), String> {
    use tauri::Manager;
    let window = app.get_webview_window("main")
        .ok_or_else(|| "Main window is unavailable".to_string())?;
    // Enabled for local bundled test builds via tauri's devtools feature.
    window.open_devtools();
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(kicad::watch::SourceWatchState::default())
        .manage(routing::RoutingRuntime::default())
.plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            if let Err(error) = logging::initialize(app.handle()) {
                eprintln!("Could not initialize ProtoCad application log: {error}");
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            app_health,
            routing::run_autorouter,
            routing::cancel_autorouter,
            routing::diagnose_autorouter,
            export_routing_diagnostics,
            open_proto_devtools,
            input_devices::detect_pointing_devices,
            save_project,
            load_project,
            recovery::write_recovery_snapshot,
            recovery::list_recovery_snapshots,
            recovery::read_recovery_snapshot,
            recovery::discard_recovery_snapshot,
            kicad::importer::import_kicad_project,
            kicad::watch::start_kicad_watch,
            kicad::watch::stop_kicad_watch,
            kicad::library_resolver::repair_kicad_footprints,
            assets::inspect_kicad_assets,
            assets::prepare_kicad_assets,
            assets::inspect_kicad_project_assets,
            assets::prepare_kicad_project_assets,
            assets::get_kicad_asset_progress,
            assets::cancel_kicad_asset_preparation,
            assets::clear_kicad_asset_cache,
            assets::prepare_component_model,
            assets::read_cached_model,
            logging::log_client_event,
            logging::read_application_log,
            logging::export_application_log
        ])
        .run(tauri::generate_context!())
        .expect("error while running ProtoCad");
}
