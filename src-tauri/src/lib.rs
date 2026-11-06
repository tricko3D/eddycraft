pub mod kicad;
mod assets;
mod recovery;
mod logging;
mod input_devices;

use std::fs;
use std::path::PathBuf;

#[tauri::command]
fn save_project(path: String, contents: String) -> Result<(), String> {
    let path = PathBuf::from(path);
    let data: serde_json::Value =
        serde_json::from_str(&contents).map_err(|error| format!("Invalid project JSON: {error}"))?;
    if data.get("schemaVersion").and_then(|v| v.as_u64()) != Some(1) {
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
    if doc.get("schemaVersion").and_then(|v| v.as_u64()) != Some(1) {
        return Err("Unsupported ProtoCad project schema".into());
    }
    Ok(contents)
}

#[tauri::command]
fn app_health() -> &'static str {
    "ProtoCad native backend ready"
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
.plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            if let Err(error) = logging::initialize(app.handle()) {
                eprintln!("Could not initialize ProtoCad application log: {error}");
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            app_health,
            input_devices::detect_pointing_devices,
            save_project,
            load_project,
            recovery::write_recovery_snapshot,
            kicad::importer::import_kicad_project,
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
