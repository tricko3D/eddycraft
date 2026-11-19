//! Read-only KiCad CLI import, entirely owned by Rust.
//! Exported KiCad XML is parsed into stable component/net identities;
//! KiCad-generated SVG sheets are snapshots for the read-only 2D viewer.
use serde::{Deserialize, Serialize};
use super::mapping::{self, SymbolLocation};
use super::footprint::PhysicalFootprint;
use super::library_resolver::{self, MissingFootprint};
use tauri::AppHandle;
use std::{
    collections::BTreeMap,
    env, fs,
    path::{Path, PathBuf},
    time::{SystemTime, UNIX_EPOCH},
};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportedComponent {
    pub id: String,
    pub reference: String,
    pub value: String,
    pub footprint: String,
    pub library_id: String,
    pub sheet_path: String,
    pub pins: BTreeMap<String, String>,
    #[serde(default)]
    pub pin_labels: BTreeMap<String, String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportedSheet {
    pub id: String,
    pub name: String,
    pub svg: String,
    pub locations: Vec<SymbolLocation>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportedKiCad {
    pub source_path: String,
    pub schematic_path: String,
    pub cli_version: String,
    pub components: Vec<ImportedComponent>,
    pub sheets: Vec<ImportedSheet>,
    pub net_count: usize,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub footprints: BTreeMap<String, PhysicalFootprint>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub mapping_warnings: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub missing_footprints: Vec<MissingFootprint>,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub diagnostics_path: String,
}

fn resolve_schematic(input: &Path) -> Result<PathBuf, String> {
    let extension = input.extension().and_then(|s| s.to_str()).unwrap_or_default();
    let schematic = match extension.to_ascii_lowercase().as_str() {
        "kicad_sch" => input.to_owned(),
        "kicad_pro" => input.with_extension("kicad_sch"),
        _ => return Err("Choose a .kicad_pro or .kicad_sch file".into()),
    };
    if !schematic.is_file() {
        return Err(format!("Root schematic not found: {}", schematic.display()));
    }
    Ok(schematic)
}

pub(crate) fn kicad_cli() -> Result<(PathBuf, String), String> {
    let mut candidates = vec![];
    if let Some(path) = env::var_os("KICAD_CLI") {
        candidates.push(PathBuf::from(path));
    }
    #[cfg(target_os = "macos")]
    {
        // Finder launches don't receive the shell PATH. KiCad's supported
        // macOS CLI resides inside its application bundle.
        candidates.push(PathBuf::from(
            "/Applications/KiCad/KiCad.app/Contents/MacOS/kicad-cli"));
        if let Some(home) = env::var_os("HOME") {
            candidates.push(PathBuf::from(home)
                .join("Applications/KiCad/KiCad.app/Contents/MacOS/kicad-cli"));
        }
    }
    candidates.push(PathBuf::from("kicad-cli"));
    candidates.push(PathBuf::from("kicad-cli.exe"));

    #[cfg(target_os = "windows")]
    for key in ["ProgramFiles", "ProgramFiles(x86)", "LOCALAPPDATA"] {
        if let Some(root) = env::var_os(key) {
            let root = PathBuf::from(root);
            let bases = if key == "LOCALAPPDATA" {
                vec![root.join("Programs").join("KiCad")]
            } else {
                vec![root.join("KiCad")]
            };
            for base in bases {
                if let Ok(entries) = fs::read_dir(base) {
                    for entry in entries.flatten() {
                        candidates.push(entry.path().join("bin").join("kicad-cli.exe"));
                    }
                }
            }
        }
    }
    for candidate in candidates {
        if let Ok(output) = crate::child_process::command(&candidate).arg("version").output() {
            if output.status.success() {
                let version = String::from_utf8_lossy(&output.stdout).trim().to_owned();
                return Ok((candidate, version));
            }
        }
    }
    Err("KiCad CLI could not be found. Install KiCad or set KICAD_CLI to its executable path.".into())
}

fn cli_export(cli: &Path, arguments: &[&str], output: &Path, input: &Path) -> Result<(), String> {
    let result = crate::child_process::command(cli)
        .args(["sch", "export"])
        .args(arguments)
        .arg("-o")
        .arg(output)
        .arg(input)
        .output()
        .map_err(|error| format!("Failed to run KiCad CLI: {error}"))?;
    if result.status.success() {
        Ok(())
    } else {
        let stderr = String::from_utf8_lossy(&result.stderr);
        Err(format!("KiCad schematic export failed: {}", stderr.trim()))
    }
}

fn element_text(parent: roxmltree::Node<'_, '_>, name: &str) -> String {
    parent.children().find(|node| node.is_element() && node.has_tag_name(name))
        .and_then(|node| node.text()).unwrap_or_default().to_string()
}

pub fn parse_kicad_xml(source: &str, origin: &str, cli_version: &str) -> Result<ImportedKiCad, String> {
    let xml = roxmltree::Document::parse(source)
        .map_err(|error| format!("Invalid KiCad XML netlist: {error}"))?;
    let root = xml.root_element();
    if !root.has_tag_name("export") {
        return Err("KiCad CLI returned an unexpected netlist root".into());
    }
    let comps = root.children().find(|node| node.has_tag_name("components"))
        .ok_or("KiCad netlist has no components section")?;
    let library_pins: BTreeMap<_, BTreeMap<String, String>> = root.children()
        .filter(|node| node.has_tag_name("libparts"))
        .flat_map(|node| node.children().filter(|part| part.has_tag_name("libpart")))
        .map(|part| {
            let id = format!("{}:{}", part.attribute("lib").unwrap_or_default(),
                part.attribute("part").unwrap_or_default());
            let pins = part.children().filter(|node| node.has_tag_name("pins"))
                .flat_map(|node| node.children().filter(|pin| pin.has_tag_name("pin")))
                .filter_map(|pin| Some((pin.attribute("num")?.to_owned(), pin.attribute("name")?.to_owned())))
                .collect();
            (id, pins)
        }).collect();
    let mut components: Vec<ImportedComponent> = comps
        .children()
        .filter(|node| node.has_tag_name("comp"))
        .map(|node| {
            let reference = node.attribute("ref").unwrap_or_default().to_string();
            let value = element_text(node, "value");
            let footprint = element_text(node, "footprint");
            let source = node.children().find(|child| child.has_tag_name("libsource"));
            let library_id = source.map(|src| {
                format!("{}:{}", src.attribute("lib").unwrap_or_default(),
                    src.attribute("part").unwrap_or_default())
            }).unwrap_or_default();
            let sheet_path = node.children().find(|child| child.has_tag_name("sheetpath"))
                .and_then(|child| child.attribute("tstamps")).unwrap_or("/").to_string();
            let timestamp = {
                let stamp = element_text(node, "tstamps");
                if stamp.is_empty() { element_text(node, "tstamp") } else { stamp }
            };
            // A netlist component may occur in a repeated hierarchical sheet.
            // Include its instance path, not just its displayed reference.
            let id = if timestamp.is_empty() {
                format!("{sheet_path}:{reference}")
            } else {
                format!("{sheet_path}:{timestamp}")
            };
            let pin_labels = library_pins.get(&library_id).cloned().unwrap_or_default();
            ImportedComponent {
                id, reference, value, footprint, library_id, sheet_path,
                pins: BTreeMap::new(), pin_labels,
            }
        })
        .collect();

    let mut net_count = 0;
    if let Some(nets) = root.children().find(|node| node.has_tag_name("nets")) {
        let by_ref: BTreeMap<_, _> = components.iter().enumerate()
            .map(|(index, component)| (component.reference.clone(), index))
            .collect();
        for net in nets.children().filter(|node| node.has_tag_name("net")) {
            net_count += 1;
            let name = net.attribute("name").unwrap_or_default().to_string();
            for pin in net.children().filter(|node| node.has_tag_name("node")) {
                let reference = pin.attribute("ref").unwrap_or_default();
                let number = pin.attribute("pin").unwrap_or_default();
                if let Some(index) = by_ref.get(reference) {
                    if !number.is_empty() {
                        let component = &mut components[*index];
                        component.pins.insert(number.to_string(), name.clone());
                        if let Some(label) = pin.attribute("pinfunction").filter(|label| !label.trim().is_empty() && *label != "~") {
                            component.pin_labels.insert(number.to_string(), label.to_string());
                        }
                    }
                }
            }
        }
    }
    components.sort_by(|a, b| a.reference.cmp(&b.reference));
    Ok(ImportedKiCad {
        source_path: origin.into(), schematic_path: origin.into(),
        cli_version: cli_version.into(), components, sheets: vec![], net_count,
        mapping_warnings: vec![], footprints: BTreeMap::new(),
        missing_footprints: vec![], diagnostics_path: String::new(),
    })
}

struct TemporaryExport(PathBuf);
impl Drop for TemporaryExport {
    fn drop(&mut self) { let _ = fs::remove_dir_all(&self.0); }
}

/// Imports without modifying the KiCad project. All exported files are temporary.
#[tauri::command]
pub async fn import_kicad_project(app: AppHandle, path: String) -> Result<ImportedKiCad, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let result = import_kicad_project_blocking(path.clone(), Some(&app));
        if let Err(error) = &result {
            let _ = library_resolver::append_diagnostics(&app,
                "KiCad import failure", &format!("Project: {path}\nError: {error}"));
        }
        result
    })
        .await
        .map_err(|error| format!("KiCad worker failed: {error}"))?
}

