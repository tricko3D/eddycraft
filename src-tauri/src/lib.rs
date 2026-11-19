mod placement_print;
pub mod kicad;
mod assets;
mod recovery;
mod logging;
mod input_devices;
mod child_process;
mod project_file;
mod project_open;
pub mod routing;

use std::fs;
use std::path::PathBuf;

#[tauri::command]
fn save_project(path: String, contents: String) -> Result<(), String> {
    let path = PathBuf::from(path);
    project_file::validate_extension(&path)?;
    let encoded = project_file::encode(&contents)?;
    let parent = path.parent().ok_or("Invalid project path")?;
    let temp = parent.join(format!(
        ".{}.tmp",
        path.file_name().and_then(|s| s.to_str()).ok_or("Invalid project filename")?
    ));
    fs::write(&temp, encoded).map_err(|error| error.to_string())?;
    fs::rename(&temp, &path).map_err(|error| error.to_string())
}

#[tauri::command]
fn load_project(path: String) -> Result<String, String> {
    let path = PathBuf::from(path);
    project_file::validate_extension(&path)?;
    let bytes = fs::read(&path).map_err(|error| error.to_string())?;
    project_file::decode(&bytes)
}

/// Show the editor only once React has painted its first frame.
#[tauri::command]
fn show_main_window(app: tauri::AppHandle) -> Result<(), String> {
    use tauri::Manager;
    let main=app.get_webview_window("main")
        .ok_or_else(|| "Main window is unavailable".to_string())?;
    main.show().map_err(|error|error.to_string())?;
    main.set_focus().map_err(|error|error.to_string())?;
    if let Some(splash)=app.get_webview_window("splashscreen") {
        let _=splash.close();
    }
    Ok(())
}

#[tauri::command]
fn app_health() -> &'static str {
    "EddyCraft native backend ready"
}

/// Update the native macOS File > Open Recent submenu from the local project history.
/// The actual file paths remain in the frontend; menu entries use only indices.
#[tauri::command]
fn set_macos_recent_menu(app: tauri::AppHandle, names: Vec<String>) -> Result<(), String> {
    #[cfg(target_os="macos")]
    {
        use tauri::Manager;
        use tauri::menu::{MenuItem, MenuItemKind};
        let menu=app.menu().ok_or("No application menu is installed")?;
        let file=menu.get("file-menu")
            .and_then(|item|match item {
                MenuItemKind::Submenu(submenu)=>Some(submenu),
                _=>None,
            }).ok_or("File menu is unavailable")?;
        let recent=file.get("recent-menu")
            .and_then(|item|match item {
                MenuItemKind::Submenu(submenu)=>Some(submenu),
                _=>None,
            }).ok_or("Open Recent submenu is unavailable")?;
        for _ in 0..recent.items().map_err(|error|error.to_string())?.len() {
            recent.remove_at(0).map_err(|error|error.to_string())?;
        }
        for (index,name) in names.iter().take(5).enumerate() {
            let item=MenuItem::with_id(&app,format!("recent-item-{index}"),
                name.chars().take(90).collect::<String>(),true,None::<&str>)
                .map_err(|error|error.to_string())?;
            recent.append(&item).map_err(|error|error.to_string())?;
        }
        if !names.is_empty() {
            let divider=tauri::menu::PredefinedMenuItem::separator(&app)
                .map_err(|error|error.to_string())?;
            recent.append(&divider).map_err(|error|error.to_string())?;
        }
        let more=MenuItem::with_id(&app,"recent-more","See More…",true,None::<&str>)
            .map_err(|error|error.to_string())?;
        recent.append(&more).map_err(|error|error.to_string())?;
        return Ok(());
    }
    #[cfg(not(target_os="macos"))]
    {
        let _=(app,names);
        Ok(())
    }
}

