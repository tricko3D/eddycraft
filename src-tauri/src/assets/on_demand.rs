//! Prepare only the 3D models referenced by one placed KiCad footprint.
//! This avoids the multi-hour whole-library operation during normal use.
use std::{env, fs, path::{Path, PathBuf}, time::Instant};
use serde::Serialize;
use tauri::AppHandle;

use super::{cache_base, catalog, convert, hashed_source, log_model_issue, JOB_MUTEX, };

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ComponentModels {
    pub status: String,
    pub paths: Vec<String>,
}

/// Extract model entries from a footprint's KiCad S-expression without
/// evaluating or modifying the file. The full parser remains KiCad's.
fn model_paths(source: &str) -> Vec<String> {
    let mut result = Vec::new();
    for chunk in source.split("(model").skip(1) {
        let trimmed = chunk.trim_start();
        if let Some(quoted) = trimmed.strip_prefix('"') {
            if let Some(end) = quoted.find('"') {
                result.push(quoted[..end].to_string());
            }
        }
    }
    result
}

fn simple_name(name: &str) -> bool {
    !name.is_empty() && !name.chars().any(|ch| matches!(ch, '/' | '\\' | ':'))
        && name != "." && name != ".."
}

fn find_footprint(install: &catalog::LibraryInstallation, project: &Path, footprint: &str)
    -> Option<PathBuf> {
    let (lib, name) = footprint.split_once(':')?;
    if !simple_name(lib) || !simple_name(name) { return None; }
    let project_root = if project.is_dir() { project } else { project.parent()? };
    let file = format!("{name}.kicad_mod");
    let dir = format!("{lib}.pretty");
    let candidates = [project_root.join(&dir)]
        .into_iter()
        .chain(install.footprint_roots.iter().map(|root| root.join(&dir)));
    candidates.map(|directory| directory.join(&file)).find(|path| path.is_file())
}

/// Respect KiCad's configured model paths and project-local models. Unknown
/// environment aliases fail visibly; do not guess a different physical part.
fn resolve_model_path(
    raw: &str, project: &Path, install: &catalog::LibraryInstallation,
) -> Result<PathBuf, String> {
    let normalized = raw.replace('\\', "/");
    let project_root = if project.is_dir() { project } else {
        project.parent().ok_or("KiCad project has no directory")?
    };
    let candidate = if let Some(rest) = normalized.strip_prefix("${") {
        let (variable, suffix) = rest.split_once('}')
            .ok_or_else(|| format!("Invalid model path: {raw}"))?;
        let suffix = suffix.trim_start_matches('/');
        let root = if variable == "KIPRJMOD" {
            project_root.to_path_buf()
        } else if let Some(configured) = env::var_os(variable) {
            PathBuf::from(configured)
        } else if variable.starts_with("KICAD") && variable.ends_with("_3DMODEL_DIR") {
            install.model_roots.first().cloned()
                .ok_or_else(|| format!("Model library directory not found for {raw}"))?
        } else {
            return Err(format!("Unknown KiCad model path variable {variable}: {raw}"));
        };
        root.join(suffix)
    } else {
        let path = PathBuf::from(&normalized);
        if path.is_absolute() { path } else { project_root.join(path) }
    };
    let source = if candidate.extension().and_then(|e| e.to_str())
        .is_some_and(|e| e.eq_ignore_ascii_case("wrl")) {
        let preferred = candidate.with_extension("step");
        if preferred.exists() { preferred } else { candidate }
    } else { candidate };
    if !source.is_file() {
        return Err(format!("Referenced 3D model does not exist: {}", source.display()));
    }
    source.canonicalize().map_err(|error| error.to_string())
}

fn prepare_one(
    install: &catalog::LibraryInstallation, source: &Path, base: &Path,
) -> Result<String, String> {
    let key = hashed_source(source, &install.version)?;
    let path = base.join("models").join(format!("{key}.glb"));
    fs::create_dir_all(base.join("models")).map_err(|error| error.to_string())?;
    if path.exists() {
        if convert::validate_glb(&path).is_ok() {
            return Ok(path.to_string_lossy().into_owned());
        }
        fs::remove_file(&path).map_err(|error| error.to_string())?;
    }
    let workspace = base.join("workers").join(format!("on-demand-{key}"));
    let converted = convert::convert_model(&install.cli, source, &path, &workspace);
    let _ = fs::remove_dir_all(workspace);
    converted.map(|_| path.to_string_lossy().into_owned())
}

