//! Watch local KiCad project inputs at the Rust boundary. A polling worker
//! avoids OS-specific file event bursts and verifies file content, not merely
//! timestamps. Two stable observations are required after a write. This
//! intentionally never writes to any KiCad source.
use sha2::{Digest, Sha256};
use serde::Serialize;
use std::{
    fs,
    path::{Path, PathBuf},
    sync::{atomic::{AtomicU64, Ordering}, Arc},
    thread,
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use tauri::{AppHandle, Emitter, State};

#[derive(Default)]
pub struct SourceWatchState {
    generation: Arc<AtomicU64>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct SourceChanged {
    source_path: String,
}

fn relevant(path: &Path) -> bool {
    let Some(filename) = path.file_name().and_then(|s| s.to_str()) else { return false };
    if matches!(filename, "fp-lib-table" | "sym-lib-table") { return true; }
    let extension = path.extension().and_then(|s| s.to_str())
        .unwrap_or("").to_ascii_lowercase();
    matches!(extension.as_str(),
        "kicad_pro" | "kicad_sch" | "kicad_mod" | "kicad_sym"
        | "kicad_wks" | "step" | "stp" | "wrl" | "glb" | "obj")
}

fn collect_inputs(root: &Path, depth: usize, files: &mut Vec<PathBuf>) -> Result<(), String> {
    if depth > 6 || files.len() > 5000 { return Ok(()); }
    for entry in fs::read_dir(root).map_err(|err| err.to_string())? {
        let Ok(entry) = entry else { continue };
        let Ok(kind) = entry.file_type() else { continue };
        if kind.is_symlink() { continue; }
        let path = entry.path();
        if kind.is_dir() {
            let name = entry.file_name();
            if name.to_str().is_some_and(|s| matches!(s,
                ".git" | "node_modules" | "target" | "build" | "dist"
                | ".cache" | "__pycache__")) { continue; }
            collect_inputs(&path, depth + 1, files)?;
        } else if kind.is_file() && relevant(&path) {
            files.push(path);
        }
    }
    Ok(())
}

fn fingerprint(input: &Path) -> Result<[u8; 32], String> {
    if !input.is_file() { return Err("KiCad source file is unavailable".into()); }
    let root = input.parent().ok_or("KiCad source has no parent directory")?;
    let mut files = Vec::new();
    collect_inputs(root, 0, &mut files)?;
    if !files.iter().any(|path| path == input) { files.push(input.to_owned()); }
    files.sort();
    let mut hash = Sha256::new();
    for path in files {
        let Ok(meta) = fs::metadata(&path) else { return Err("KiCad source is being rewritten".into()) };
        hash.update(path.to_string_lossy().as_bytes());
        hash.update(meta.len().to_le_bytes());
        // Hash modest input files by content. Larger 3D models are detected
        // through metadata, avoiding repeated multi-gigabyte reads.
        if meta.len() <= 16 * 1024 * 1024 {
            let bytes = fs::read(&path).map_err(|_| "KiCad file is being rewritten")?;
            hash.update(&bytes);
        } else {
            let modified = meta.modified().unwrap_or(SystemTime::UNIX_EPOCH)
                .duration_since(UNIX_EPOCH).unwrap_or_default().as_nanos();
            hash.update(modified.to_le_bytes());
        }
    }
    Ok(hash.finalize().into())
}

/// Restarts one worker per loaded assembly. The generation lease causes the
/// previous watcher to exit, including when the same project is reopened.
#[tauri::command]
pub async fn start_kicad_watch(
    app: AppHandle, state: State<'_, SourceWatchState>, source_path: String,
) -> Result<u64, String> {
    // Content hashing can touch many KiCad libraries. Never run the initial
    // scan on Tauri's UI thread.
    let counter = Arc::clone(&state.generation);
    tauri::async_runtime::spawn_blocking(move || {
        let path = PathBuf::from(&source_path);
        let extension = path.extension().and_then(|s| s.to_str()).unwrap_or("");
        if extension != "kicad_pro" && extension != "kicad_sch" {
            return Err("Only KiCad project and schematic paths can be watched".into());
        }
        let path = path.canonicalize().map_err(|error| error.to_string())?;
        let mut baseline = fingerprint(&path)?;
        let lease = counter.fetch_add(1, Ordering::SeqCst) + 1;
        thread::spawn(move || {
            let mut candidate: Option<([u8; 32], u8)> = None;
            while counter.load(Ordering::SeqCst) == lease {
                thread::sleep(Duration::from_millis(900));
                if counter.load(Ordering::SeqCst) != lease { break; }
                let Ok(current) = fingerprint(&path) else {
                    candidate = None;
                    continue;
                };
                if current == baseline {
                    candidate = None;
                    continue;
                }
                let repeats = if candidate.as_ref().is_some_and(|(hash, _)| hash == &current) {
                    candidate.as_ref().map(|(_, count)| *count + 1).unwrap_or(1)
                } else { 1 };
                if repeats < 2 {
                    candidate = Some((current, repeats));
                    continue;
                }
                baseline = current;
                candidate = None;
                let _ = app.emit("kicad-source-changed", SourceChanged {
                    source_path: source_path.clone(),
                });
            }
        });
        Ok(lease)
    }).await.map_err(|error| format!("KiCad watch worker failed: {error}"))?
}

#[tauri::command]
pub fn stop_kicad_watch(state: State<'_, SourceWatchState>, lease: u64) {
    // Cleanup for an older project must not stop a newer project's worker.
    let _ = state.generation.compare_exchange(lease, lease + 1,
        Ordering::SeqCst, Ordering::SeqCst);
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn detects_local_schematic_changes_not_unrelated_files() {
        let root = std::env::temp_dir().join(format!(
            "protocad-watch-{}-{}",std::process::id(),
            SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos()));
        fs::create_dir_all(&root).unwrap();
        let source = root.join("example.kicad_sch");
        fs::write(&source, "(kicad_sch original)").unwrap();
        let first = fingerprint(&source).unwrap();
        fs::write(root.join("unrelated.txt"), "unrelated").unwrap();
        assert_eq!(fingerprint(&source).unwrap(), first);
        fs::write(&source, "(kicad_sch changed!)").unwrap();
        assert_ne!(fingerprint(&source).unwrap(), first);
        fs::create_dir(root.join("sub")).unwrap();
        fs::write(root.join("sub").join("footprint.kicad_mod"), "module").unwrap();
        let second = fingerprint(&source).unwrap();
        assert_ne!(second, first);
        fs::remove_dir_all(root).unwrap();
    }
}
