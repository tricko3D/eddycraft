//! Private, versioned recovery snapshots. Never writes to manually saved files.
//! An assembly's ProtoCAD ID is independent of KiCad source identity.
use std::{fs, path::{Path, PathBuf}, time::{Duration, SystemTime, UNIX_EPOCH}};
use tauri::Manager;

const RETENTION: Duration = Duration::from_secs(7 * 24 * 60 * 60);
const SNAPSHOT_INTERVAL_MS: u128 = 2 * 60 * 1000;
const MAX_SNAPSHOT_BYTES: u64 = 16 * 1024 * 1024;

fn valid_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 160 &&
        id.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'-' || c == b'_')
}
fn snapshot_identity(snapshot_id: &str) -> Result<&str, String> {
    if !valid_id(snapshot_id) { return Err("Invalid recovery snapshot ID".into()); }
    if let Some((project_id, interval)) = snapshot_id.rsplit_once("--") {
        if !project_id.is_empty() && interval.parse::<u128>().is_ok() {
            return Ok(project_id);
        }
    }
    // Legacy recovery filenames had no interval suffix.
    Ok(snapshot_id)
}
pub(crate) fn snapshot_path(root: &Path, snapshot_id: &str) -> Result<PathBuf, String> {
    snapshot_identity(snapshot_id)?;
    Ok(root.join("recovery").join(format!("{snapshot_id}.protocad.recovery.json")))
}
fn current_interval() -> u128 {
    SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_millis()
        / SNAPSHOT_INTERVAL_MS
}
fn snapshot_id(project_id: &str, checkpoint: bool) -> Result<String, String> {
    if !valid_id(project_id) || project_id.len() > 128 { return Err("Invalid project ID".into()); }
    // Each manual Save gets its own checkpoint. Routine autosave continues
    // coalescing rapid edits into one two-minute recovery slot.
    let id = if checkpoint {
        SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_nanos()
    } else { current_interval() };
    Ok(format!("{project_id}--{id}"))
}
fn parse_snapshot(contents: &str, expected_id: &str) -> Result<serde_json::Value, String> {
    let value: serde_json::Value = serde_json::from_str(contents)
        .map_err(|error| format!("Invalid recovery JSON: {error}"))?;
    if value.get("schemaVersion").and_then(|v| v.as_u64()) != Some(2)
        || value.get("id").and_then(|v| v.as_str()) != Some(expected_id) {
        return Err("Invalid recovery document identity or version".into());
    }
    Ok(value)
}
fn stale(metadata: &fs::Metadata) -> bool {
    metadata.modified().ok()
        .and_then(|modified| SystemTime::now().duration_since(modified).ok())
        .is_some_and(|age| age > RETENTION)
}
/// Remove expired *private* entries, never any .protocad projects elsewhere.
pub(crate) fn prune_snapshots(root: &Path) -> Result<(), String> {
    let dir = root.join("recovery");
    if !dir.exists() { return Ok(()); }
    for item in fs::read_dir(dir).map_err(|error| error.to_string())? {
        let Ok(item) = item else { continue };
        if !item.file_name().to_string_lossy().ends_with(".protocad.recovery.json") {
            continue;
        }
        let Ok(metadata) = item.metadata() else { continue };
        if metadata.is_file() && stale(&metadata) {
            let _ = fs::remove_file(item.path());
        }
    }
    Ok(())
}
#[cfg(test)]
pub(crate) fn save_snapshot(root: &Path, project_id: &str, contents: &str) -> Result<String, String> {
    save_snapshot_with_checkpoint(root,project_id,contents,false)
}
pub(crate) fn save_snapshot_with_checkpoint(
    root: &Path, project_id: &str, contents: &str, checkpoint: bool,
) -> Result<String, String> {
    parse_snapshot(contents, project_id)?;
    if contents.len() as u64 > MAX_SNAPSHOT_BYTES {
        return Err("Recovery document exceeds the size limit".into());
    }
    let id = snapshot_id(project_id,checkpoint)?;
    let target = snapshot_path(root, &id)?;
    let parent = target.parent().ok_or("Invalid recovery directory")?;
    fs::create_dir_all(parent).map_err(|error| error.to_string())?;
    let temp = parent.join(format!(".{id}.recovery.tmp"));
    fs::write(&temp, contents.as_bytes()).map_err(|error| error.to_string())?;
    // The bucket's latest revision supersedes earlier snapshots *in that
    // two-minute bucket only*. Prior buckets remain as restore points.
    // Rename directly over the previous private bucket revision rather than
    // deleting it first. A failed rename must not destroy the last snapshot.
    fs::rename(&temp, &target).map_err(|error| error.to_string())?;
    prune_snapshots(root)?;
    Ok(id)
}
#[tauri::command]
pub(crate) fn write_recovery_snapshot(
    app: tauri::AppHandle, project_id: String, contents: String,
    checkpoint: Option<bool>,
) -> Result<(), String> {
    let base = app.path().app_data_dir().map_err(|error| error.to_string())?;
    save_snapshot_with_checkpoint(&base, &project_id, &contents,
        checkpoint.unwrap_or(false)).map(|_| ())
}
#[derive(Debug, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct RecoveryEntry {
    pub snapshot_id: String,
    pub project_id: String,
    pub name: String,
    pub modified_at_ms: u64,
    pub bytes: u64,
}
pub(crate) fn read_snapshot(root: &Path, id: &str) -> Result<String, String> {
    let project_id = snapshot_identity(id)?;
    let path = snapshot_path(root, id)?;
    let metadata = fs::metadata(&path).map_err(|error| error.to_string())?;
    if metadata.len() > MAX_SNAPSHOT_BYTES || stale(&metadata) {
        return Err("Recovery snapshot has expired or exceeds the safety limit".into());
    }
    let contents = fs::read_to_string(path).map_err(|error| error.to_string())?;
    parse_snapshot(&contents, project_id)?;
    Ok(contents)
}
pub(crate) fn list_snapshots(root: &Path) -> Result<Vec<RecoveryEntry>, String> {
    prune_snapshots(root)?;
    let folder = root.join("recovery");
    if !folder.exists() { return Ok(Vec::new()); }
    let mut entries = Vec::new();
    for item in fs::read_dir(folder).map_err(|error| error.to_string())? {
        let Ok(item) = item else { continue };
        let filename = item.file_name();
        let Some(id) = filename.to_str()
            .and_then(|name| name.strip_suffix(".protocad.recovery.json")) else { continue };
        let Ok(contents) = read_snapshot(root, id) else { continue };
        let Ok(data) = serde_json::from_str::<serde_json::Value>(&contents) else { continue };
        let name = data.get("name").and_then(|v| v.as_str()).unwrap_or("Recovered assembly");
        let Ok(metadata) = item.metadata() else { continue };
        let modified_at_ms = metadata.modified().ok()
            .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
            .map(|time| time.as_millis() as u64).unwrap_or(0);
        entries.push(RecoveryEntry {
            snapshot_id: id.to_string(),
            project_id: snapshot_identity(id)?.to_string(),
            name: name.to_string(), modified_at_ms, bytes: metadata.len(),
        });
    }
    entries.sort_by(|a, b| b.modified_at_ms.cmp(&a.modified_at_ms));
    Ok(entries)
}
pub(crate) fn discard_snapshot(root: &Path, id: &str) -> Result<(), String> {
    let path = snapshot_path(root, id)?;
    match fs::remove_file(path) {
        Ok(()) => Ok(()),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(error) => Err(error.to_string()),
    }
}
#[tauri::command]
pub(crate) fn list_recovery_snapshots(app: tauri::AppHandle) -> Result<Vec<RecoveryEntry>, String> {
    let base = app.path().app_data_dir().map_err(|error| error.to_string())?;
    list_snapshots(&base)
}
#[tauri::command]
pub(crate) fn read_recovery_snapshot(
    app: tauri::AppHandle, snapshot_id: String,
) -> Result<String, String> {
    let base = app.path().app_data_dir().map_err(|error| error.to_string())?;
    read_snapshot(&base, &snapshot_id)
}
#[tauri::command]
pub(crate) fn discard_recovery_snapshot(
    app: tauri::AppHandle, snapshot_id: String,
) -> Result<(), String> {
    let base = app.path().app_data_dir().map_err(|error| error.to_string())?;
    discard_snapshot(&base, &snapshot_id)
}
#[cfg(test)]
mod tests {
    use super::*;
    fn test_dir() -> PathBuf {
        let suffix = SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos();
        std::env::temp_dir().join(format!("protocad-recovery-{}-{suffix}",std::process::id()))
    }
    #[test]
    fn independent_history_does_not_touch_manual_saves() {
        let root = test_dir();
        fs::create_dir_all(&root).unwrap();
        let manual = root.join("my-assembly.protocad");
        fs::write(&manual, "user saved contents").unwrap();
        let first = r#"{"schemaVersion":2,"id":"project-1","name":"Draft","wires":[]}"#;
        let second = r#"{"schemaVersion":2,"id":"project-1","name":"Updated","wires":[]}"#;
        let id = save_snapshot(&root,"project-1",first).unwrap();
        assert_eq!(save_snapshot(&root,"project-1",second).unwrap(),id);
        assert_eq!(read_snapshot(&root,&id).unwrap(),second);
        assert_eq!(fs::read_to_string(manual).unwrap(),"user saved contents");
        fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn manual_checkpoints_have_distinct_history_entries() {
        let root=test_dir();
        let payload=r#"{"schemaVersion":2,"id":"standalone","name":"Standalone","wires":[]}"#;
        let autosave=save_snapshot(&root,"standalone",payload).unwrap();
        let checkpoint=save_snapshot_with_checkpoint(&root,"standalone",payload,true).unwrap();
        assert_ne!(autosave,checkpoint);
        assert_eq!(list_snapshots(&root).unwrap().len(),2);
        fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn recovery_ids_are_not_kicad_ids() {
        let root = test_dir();
        let payload = r#"{"schemaVersion":2,"id":"standalone","name":"No KiCad","wires":[]}"#;
        let id = save_snapshot(&root,"standalone",payload).unwrap();
        let entries = list_snapshots(&root).unwrap();
        assert_eq!(entries.len(),1);
        assert_eq!(entries[0].project_id,"standalone");
        assert_eq!(entries[0].snapshot_id,id);
        assert_eq!(read_snapshot(&root,&id).unwrap(),payload);
        discard_snapshot(&root,&id).unwrap();
        assert!(list_snapshots(&root).unwrap().is_empty());
        fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn rejects_bad_paths_and_identity() {
        let root=test_dir();
        assert!(snapshot_path(&root,"../evil").is_err());
        assert!(snapshot_path(&root,"a/b").is_err());
        assert!(save_snapshot(&root,"valid","not json").is_err());
        assert!(save_snapshot(&root,"valid",r#"{"schemaVersion":2,"id":"other"}"#).is_err());
        assert!(!root.exists());
    }
}