fn prepare(
    app: &AppHandle, footprint: &str, project_path: &str,
) -> Result<ComponentModels, String> {
    let base = cache_base(app)?;
    if footprint.trim().is_empty() {
        return Ok(ComponentModels { status: "no-model".into(), paths: vec![] });
    }
    // Whole-library work already includes this model. Do not block the UI
    // waiting for a lengthy batch to finish.
    let Ok(_guard) = JOB_MUTEX.get_or_init(|| std::sync::Mutex::new(())).try_lock() else {
        return Ok(ComponentModels { status: "busy".into(), paths: vec![] });
    };
    let install = catalog::detect_installation(
        super::resolve_cli_override(&base, None).as_deref())?;
    let project = PathBuf::from(project_path);
    let Some(footprint_file) = find_footprint(&install, &project, footprint) else {
        return Ok(ComponentModels { status: "no-footprint".into(), paths: vec![] });
    };
    let source = fs::read_to_string(&footprint_file).map_err(|e| e.to_string())?;
    let references = model_paths(&source);
    if references.is_empty() {
        return Ok(ComponentModels { status: "no-model".into(), paths: vec![] });
    }

    let mut converted = Vec::new();
    let mut issues = Vec::new();
    for reference in references {
        match resolve_model_path(&reference, &project, &install)
            .and_then(|source| prepare_one(&install, &source, &base)) {
            Ok(path) => converted.push(path),
            Err(detail) => {
                log_model_issue(&base, &format!("On-demand: {footprint} / {reference}"), &detail);
                issues.push(detail);
            }
        }
    }
    if !issues.is_empty() {
        return Err(format!("Could not prepare all models for {footprint}. See the error log."));
    }
    Ok(ComponentModels { status: "ready".into(), paths: converted })
}

#[tauri::command]
pub async fn prepare_component_model(
    app: AppHandle, footprint: String, project_path: String,
) -> Result<ComponentModels, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let start = Instant::now();
        let result = prepare(&app, &footprint, &project_path);
        if let Err(detail) = &result {
            if let Ok(base) = cache_base(&app) {
                log_model_issue(&base, &format!("On-demand: {footprint}"), detail);
            }
        }
        let _elapsed = start.elapsed();
        result
    }).await.map_err(|error| error.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn extracts_only_model_references() {
        let footprint = r#"(footprint "Example" (model "${KICAD9_3DMODEL_DIR}/A.step"
            (offset (xyz 0 0 0))) (model "${KIPRJMOD}/models/B.wrl"))"#;
        assert_eq!(model_paths(footprint), vec![
            "${KICAD9_3DMODEL_DIR}/A.step", "${KIPRJMOD}/models/B.wrl"
        ]);
    }
    #[test]
    fn rejects_unsafe_footprint_names() {
        for name in ["../a", "C:\\a", "", ".", "..", "a/b"] {
            assert!(!simple_name(name));
        }
        assert!(simple_name("R_0805_2012Metric"));
    }
    #[test]
    fn prefers_step_sibling_over_wrl() {
        let root = env::temp_dir().join(format!("protocad-demand-{}", std::process::id()));
        fs::create_dir_all(&root).unwrap();
        let wrl = root.join("test.wrl");
        let step = root.join("test.step");
        fs::write(&wrl, "vrml").unwrap();
        fs::write(&step, "step").unwrap();
        let install = catalog::LibraryInstallation {
            cli: PathBuf::new(), version: "9".into(), symbol_roots: vec![],
            footprint_roots: vec![], model_roots: vec![],
        };
        let result = resolve_model_path("test.wrl", &root.join("project.kicad_pro"), &install).unwrap();
        assert_eq!(result, step.canonicalize().unwrap());
        fs::remove_dir_all(root).unwrap();
    }
}
