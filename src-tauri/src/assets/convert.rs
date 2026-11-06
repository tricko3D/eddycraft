//! Uses the C++ OpenCascade exporter already shipped with KiCad.
//! A transient, single-footprint KiCad PCB loads one original CAD model;
//! kicad-cli's native OCCT backend tessellates it to a binary glTF file.
//! This does not use a browser/WASM converter or reinterpret STEP in Rust.
use std::{
    fs,
    path::Path,
    process::{Command, Stdio},
    sync::atomic::{AtomicBool, Ordering},
    thread,
    time::Duration,
};

const BOARD_VERSION: &str = "20241229";

fn escape_kicad_path(path: &Path) -> Result<String, String> {
    let path = path.canonicalize().map_err(|e| format!("Cannot read model: {e}"))?;
    let raw = path.to_string_lossy().replace('\\', "/");
    if raw.chars().any(|ch| ch == '\0' || ch == '\r' || ch == '\n') {
        return Err("Invalid control character in model path".into());
    }
    Ok(raw.replace('"', "\\\""))
}

pub(super) fn model_board_text(model: &Path) -> Result<String, String> {
    let path = escape_kicad_path(model)?;
    // No pads, tracks, footprints other than the one model reference, or
    // additional geometry are present. The tiny outline makes the board
    // syntactically valid, while --no-board-body suppresses it on export.
    Ok(format!(r#"(kicad_pcb
  (version {BOARD_VERSION})
  (generator "pcbnew")
  (general (thickness 1.6))
  (paper "A4")
  (layers
    (0 "F.Cu" signal)
    (31 "B.Cu" signal)
    (36 "B.SilkS" user)
    (37 "F.SilkS" user)
    (44 "Edge.Cuts" user)
  )
  (setup)
  (net 0 "")
  (gr_rect (start -0.5 -0.5) (end 0.5 0.5)
    (stroke (width 0.05) (type default)) (fill none) (layer "Edge.Cuts"))
  (footprint "ProtoCad:Model"
    (layer "F.Cu")
    (at 0 0)
    (property "Reference" "REF**"
      (at 0 0) (layer "F.SilkS")
      (effects (font (size 1 1) (thickness 0.15)) (hide yes)))
    (property "Value" "Model"
      (at 0 0) (layer "F.Fab")
      (effects (font (size 1 1) (thickness 0.15)) (hide yes)))
    (model "{path}"
      (offset (xyz 0 0 0))
      (scale (xyz 1 1 1))
      (rotate (xyz 0 0 0)))
  )
)
"#))
}

/// Verify the binary glTF is well formed and contains actual 3D meshes.
/// KiCad can return a formally valid empty board when a model cannot load.
/// That must NOT be mistaken for a successful tessellation.
pub(super) fn validate_glb(path: &Path) -> Result<u64, String> {
    let bytes = fs::read(path).map_err(|e| format!("GLB not written: {e}"))?;
    if bytes.len() < 28 || &bytes[..4] != b"glTF" {
        return Err("Exporter did not produce a binary glTF".into());
    }
    let version = u32::from_le_bytes(bytes[4..8].try_into().unwrap());
    let length = u32::from_le_bytes(bytes[8..12].try_into().unwrap()) as usize;
    let json_length = u32::from_le_bytes(bytes[12..16].try_into().unwrap()) as usize;
    if version != 2 || length != bytes.len() || &bytes[16..20] != b"JSON"
        || json_length > bytes.len().saturating_sub(20) {
        return Err("Invalid GLB header or JSON chunk".into());
    }
    let root: serde_json::Value = serde_json::from_slice(&bytes[20..20 + json_length])
        .map_err(|e| format!("Invalid GLB JSON: {e}"))?;
    if root.get("asset").and_then(|a| a.get("version"))
        .and_then(serde_json::Value::as_str) != Some("2.0") {
        return Err("Unsupported glTF version".into());
    }
    if root.get("meshes").and_then(serde_json::Value::as_array)
        .is_none_or(|meshes| !meshes.iter().any(|mesh| mesh.get("primitives")
            .and_then(serde_json::Value::as_array)
            .is_some_and(|primitives| !primitives.is_empty()))) {
        return Err("KiCad exported no actual mesh primitives".into());
    }
    Ok(bytes.len() as u64)
}

/// Conversion is deliberately a child process. A malformed STEP cannot bring
/// down the Rust editor, and two workers can tessellate in bounded parallel.
pub(super) fn convert_model(
    cli: &Path, model: &Path, target: &Path, workspace: &Path,
) -> Result<u64, String> {
    static NEVER_CANCEL: AtomicBool = AtomicBool::new(false);
    convert_model_cancellable(cli, model, target, workspace, &NEVER_CANCEL)
}

pub(super) fn convert_model_cancellable(
    cli: &Path, model: &Path, target: &Path, workspace: &Path, cancel: &AtomicBool,
) -> Result<u64, String> {
    if cancel.load(Ordering::Acquire) { return Err("Model preparation cancelled".into()); }
    fs::create_dir_all(workspace).map_err(|e| e.to_string())?;
    let ext = model.extension().and_then(|v| v.to_str()).unwrap_or_default().to_ascii_lowercase();
    // Keep the .glb suffix: some KiCad CLI versions validate output names.
    // A separate temporary filename is atomically renamed after validation.
    let temporary = target.with_file_name(format!(
        "{}.partial.glb", target.file_stem().and_then(|s| s.to_str()).unwrap_or("model")));
    let outcome = (|| {
        if ext == "glb" {
            fs::copy(model, &temporary).map_err(|e| e.to_string())?;
        } else {
            let board = workspace.join("single-model.kicad_pcb");
            fs::write(&board, model_board_text(model)?).map_err(|e| e.to_string())?;
            // File-backed output avoids a pipe buffer deadlock with chatty
            // exporters while retaining full diagnostics for model-import.log.
            let output_path = workspace.join("kicad-export-output.log");
            let output_file = fs::File::create(&output_path)
                .map_err(|e| format!("Cannot create converter diagnostics: {e}"))?;
            let stderr_file = output_file.try_clone().map_err(|e| e.to_string())?;
            let mut child = Command::new(cli)
                .args(["pcb", "export", "glb", "--no-board-body", "--force"])
                .arg("-o").arg(&temporary)
                .arg(&board)
                .stdout(Stdio::from(output_file))
                .stderr(Stdio::from(stderr_file))
                .spawn()
                .map_err(|e| format!("Unable to run KiCad 3D export: {e}"))?;
            let status = loop {
                if cancel.load(Ordering::Acquire) {
                    // Stop the *currently running* conversion, not just the
                    // next queued model. Wait to release its file handles.
                    let _ = child.kill();
                    let _ = child.wait();
                    return Err("Model preparation cancelled".into());
                }
                match child.try_wait() {
                    Ok(Some(status)) => break status,
                    Ok(None) => thread::sleep(Duration::from_millis(100)),
                    Err(error) => {
                        let _ = child.kill();
                        let _ = child.wait();
                        return Err(format!("Cannot monitor KiCad exporter: {error}"));
                    }
                }
            };
            if !status.success() {
                let diagnostics = fs::read_to_string(&output_path).unwrap_or_default();
                return Err(format!("KiCad exporter failed for {}: {}",
                    model.display(), diagnostics.trim()));
            }
        }
        if cancel.load(Ordering::Acquire) { return Err("Model preparation cancelled".into()); }
        let bytes = validate_glb(&temporary)?;
        if cancel.load(Ordering::Acquire) { return Err("Model preparation cancelled".into()); }
        fs::rename(&temporary, target).map_err(|e| format!("Cannot commit GLB cache file: {e}"))?;
        Ok(bytes)
    })();
    if outcome.is_err() { let _ = fs::remove_file(temporary); }
    outcome
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn cancelled_conversion_does_not_write_a_cache_file() {
        let dir = std::env::temp_dir().join(format!("protocad-cancel-{}", std::process::id()));
        let target = dir.join("model.glb");
        let cancel = AtomicBool::new(true);
        let result = convert_model_cancellable(
            Path::new("missing-cli"), Path::new("missing.step"), &target, &dir, &cancel);
        assert!(result.unwrap_err().contains("cancelled"));
        assert!(!target.exists());
    }
    #[test]
    fn ignores_invalid_and_empty_glb_files() {
        let path = std::env::temp_dir().join(format!("protocad-empty-model-{}.glb", std::process::id()));
        fs::write(&path, b"glTF").unwrap();
        assert!(validate_glb(&path).is_err());
        fs::remove_file(&path).unwrap();
    }
    #[test]
    fn rejects_missing_model_without_invoking_kicad() {
        assert!(model_board_text(Path::new("does-not-exist.step")).is_err());
    }
    #[test]
    fn refuses_glb_with_an_empty_mesh_list() {
        let path = std::env::temp_dir().join(format!(
            "protocad-empty-primitives-{}.glb", std::process::id()));
        let mut json = br#"{"asset":{"version":"2.0"},"meshes":[{}]}"#.to_vec();
        while json.len() % 4 != 0 { json.push(b' '); }
        let total = (20 + json.len()) as u32;
        let mut bytes = Vec::from(&b"glTF"[..]);
        bytes.extend_from_slice(&2_u32.to_le_bytes());
        bytes.extend_from_slice(&total.to_le_bytes());
        bytes.extend_from_slice(&(json.len() as u32).to_le_bytes());
        bytes.extend_from_slice(b"JSON");
        bytes.extend_from_slice(&json);
        fs::write(&path, bytes).unwrap();
        assert!(validate_glb(&path).is_err());
        fs::remove_file(path).unwrap();
    }
    #[test]
    fn writes_single_footprint_scene_without_pads_or_wires() {
        let path = std::env::temp_dir().join(format!("protocad-model-{}.step", std::process::id()));
        fs::write(&path, "ISO-10303-21").unwrap();
        let board = model_board_text(&path).unwrap();
        assert!(board.contains("(model \""));
        assert!(board.contains("(footprint \"ProtoCad:Model\""));
        assert!(!board.contains("(pad "));
        fs::remove_file(path).unwrap();
    }
}
