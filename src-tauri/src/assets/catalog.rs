//! Filesystem inventory and KiCad library discovery. This module does not
//! write KiCad files or assume a fixed Windows drive/installation version.
use std::{
    collections::{BTreeMap, BTreeSet},
    env, fs,
    path::{Path, PathBuf},
    time::UNIX_EPOCH,
};
use sha2::{Digest, Sha256};

#[derive(Debug, Clone)]
pub struct LibraryInstallation {
    pub cli: PathBuf,
    pub version: String,
    pub symbol_roots: Vec<PathBuf>,
    pub footprint_roots: Vec<PathBuf>,
    pub model_roots: Vec<PathBuf>,
}

#[derive(Debug, Clone, Default)]
pub struct Inventory {
    pub symbol_libraries: Vec<PathBuf>,
    pub footprint_files: Vec<PathBuf>,
    /// One model conversion per equivalent STEP/WRL pair; aliases point to
    /// the same GLB, avoiding two conversions for the same KiCad part.
    pub models: Vec<ModelFamily>,
    pub model_sources: usize,
    pub model_bytes: u64,
    pub signature: String,
    pub warnings: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ModelFamily {
    pub source: PathBuf,
    pub aliases: Vec<PathBuf>,
    pub bytes: u64,
}

fn unique_existing(paths: Vec<PathBuf>) -> Vec<PathBuf> {
    let mut seen = BTreeSet::new();
    paths.into_iter()
        .filter(|path| path.is_dir())
        .filter(|path| seen.insert(path.canonicalize().unwrap_or_else(|_| path.clone())))
        .collect()
}

fn search_installation_directory(base: &Path, kind: &str) -> Vec<PathBuf> {
    vec![
        base.join("share").join("kicad").join(kind),
        base.join("share").join(kind),
    ]
}

fn env_path(version: &str, name: &str) -> Option<PathBuf> {
    let major = version.chars().skip_while(|ch| !ch.is_ascii_digit())
        .take_while(|ch| ch.is_ascii_digit()).collect::<String>();
    if major.is_empty() { return None; }
    env::var_os(format!("KICAD{major}_{name}")).map(PathBuf::from)
}

pub fn detect_installation(override_cli: Option<&str>) -> Result<LibraryInstallation, String> {
    let (cli, version) = if let Some(path) = override_cli {
        let cli = PathBuf::from(path);
        let output = crate::child_process::command(&cli).arg("version").output()
            .map_err(|error| format!("Cannot open KiCad CLI: {error}"))?;
        if !output.status.success() {
            return Err(format!("The selected executable is not a working KiCad CLI: {}", cli.display()));
        }
        (cli, String::from_utf8_lossy(&output.stdout).trim().to_string())
    } else {
        crate::kicad::importer::kicad_cli()?
    };
    let supports_glb = crate::child_process::command(&cli).args(["pcb", "export", "glb", "--help"])
        .output().is_ok_and(|status| status.status.success());
    if !supports_glb {
        return Err(format!("KiCad {} does not offer the native PCB GLB export needed for STEP conversion. KiCad 9 or later with 3D export support is required.", version));
    }
    let root = cli.canonicalize().unwrap_or(cli.clone());
    let prefix = root.parent().and_then(Path::parent)
        .ok_or("Cannot determine KiCad installation directory")?;

    let mut symbol_roots = search_installation_directory(prefix, "symbols");
    let mut footprint_roots = search_installation_directory(prefix, "footprints");
    let mut model_roots = search_installation_directory(prefix, "3dmodels");
    #[cfg(target_os = "macos")]
    {
        // For /Applications/KiCad/KiCad.app/Contents/MacOS/kicad-cli,
        // prefix resolves to Contents; KiCad data ships in SharedSupport.
        symbol_roots.insert(0,prefix.join("SharedSupport/symbols"));
        footprint_roots.insert(0,prefix.join("SharedSupport/footprints"));
        model_roots.insert(0,prefix.join("SharedSupport/3dmodels"));
    }
    for (kind, list) in [
        ("SYMBOL_DIR", &mut symbol_roots),
        ("FOOTPRINT_DIR", &mut footprint_roots),
        ("3DMODEL_DIR", &mut model_roots),
    ] {
        if let Some(root) = env_path(&version, kind) { list.insert(0, root); }
    }
    // KiCad's package manager often installs additional user-managed assets
    // into a configured third-party directory.
    if let Some(third_party) = env_path(&version, "3RD_PARTY") {
        symbol_roots.push(third_party.join("symbols"));
        footprint_roots.push(third_party.join("footprints"));
        model_roots.push(third_party.join("3dmodels"));
    }
    let symbol_roots = unique_existing(symbol_roots);
    let footprint_roots = unique_existing(footprint_roots);
    let model_roots = unique_existing(model_roots);

    if symbol_roots.is_empty() && footprint_roots.is_empty() && model_roots.is_empty() {
        return Err(format!("KiCad {} was detected, but no installed symbol, footprint or 3D model libraries were found near {}. Confirm KiCad libraries are installed.", version, prefix.display()));
    }
    Ok(LibraryInstallation { cli, version, symbol_roots, footprint_roots, model_roots })
}

fn visit(
    root: &Path, accepted: &[&str], out: &mut Vec<PathBuf>, warnings: &mut Vec<String>,
) {
    let mut stack = vec![(root.to_owned(), 0_u32)];
    while let Some((folder, depth)) = stack.pop() {
        if depth > 40 {
            warnings.push(format!("Directory nesting limit reached at {}", folder.display()));
            continue;
        }
        let read = match fs::read_dir(&folder) {
            Ok(read) => read,
            Err(error) => {
                warnings.push(format!("Cannot inspect {}: {error}", folder.display()));
                continue;
            }
        };
        for item in read {
            let Ok(item) = item else { continue };
            let path = item.path();
            let Ok(ty) = item.file_type() else { continue };
            if ty.is_symlink() { continue; }
            if ty.is_dir() {
                stack.push((path, depth + 1));
            } else if ty.is_file() {
                if path.extension().and_then(|s| s.to_str()).is_some_and(|ext|
                    accepted.iter().any(|ok| ext.eq_ignore_ascii_case(ok))) {
                    out.push(path);
                }
            }
        }
    }
}

fn push_roots(
    roots: &[PathBuf], extensions: &[&str], warnings: &mut Vec<String>,
) -> Vec<PathBuf> {
    let mut all = Vec::new();
    for root in roots { visit(root, extensions, &mut all, warnings); }
    all.sort();
    all.dedup();
    all
}

fn preference(path: &Path) -> u8 {
    match path.extension().and_then(|s| s.to_str()).unwrap_or_default()
        .to_ascii_lowercase().as_str() {
        "step" => 5, "stp" => 4, "glb" => 3, "wrl" => 2, _ => 1,
    }
}
/// All installed 3D model files are indexed. Identical STEP+WRL siblings
/// are represented by one chosen geometry source and a list of aliases.
pub fn group_models(files: Vec<PathBuf>, warnings: &mut Vec<String>) -> (Vec<ModelFamily>, u64) {
    let mut families: BTreeMap<String, Vec<PathBuf>> = BTreeMap::new();
    let mut bytes = 0_u64;
    for path in files {
        let Ok(metadata) = fs::metadata(&path) else {
            warnings.push(format!("Cannot stat 3D model {}", path.display()));
            continue;
        };
        bytes = bytes.saturating_add(metadata.len());
        let base = path.with_extension("").to_string_lossy().to_ascii_lowercase();
        families.entry(base).or_default().push(path);
    }
    let mut result = Vec::new();
    for (_, mut paths) in families {
        paths.sort_by_key(|p| std::cmp::Reverse(preference(p)));
        let source = paths.remove(0);
        let size = fs::metadata(&source).map(|v| v.len()).unwrap_or(0);
        result.push(ModelFamily { source, aliases: paths, bytes: size });
    }
    result.sort_by(|a, b| a.source.cmp(&b.source));
    (result, bytes)
}

pub fn inspect(
    symbol_roots: &[PathBuf], footprint_roots: &[PathBuf],
    model_roots: &[PathBuf], version: &str,
) -> Inventory {
    let mut warnings = Vec::new();
    let symbols = push_roots(symbol_roots, &["kicad_sym"], &mut warnings);
    let footprints = push_roots(footprint_roots, &["kicad_mod"], &mut warnings);
    let files = push_roots(model_roots, &["step", "stp", "wrl", "glb"], &mut warnings);
    let model_sources = files.len();
    let (models, model_bytes) = group_models(files, &mut warnings);

    // Signature includes file path, mtime and size, so second launch detects
    // new/updated models without rereading gigabytes of STEP geometry.
    let mut digest = Sha256::new();
    digest.update(b"protobo-kicad-inventory-v1");
    digest.update(version.as_bytes());
    for path in symbols.iter().chain(footprints.iter()).chain(
        models.iter().flat_map(|m| std::iter::once(&m.source).chain(m.aliases.iter()))) {
        digest.update(path.to_string_lossy().as_bytes());
        if let Ok(meta) = fs::metadata(path) {
            digest.update(meta.len().to_le_bytes());
            let millis = meta.modified().ok().and_then(|date|
                date.duration_since(UNIX_EPOCH).ok()).map(|d| d.as_millis())
                .unwrap_or_default();
            digest.update(millis.to_le_bytes());
        }
    }
    let signature = format!("{:x}", digest.finalize());
    Inventory {
        symbol_libraries: symbols, footprint_files: footprints,
        models, model_sources, model_bytes, signature, warnings,
    }
}

/// Direct extra model files belonging to a KiCad project. Their conversion
/// reuses the same cache but is a separate job from the first-launch inventory.
pub fn inspect_project_models(project: &Path) -> Inventory {
    let dir = if project.is_dir() { project } else {
        project.parent().unwrap_or(Path::new("."))
    };
    inspect(&[], &[], &[dir.to_owned()], "project-custom-models")
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn pairs_step_and_wrl_without_losing_aliases() {
        let dir = env::temp_dir().join(format!("protobo-catalog-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        for name in ["U1.wrl", "U1.step", "U2.wrl", "U3.glb"] {
            fs::write(dir.join(name), "model").unwrap();
        }
        let scan = inspect(&[], &[], &[dir.clone()], "9");
        assert_eq!(scan.model_sources, 4);
        assert_eq!(scan.models.len(), 3);
        assert_eq!(scan.models[0].source.extension().unwrap(), "step");
        assert_eq!(scan.models[0].aliases.len(), 1);
        assert_eq!(scan.model_bytes, 20);
        assert_ne!(scan.signature, "");
        fs::remove_dir_all(dir).unwrap();
    }
    #[test]
    fn empty_root_is_scannable_and_has_stable_signature() {
        let scan = inspect(&[], &[], &[], "10.0");
        assert_eq!(scan.models.len(), 0);
        assert_eq!(scan.signature, inspect(&[], &[], &[], "10.0").signature);
    }
}