#[cfg(target_os="macos")]
fn install_macos_menu(app:&mut tauri::App)->tauri::Result<()>{
    use tauri::menu::{MenuBuilder,SubmenuBuilder,MenuItem};
    use tauri::{Emitter,Manager};
    // The first submenu is the native application menu.
    let app_menu=SubmenuBuilder::new(app,"EddyCraft")
        .text("about","About EddyCraft")
        .separator()
        .text("settings","Settings…")
        .separator()
        .text("quit","Quit EddyCraft")
        .build()?;
    let new_item=MenuItem::with_id(app,"new","New Circuit",true,Some("Cmd+N"))?;
    let open_item=MenuItem::with_id(app,"open","Open…",true,Some("Cmd+O"))?;
    let save_item=MenuItem::with_id(app,"save","Save",true,Some("Cmd+S"))?;
    let save_as_item=MenuItem::with_id(app,"save-as","Save As…",true,Some("Cmd+Shift+S"))?;
    let recent=SubmenuBuilder::with_id(app,"recent-menu","Open Recent")
        .text("recent-more","See More…")
        .build()?;
    let file=SubmenuBuilder::with_id(app,"file-menu","File")
        .item(&new_item).item(&open_item)
        .item(&recent)
        .separator().item(&save_item).item(&save_as_item)
        .separator().text("refresh-kicad","Sync KiCad")
        .text("settings","Settings…")
        .text("resolve-footprints","Resolve Missing Footprints…")
        .build()?;
    let edit=SubmenuBuilder::new(app,"Edit")
        .text("undo","Undo")
        .text("redo","Redo")
        .separator()
        .text("select","Select")
        .text("select-all-components","Select All Components")
        .text("select-all-wires","Select All Wires")
        .text("unplace-component","Unplace Component")
        .text("delete-wire","Delete Wire")
        .build()?;
    let view=SubmenuBuilder::new(app,"View")
        .text("view-isometric","Isometric")
        .text("view-top","Top")
        .text("view-bottom","Bottom")
        .text("view-front","Front")
        .text("view-left","Left")
        .text("view-right","Right")
        .separator()
        .text("toggle-grid","Show Grid")
        .text("toggle-browser","Circuit Browser")
        .text("toggle-inspector","Properties Inspector")
        .build()?;
    let documentation=MenuItem::with_id(app,"documentation","Documentation",false,None::<&str>)?;
    let help=SubmenuBuilder::new(app,"Help")
        .text("help","Controls and Shortcuts")
        .item(&documentation)
        .text("about","About EddyCraft")
        .build()?;
    let menu=MenuBuilder::new(app).items(&[&app_menu,&file,&edit,&view,&help]).build()?;
    app.set_menu(menu)?;
    app.on_menu_event(move|app,event|{
        if event.id().0=="quit"{
            if let Some(window)=app.get_webview_window("main"){let _=window.close();}
        }else{
            let _=app.emit("protobo:native-menu",event.id().0.as_str());
        }
    });
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let mut builder = tauri::Builder::default()
        .manage(project_open::PendingOpen::default());

    // Windows opens an associated file via a second process. Forward it into
    // the existing editor, instead of showing a second blank CAD window.
    #[cfg(target_os = "windows")]
    {
        builder = builder.plugin(tauri_plugin_single_instance::init(|app, args, cwd| {
            use tauri::Manager;
            project_open::receive_args(app, args.into_iter().skip(1), std::path::Path::new(&cwd));
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.show();
                let _ = window.set_focus();
            }
        }));
    }

    builder
        .manage(kicad::watch::SourceWatchState::default())
        .manage(routing::RoutingRuntime::default())
.plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            #[cfg(target_os="windows")]
            {
                let cwd = std::env::current_dir().unwrap_or_else(|_| PathBuf::from("."));
                project_open::receive_args(app.handle(), std::env::args().skip(1), &cwd);
            }
            #[cfg(target_os="macos")]
            install_macos_menu(app)?;
            {
                use tauri::Manager;
                let fallback=app.handle().clone();
                std::thread::spawn(move||{
                    std::thread::sleep(std::time::Duration::from_secs(12));
                    if let Some(main)=fallback.get_webview_window("main") {
                        if let Ok(false)=main.is_visible() {
                            let _=main.show();
                            if let Some(splash)=fallback.get_webview_window("splashscreen") {
                                let _=splash.close();
                            }
                        }
                    }
                });
            }
            if let Err(error) = logging::initialize(app.handle()) {
                eprintln!("Could not initialize EddyCraft application log: {error}");
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            project_open::take_pending_project_open,
            app_health,
            placement_print::print_placement_sheet,
            placement_print::save_placement_pdf,
            show_main_window,
            set_macos_recent_menu,
            routing::run_autorouter,
            routing::cancel_autorouter,
            routing::routing_cache_save,
            routing::routing_cache_load,
            routing::routing_cache_clear,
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
        .build(tauri::generate_context!())
        .expect("error while building EddyCraft")
        .run(|app, event| {
            // Finder sends file-open URLs to the running app, also on cold start.
            #[cfg(target_os="macos")]
            if let tauri::RunEvent::Opened { urls } = event {
                for url in urls {
                    if let Ok(path) = url.to_file_path() {
                        project_open::queue(app, path);
                    }
                }
            }
            #[cfg(not(target_os="macos"))]
            let _ = (app, event);
        });
}