fn import_kicad_project_blocking(path: String, app: Option<&AppHandle>) -> Result<ImportedKiCad, String> {
    let input = PathBuf::from(&path);
    let schematic = resolve_schematic(&input)?;
    let (cli, version) = kicad_cli()?;
    let nonce = SystemTime::now().duration_since(UNIX_EPOCH)
        .map_err(|error| error.to_string())?.as_nanos();
    let folder = env::temp_dir().join(format!("protobo-kicad-{}-{nonce}", std::process::id()));
    fs::create_dir_all(&folder).map_err(|error| error.to_string())?;
    let _temporary_export = TemporaryExport(folder.clone());

    let netlist = folder.join("netlist.xml");
    cli_export(&cli, &["netlist", "--format", "kicadxml"], &netlist, &schematic)?;
    let xml = fs::read_to_string(&netlist).map_err(|error| error.to_string())?;
    let mut imported = parse_kicad_xml(&xml, &path, &version)?;
    imported.schematic_path = schematic.to_string_lossy().to_string();
    // Import schematic even when a custom footprint library is unavailable.
    // Resolve complete alias registry from KiCad's global/project fp-lib-table
    // and any saved EddyCraft repairs, with full diagnostics.
    if let Some(app) = app {
        let ids: Vec<_> = imported.components.iter()
            .map(|c| (c.footprint.clone(), vec![c.reference.clone()])).collect();
        match library_resolver::resolve(app, &input, &ids, "KiCad project import") {
            Ok(result) => {
                imported.footprints = result.footprints;
                imported.missing_footprints = result.missing;
                imported.diagnostics_path = result.diagnostics_path;
            }
            Err(error) => imported.mapping_warnings.push(format!(
                "Footprint resolution diagnostics unavailable: {error}")),
        }
    }

    let svg_folder = folder.join("sheets");
    fs::create_dir_all(&svg_folder).map_err(|error| error.to_string())?;
    // Keep KiCad's sheet frame/title block visible as vector artwork, but
    // omit the opaque SVG page fill so EddyCraft's canvas remains continuous.
    cli_export(&cli, &["svg", "--no-background-color"], &svg_folder, &schematic)?;
    let mut sheets = Vec::new();
    let source_files = mapping::source_files(&schematic);
    for entry in fs::read_dir(&svg_folder).map_err(|error| error.to_string())? {
        let entry = entry.map_err(|error| error.to_string())?;
        let file_path = entry.path();
        if !file_path.extension().is_some_and(|ext| ext.eq_ignore_ascii_case("svg")) {
            continue;
        }
        let metadata = entry.metadata().map_err(|error| error.to_string())?;
        if metadata.len() > 15 * 1024 * 1024 {
            return Err(format!("KiCad SVG sheet is too large: {}", file_path.display()));
        }
        let svg = fs::read_to_string(&file_path).map_err(|error| error.to_string())?;
        let name = file_path.file_stem().and_then(|stem| stem.to_str())
            .unwrap_or("Sheet").to_string();
        let locations = if let Some(source) = mapping::match_svg_source(&name, &source_files) {
            match mapping::map_symbols(source, &svg, &imported.components) {
                Ok(locations) => locations,
                Err(error) => {
                    imported.mapping_warnings.push(format!("{}: {}", name, error));
                    Vec::new()
                }
            }
        } else {
            imported.mapping_warnings.push(format!(
                "{}: no unambiguous KiCad schematic source found for this sheet", name));
            Vec::new()
        };
        sheets.push(ImportedSheet { id: name.clone(), name, svg, locations });
    }
    sheets.sort_by(|a, b| a.name.cmp(&b.name));
    if sheets.is_empty() {
        return Err("KiCad exported no schematic SVG pages".into());
    }
    imported.sheets = sheets;
    if let Some(app) = app {
        if !imported.mapping_warnings.is_empty() {
            let _ = library_resolver::append_diagnostics(app,
                "KiCad schematic mapping warnings",
                &format!("Project: {}\n{}",input.display(),
                    imported.mapping_warnings.join("\n")));
        }
    }
    Ok(imported)
}

