//! Read-only footprint library discovery and repair. KiCad's project/global
//! fp-lib-table entries, explicit user-selected libraries and installed
//! libraries all resolve through one path, shared by import and GLB conversion.
use std::{
    collections::{BTreeMap, BTreeSet},
    env, fs,
    io::Write,
    path::{Path, PathBuf},
    time::{SystemTime, UNIX_EPOCH},
};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};
use crate::assets::catalog::{self, LibraryInstallation};
use super::{footprint::{self, PhysicalFootprint}, mapping::parse_kicad_expression};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MissingFootprint {
    pub id: String,
    pub references: Vec<String>,
    pub reason: String,
    pub searched: Vec<String>,
}
#[derive(Default, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct LibraryOverrides {
    libraries: BTreeMap<String, String>,
    files: BTreeMap<String, String>,
}
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FootprintRepair {
    pub footprints: BTreeMap<String, PhysicalFootprint>,
    pub missing: Vec<MissingFootprint>,
    pub diagnostics_path: String,
    /// Every parsed KiCad nickname to library-directory mapping, with manual
    /// overrides applied. Exposed for diagnostics and user inspection.
    pub registered_libraries: BTreeMap<String, String>,
}
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DiagnosticReport { pub path: String, pub contents: String }

fn base(app: &AppHandle) -> Result<PathBuf, String> {
    app.path().app_data_dir().map(|p| p.join("kicad"))
        .map_err(|e| format!("Cannot locate ProtoCad settings: {e}"))
}
fn overrides_path(base: &Path) -> PathBuf { base.join("footprint-locations.json") }
fn log_path(base: &Path) -> PathBuf { base.join("footprint-resolution.log") }
fn stored_overrides(app: &AppHandle) -> Result<LibraryOverrides, String> {
    let path = overrides_path(&base(app)?);
    match fs::read_to_string(&path) {
        Ok(contents) => serde_json::from_str(&contents).map_err(|e|
            format!("Cannot read saved footprint locations at {}: {e}",path.display())),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(LibraryOverrides::default()),
        Err(e) => Err(format!("Cannot read saved footprint locations: {e}")),
    }
}
fn persist_overrides(app: &AppHandle, value: &LibraryOverrides) -> Result<(), String> {
    let base = base(app)?;
    fs::create_dir_all(&base).map_err(|e| e.to_string())?;
    let path = overrides_path(&base);
    let temp = path.with_extension("json.tmp");
    fs::write(&temp, serde_json::to_vec_pretty(value).map_err(|e| e.to_string())?)
        .map_err(|e| e.to_string())?;
    // Windows does not replace an existing destination with rename. Remove
    // only our own preference file; leave every KiCad source untouched.
    if path.exists() { fs::remove_file(&path).map_err(|e| e.to_string())?; }
    fs::rename(temp, path).map_err(|e| e.to_string())
}
pub(crate) fn append_diagnostics(app: &AppHandle, source: &str, details: &str) -> Result<String, String> {
    let base = base(app)?;
    fs::create_dir_all(&base).map_err(|e| e.to_string())?;
    let path = log_path(&base);
    let unix = SystemTime::now().duration_since(UNIX_EPOCH)
        .map(|time| time.as_secs()).unwrap_or(0);
    let mut file = fs::OpenOptions::new().create(true).append(true).open(&path)
        .map_err(|e| format!("Cannot create footprint diagnostics: {e}"))?;
    writeln!(file, "[unix {unix}] {source}\n{details}\n")
        .map_err(|e| format!("Cannot write footprint diagnostics: {e}"))?;
    Ok(path.to_string_lossy().into_owned())
}
fn project_dir(project: &Path) -> &Path {
    if project.is_dir() { project } else { project.parent().unwrap_or(Path::new(".")) }
}
fn major(version: &str) -> &str {
    let v = version.trim_start_matches(|c: char| !c.is_ascii_digit());
    let count = v.chars().take_while(|c| c.is_ascii_digit()).count();
    &v[..count]
}
fn table_paths(project: &Path, version: &str) -> Vec<PathBuf> {
    let mut list = vec![project_dir(project).join("fp-lib-table")];
    let version = major(version);
    if version.is_empty() { return list; }
    if let Some(config) = env::var_os("KICAD_CONFIG_HOME") {
        // KiCad uses a versioned subdirectory of this base path.
        let home = PathBuf::from(config);
        list.push(home.join(format!("{version}.0")).join("fp-lib-table"));
        list.push(home.join("fp-lib-table"));
    }
    if let Some(roaming) = env::var_os("APPDATA") {
        list.push(PathBuf::from(roaming).join("kicad").join(format!("{version}.0"))
            .join("fp-lib-table"));
    }
    if let Some(config) = env::var_os("XDG_CONFIG_HOME") {
        list.push(PathBuf::from(config).join("kicad").join(format!("{version}.0"))
            .join("fp-lib-table"));
    } else if let Some(home) = env::var_os("HOME") {
        list.push(PathBuf::from(home).join(".config").join("kicad")
            .join(format!("{version}.0")).join("fp-lib-table"));
    }
    list
}
fn configured_variables(project: &Path, install: &LibraryInstallation, warnings: &mut Vec<String>)
    -> BTreeMap<String, String> {
    let mut vars = BTreeMap::new();
    for table in table_paths(project,&install.version) {
        let config = table.with_file_name("kicad_common.json");
        if !config.is_file() { continue; }
        match fs::read_to_string(&config)
            .map_err(|e|e.to_string())
            .and_then(|value| serde_json::from_str::<serde_json::Value>(&value)
                .map_err(|e|e.to_string())) {
            Ok(settings) => {
                if let Some(map) = settings.pointer("/environment/vars")
                    .and_then(serde_json::Value::as_object) {
                    for (name,value) in map {
                        if let Some(path) = value.as_str() {
                            vars.insert(name.clone(),path.to_owned());
                        }
                    }
                }
            },
            Err(e) => warnings.push(format!("Cannot read KiCad path settings {}: {e}",config.display())),
        }
    }
    vars
}
fn resolve_uri(uri: &str, project: &Path, install: &LibraryInstallation,
    vars: &BTreeMap<String,String>) -> Option<PathBuf> {
    let mut input = uri.to_owned();
    let root = project_dir(project);
    for _ in 0..12 {
        let Some(start) = input.find("${") else { break };
        let after = &input[start+2..];
        let end = after.find('}')?;
        let variable = &after[..end];
        let replace = if variable == "KIPRJMOD" {
            root.to_path_buf()
        } else if let Some(value) = env::var_os(variable) {
            PathBuf::from(value)
        } else if let Some(value) = vars.get(variable) {
            PathBuf::from(value)
        } else if variable.starts_with("KICAD") && variable.ends_with("_FOOTPRINT_DIR") {
            install.footprint_roots.first()?.clone()
        } else { return None };
        let next = start + 2 + end + 1;
        input = format!("{}{}{}", &input[..start], replace.to_string_lossy(), &input[next..]);
    }
    if input.contains("${") { return None; }
    let normal = input.replace('\\', "/");
    let path = PathBuf::from(normal);
    Some(if path.is_absolute() { path } else { root.join(path) })
}
fn read_table(
    file: &Path, install: &LibraryInstallation, project: &Path,
    vars: &BTreeMap<String,String>, mappings: &mut BTreeMap<String,PathBuf>,
    visited: &mut BTreeSet<PathBuf>, warnings: &mut Vec<String>, depth: usize,
) {
    if !file.is_file() { return; }
    if depth >= 8 {
        warnings.push(format!("Nested footprint table limit reached at {}",file.display()));
        return;
    }
    let normalized = file.canonicalize().unwrap_or_else(|_|file.to_owned());
    if !visited.insert(normalized) { return; }
    let source = match fs::read_to_string(file) {
        Ok(source) => source,
        Err(e) => { warnings.push(format!("Cannot read {}: {e}",file.display())); return; }
    };
    let root = match parse_kicad_expression(&source, "fp_lib_table") {
        Ok(root) => root,
        Err(e) => { warnings.push(format!("Invalid {}: {e}",file.display())); return; }
    };
    for lib in root.children("lib") {
        let (Some(name),Some(uri)) = (lib.field("name"),lib.field("uri")) else { continue };
        let kind = lib.field("type").unwrap_or("KiCad");
        let Some(path) = resolve_uri(uri,project,install,vars) else {
            warnings.push(format!("Cannot expand library path for {name} in {}",file.display()));
            continue;
        };
        match kind {
            "KiCad" => { mappings.insert(name.to_owned(),path); },
            "Table" => read_table(&path,install,project,vars,mappings,visited,warnings,depth+1),
            other => warnings.push(format!(
                "Footprint library {name} uses unsupported format {other} in {}",file.display())),
        }
    }
}
fn parsed_tables(
    install: &LibraryInstallation, project: &Path,
    warnings: &mut Vec<String>,
) -> BTreeMap<String, PathBuf> {
    let vars = configured_variables(project,install,warnings);
    let mut all = BTreeMap::new();
    let mut visited = BTreeSet::new();
    // Global first, project-specific registration takes precedence.
    let mut paths = table_paths(project, &install.version);
    if !paths.is_empty() { paths.rotate_left(1); }
    for table in paths {
        read_table(&table,install,project,&vars,&mut all,&mut visited,warnings,0);
    }
    all
}
fn valid_id(id: &str) -> Option<(&str, &str)> {
    let (library, name) = id.split_once(':')?;
    let allowed = |v: &str| !v.is_empty() && v != "." && v != ".."
        && !v.chars().any(|c| matches!(c, '/' | '\\' | ':'));
    if allowed(library) && allowed(name) { Some((library, name)) } else { None }
}
fn candidate_paths(
    install: &LibraryInstallation, project: &Path, id: &str,
    overrides: &LibraryOverrides, tables: &BTreeMap<String,PathBuf>,
) -> Vec<PathBuf> {
    let Some((library, name)) = valid_id(id) else { return Vec::new() };
    let file = format!("{name}.kicad_mod");
    let folder = format!("{library}.pretty");
    let root = project_dir(project);
    let mut out = Vec::new();
    // KiCad's registered libraries are authoritative when their file exists.
    // Saved manual repairs provide a fallback for unavailable/moved tables.
    if let Some(dir) = tables.get(library) { out.push(dir.join(&file)); }
    if let Some(single) = overrides.files.get(id) { out.push(PathBuf::from(single)); }
    if let Some(dir) = overrides.libraries.get(library) { out.push(PathBuf::from(dir).join(&file)); }
    out.push(root.join(&folder).join(&file));
    out.push(root.join("footprints").join(&folder).join(&file));
    for dir in &install.footprint_roots { out.push(dir.join(&folder).join(&file)); }
    out
}
fn lookup(
    install: &LibraryInstallation, project: &Path, id: &str,
    overrides: &LibraryOverrides, tables: &BTreeMap<String,PathBuf>,
) -> (Option<PhysicalFootprint>, String, Vec<String>) {
    let candidates = candidate_paths(install, project, id, overrides, tables);
    if candidates.is_empty() {
        return (None, "Invalid or missing KiCad footprint identifier".into(), Vec::new());
    }
    let mut issues = Vec::new();
    let mut checked = BTreeSet::new();
    let mut paths = Vec::new();
    for path in candidates {
        if !checked.insert(path.clone()) { continue; }
        paths.push(path.to_string_lossy().into_owned());
        if !path.is_file() { continue; }
        match fs::read_to_string(&path).map_err(|e| e.to_string())
            .and_then(|s| footprint::parse_footprint(id, &s)) {
            Ok(item) => return (Some(item), String::new(), paths),
            Err(e) => issues.push(format!("{}: {e}",path.display())),
        }
    }
    let reason = if issues.is_empty() {
        "Footprint library was not found in the configured search locations".into()
    } else {
        format!("Found a footprint file, but could not read it: {}",issues.join("; "))
    };
    (None, reason, paths)
}
fn installation() -> Result<LibraryInstallation, String> {
    match catalog::detect_installation(None) {
        Ok(install) => Ok(install),
        Err(_) => {
            let (cli,version) = super::importer::kicad_cli()?;
            Ok(LibraryInstallation {cli,version,symbol_roots:Vec::new(),
                footprint_roots:Vec::new(),model_roots:Vec::new()})
        }
    }
}
pub fn find_footprint(
    app: &AppHandle, project: &Path, id: &str,
    install: &LibraryInstallation,
) -> Option<PathBuf> {
    let overrides = stored_overrides(app).unwrap_or_default();
    let mut warnings = Vec::new();
    let tables = parsed_tables(install,project,&mut warnings);
    candidate_paths(install,project,id,&overrides,&tables)
        .into_iter().find(|path|path.is_file())
}
pub fn resolve(
    app: &AppHandle, project: &Path,
    ids: &[(String,Vec<String>)],
    event: &str,
) -> Result<FootprintRepair, String> {
    let install = installation()?;
    let overrides = stored_overrides(app)?;
    let mut warnings = Vec::new();
    let tables = parsed_tables(&install,project,&mut warnings);
    let mut footprints = BTreeMap::new();
    let mut missing = Vec::new();
    let mut registered_libraries: BTreeMap<String, String> = tables.iter()
        .map(|(name,path)| (name.clone(),path.to_string_lossy().into_owned())).collect();
    for (name,path) in &overrides.libraries {
        registered_libraries.insert(name.clone(),path.clone());
    }
    let mut report = format!("Source: {}\nKiCad: {}\n\n",project.display(),install.version);
    report.push_str("Footprint table files checked:\n");
    for table in table_paths(project,&install.version) {
        report.push_str(&format!("  {} {}\n",
            if table.is_file() {"found"} else {"missing"}, table.display()));
    }
    report.push('\n');
    report.push_str("Registered footprint libraries (nickname -> path):\n");
    for (name,path) in &registered_libraries {
        report.push_str(&format!("  {name} -> {path}\n"));
    }
    report.push('\n');
    for warning in &warnings { report.push_str(&format!("Library table warning: {warning}\n")); }
    let unique: BTreeMap<String, BTreeSet<String>> = ids.iter()
        .filter(|(id,_)| !id.is_empty())
        .fold(BTreeMap::new(), |mut map, (id,refs)| {
            map.entry(id.clone()).or_default().extend(refs.iter().cloned());
            map
        });
    for (id, references) in unique {
        let (item, reason, searched) = lookup(&install,project,&id,&overrides,&tables);
        report.push_str(&format!("Footprint {id} [{}]\n",references.iter().cloned()
            .collect::<Vec<_>>().join(", ")));
        if let Some(footprint) = item {
            report.push_str(&format!("  Resolved, {} pads, {} models\n",footprint.pads.len(),footprint.models.len()));
            footprints.insert(id,footprint);
        } else {
            report.push_str(&format!("  NOT FOUND: {reason}\n"));
            for path in &searched { report.push_str(&format!("  tried: {path}\n")); }
            missing.push(MissingFootprint {id, references:references.into_iter().collect(),
                reason,searched});
        }
    }
    let diagnostics_path = append_diagnostics(app,event,&report)?;
    Ok(FootprintRepair {footprints,missing,diagnostics_path,registered_libraries})
}
#[tauri::command]
pub async fn repair_kicad_footprints(
    app: AppHandle, project_path: String, ids: Vec<(String,Vec<String>)>,
    footprint_id: Option<String>, location: Option<String>, kind: Option<String>,
) -> Result<FootprintRepair, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let project = PathBuf::from(&project_path);
        if let Some(location) = location {
            let id = footprint_id.ok_or("Select the footprint to repair")?;
            if !ids.iter().any(|(item,_)| item == &id) { return Err("Footprint is not in the project".into()); }
            let (library,_) = valid_id(&id).ok_or("Invalid KiCad footprint identifier")?;
            let path = PathBuf::from(location).canonicalize()
                .map_err(|e| format!("Chosen footprint location cannot be opened: {e}"))?;
            let mut overrides = stored_overrides(&app)?;
            match kind.as_deref() {
                Some("library") if path.is_dir() => {
                    let Some((_,name)) = valid_id(&id) else { unreachable!() };
                    let candidate = path.join(format!("{name}.kicad_mod"));
                    if !candidate.is_file() { return Err(format!(
                        "This folder does not contain {name}.kicad_mod. Choose the .pretty folder for {id}.")); }
                    fs::read_to_string(&candidate).map_err(|e|e.to_string())
                        .and_then(|source|footprint::parse_footprint(&id,&source))?;
                    overrides.libraries.insert(library.to_owned(),path.to_string_lossy().into_owned());
                }
                Some("file") if path.is_file() &&
                    path.extension().is_some_and(|e|e.eq_ignore_ascii_case("kicad_mod")) => {
                    fs::read_to_string(&path).map_err(|e|e.to_string())
                        .and_then(|source|footprint::parse_footprint(&id,&source))?;
                    overrides.files.insert(id,path.to_string_lossy().into_owned());
                }
                _ => return Err("Choose a .pretty library folder or a .kicad_mod footprint file".into()),
            }
            persist_overrides(&app,&overrides)?;
        }
        resolve(&app,&project,&ids,"Footprint repair")
    }).await.map_err(|e|e.to_string())?
}
#[tauri::command]
pub fn read_kicad_import_diagnostics(app: AppHandle) -> Result<DiagnosticReport, String> {
    let path = log_path(&base(&app)?);
    let contents = match fs::read(&path) {
        Ok(data) => String::from_utf8_lossy(&data[data.len().saturating_sub(512*1024)..]).into_owned(),
        Err(e) if e.kind()==std::io::ErrorKind::NotFound => String::new(),
        Err(e) => return Err(e.to_string()),
    };
    Ok(DiagnosticReport {path:path.to_string_lossy().into_owned(),contents})
}
#[tauri::command]
pub fn export_kicad_import_diagnostics(app: AppHandle, destination: String) -> Result<(), String> {
    let source = log_path(&base(&app)?);
    fs::copy(source,&destination).map_err(|e|format!("Could not save diagnostic report: {e}"))?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    fn install() -> LibraryInstallation {
        LibraryInstallation {cli:PathBuf::new(),version:"9.0".into(),
            symbol_roots:vec![],footprint_roots:vec![],model_roots:vec![]}
    }
    #[test]
    fn reads_project_library_table_and_resolves_relative_uri() {
        let dir = env::temp_dir().join(format!("protocad-fp-table-{}",std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(dir.join("custom.pretty")).unwrap();
        fs::write(dir.join("fp-lib-table"),r#"(fp_lib_table (lib (name "Custom") (type "KiCad") (uri "${KIPRJMOD}/custom.pretty") (options "") (descr "")))"#).unwrap();
        fs::write(dir.join("custom.pretty").join("Part.kicad_mod"),
            r#"(footprint "Part" (pad "1" thru_hole circle (at 0 0) (size 1.6 1.6) (drill 0.8)))"#).unwrap();
        let mut warnings=Vec::new();
        let tables=parsed_tables(&install(),&dir.join("demo.kicad_pro"),&mut warnings);
        let (result,_,paths)=lookup(&install(),&dir.join("demo.kicad_pro"),
            "Custom:Part",&LibraryOverrides::default(),&tables);
        assert!(warnings.is_empty(),"{warnings:?}");
        assert_eq!(result.unwrap().pads.len(),1);
        assert!(paths.iter().any(|p|p.contains("custom.pretty")));
        fs::remove_dir_all(dir).unwrap();
    }
    #[test]
    fn expands_configured_path_variables_from_kicad_common_json() {
        let dir = env::temp_dir().join(format!("protocad-config-vars-{}",std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(dir.join("custom.pretty")).unwrap();
        fs::write(dir.join("kicad_common.json"),r#"{
            "environment":{"vars":{"PROTOCAD_TEST_FOOTPRINT_LIBRARY":"custom.pretty"}}
        }"#).unwrap();
        fs::write(dir.join("fp-lib-table"),r#"(fp_lib_table
            (lib (name "TestConfig") (type "KiCad")
                (uri "${PROTOCAD_TEST_FOOTPRINT_LIBRARY}") (options "") (descr "")))"#).unwrap();
        fs::write(dir.join("custom.pretty").join("Part.kicad_mod"),
            r#"(footprint "Part" (pad "1" thru_hole circle
                (at 0 0) (size 1.6 1.6) (drill 0.8)))"#).unwrap();
        let project = dir.join("demo.kicad_pro");
        let mut warnings = Vec::new();
        let tables = parsed_tables(&install(),&project,&mut warnings);
        assert!(warnings.is_empty(),"{warnings:?}");
        assert_eq!(tables["TestConfig"],dir.join("custom.pretty"));
        let (found,_,_) = lookup(&install(),&project,"TestConfig:Part",
            &LibraryOverrides::default(),&tables);
        assert!(found.is_some());
        fs::remove_dir_all(dir).unwrap();
    }
    #[test]
    fn nested_tables_resolve_library_nicknames() {
        let dir = env::temp_dir().join(format!("protocad-nested-fp-{}",std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(dir.join("nested.pretty")).unwrap();
        fs::write(dir.join("fp-lib-table"),r#"(fp_lib_table
            (lib (name "Outer") (type "Table") (uri "${KIPRJMOD}/inside.table")
                 (options "") (descr "")))"#).unwrap();
        fs::write(dir.join("inside.table"),r#"(fp_lib_table
            (lib (name "Inner") (type "KiCad")
                 (uri "${KIPRJMOD}/nested.pretty") (options "") (descr "")))"#).unwrap();
        fs::write(dir.join("nested.pretty").join("Part.kicad_mod"),
            r#"(footprint "Part" (pad "1" thru_hole circle
                (at 0 0) (size 1.6 1.6) (drill 0.8)))"#).unwrap();
        let mut warnings = Vec::new();
        let project = dir.join("demo.kicad_pro");
        let tables = parsed_tables(&install(),&project,&mut warnings);
        assert!(warnings.is_empty(),"{warnings:?}");
        assert_eq!(tables["Inner"],dir.join("nested.pretty"));
        let (found,_,_) = lookup(&install(),&project,"Inner:Part",
            &LibraryOverrides::default(),&tables);
        assert!(found.is_some());
        fs::remove_dir_all(dir).unwrap();
    }
    #[test]
    fn respects_manual_library_alias_mapping() {
        let dir = env::temp_dir().join(format!("protocad-fp-mapping-{}",std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        fs::write(dir.join("Part.kicad_mod"),r#"(footprint "Part")"#).unwrap();
        let overrides=LibraryOverrides {
            libraries:BTreeMap::from([("DifferentName".into(),dir.to_string_lossy().into_owned())]),
            files:BTreeMap::new(),
        };
        let (found,_,_)=lookup(&install(),Path::new("project.kicad_pro"),
            "DifferentName:Part",&overrides,&BTreeMap::new());
        assert!(found.is_some());
        fs::remove_dir_all(dir).unwrap();
    }
}