#[cfg(test)]
mod tests {
    use super::*;
    const NETLIST: &str = r#"<export version="D">
      <components>
        <comp ref="U2"><value>TMC2209</value><footprint>Module:Driver</footprint>
          <libsource lib="Driver" part="TMC2209"/><sheetpath names="/" tstamps="/root"/>
          <tstamp>uuid-driver</tstamp></comp>
        <comp ref="J1"><value>Motor</value><footprint>Connector:JST_XH</footprint>
          <libsource lib="Connector" part="JST"/><sheetpath names="/" tstamps="/root"/>
          <tstamp>uuid-jst</tstamp></comp>
      </components>
      <nets><net code="1" name="GND"><node ref="U2" pin="1"/>
        <node ref="J1" pin="2"/></net></nets>
    </export>"#;

    #[test]
    fn parses_components_and_pin_net_membership() {
        let parsed = parse_kicad_xml(NETLIST, "test.kicad_sch", "10.0").unwrap();
        assert_eq!(parsed.components.len(), 2);
        assert_eq!(parsed.net_count, 1);
        assert_eq!(parsed.components[0].reference, "J1");
        assert_eq!(parsed.components[0].pins["2"], "GND");
        assert_eq!(parsed.components[1].pins["1"], "GND");
        assert_eq!(parsed.components[1].id, "/root:uuid-driver");
        assert_eq!(parsed.components[1].footprint, "Module:Driver");
    }

    #[test]
    fn validates_file_types_and_reports_missing_schematic() {
        assert!(resolve_schematic(Path::new("foo.kicad_pro")).is_err());
        assert!(resolve_schematic(Path::new("foo.txt")).is_err());
    }

    #[test]
    fn rejects_malformed_netlist() {
        assert!(parse_kicad_xml("<not-kicad/>", "x", "10").is_err());
    }
}
