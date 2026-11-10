//! Private recovery snapshots. Never writes to the user's manually saved file.
//! A later restore workflow can discover snapshots by stable project UUID.
use std::{fs, path::{Path, PathBuf}};
use tauri::Manager;

pub(crate) fn snapshot_path(root: &Path, project_id: &str) -> Result<PathBuf, String> {
    if project_id.is_empty() || project_id.len() > 128
        || !project_id.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'-' || c == b'_')
    {
        return Err("Invalid project ID for recovery snapshot".into());
    }
    Ok(root.join("recovery").join(format!("{project_id}.protocad.recovery.json")))
}

pub(crate) fn save_snapshot(root: &Path, project_id: &str, contents: &str) -> Result<(), String> {
    let target = snapshot_path(root, project_id)?;
    let data: serde_json::Value = serde_json::from_str(contents)
        .map_err(|error| format!("Invalid recovery JSON: {error}"))?;
    if data.get("schemaVersion").and_then(|value| value.as_u64()) != Some(2) {
        return Err("Unsupported recovery document schema".into());
    }
    if data.get("id").and_then(|value| value.as_str()) != Some(project_id) {
        return Err("Recovery document ID does not match snapshot filename".into());
    }
    let parent = target.parent().ok_or("Invalid recovery directory")?;
    fs::create_dir_all(parent).map_err(|error| error.to_string())?;
    let temp = parent.join(format!(".{project_id}.recovery.tmp"));
    fs::write(&temp, contents.as_bytes()).map_err(|error| error.to_string())?;
    fs::rename(&temp, &target).map_err(|error| error.to_string())?;
    Ok(())
}

#[tauri::command]
pub(crate) fn write_recovery_snapshot(
    app: tauri::AppHandle, project_id: String, contents: String,
) -> Result<(), String> {
    let base = app.path().app_data_dir().map_err(|error| error.to_string())?;
    save_snapshot(&base, &project_id, &contents)
}

/// Only private, validated recovery documents are offered to the startup UI.
#[derive(Debug, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct RecoveryEntry {
    pub project_id: String,
    pub name: String,
    pub modified_at_ms: u64,
    pub bytes: u64,
}

pub(crate) fn read_snapshot(root: &Path, project_id: &str) -> Result<String, String> {
    let path = snapshot_path(root, project_id)?;
    let metadata = fs::metadata(&path).map_err(|error| error.to_string())?;
    if metadata.len() > 16 * 1024 * 1024 {
        return Err("Recovery document exceeds the safety size limit".into());
    }
    let contents = fs::read_to_string(path).map_err(|error| error.to_string())?;
    let data: serde_json::Value = serde_json::from_str(&contents)
        .map_err(|error| format!("Invalid recovery JSON: {error}"))?;
    if data.get("schemaVersion").and_then(|v| v.as_u64()) != Some(2)
        || data.get("id").and_then(|v| v.as_str()) != Some(project_id) {
        return Err("Invalid recovery document identity or version".into());
    }
    Ok(contents)
}

pub(crate) fn list_snapshots(root: &Path) -> Result<Vec<RecoveryEntry>, String> {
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
            .and_then(|time| time.duration_since(std::time::UNIX_EPOCH).ok())
            .map(|time| time.as_millis() as u64).unwrap_or(0);
        entries.push(RecoveryEntry {
            project_id: id.to_string(), name: name.to_string(),
            modified_at_ms, bytes: metadata.len(),
        });
    }
    entries.sort_by(|a, b| b.modified_at_ms.cmp(&a.modified_at_ms));
    Ok(entries)
}

pub(crate) fn discard_snapshot(root: &Path, project_id: &str) -> Result<(), String> {
    let path = snapshot_path(root, project_id)?;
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
    app: tauri::AppHandle, project_id: String,
) -> Result<String, String> {
    let base = app.path().app_data_dir().map_err(|error| error.to_string())?;
    read_snapshot(&base, &project_id)
}

#[tauri::command]
pub(crate) fn discard_recovery_snapshot(
    app: tauri::AppHandle, project_id: String,
) -> Result<(), String> {
    let base = app.path().app_data_dir().map_err(|error| error.to_string())?;
    discard_snapshot(&base, &project_id)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn test_dir() -> PathBuf {
        let suffix = SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos();
        std::env::temp_dir().join(format!("protocad-recovery-test-{}-{suffix}", std::process::id()))
    }

    #[test]
    fn creates_and_updates_one_recovery_file_without_touching_manual_project() {
        let root = test_dir();
        fs::create_dir_all(&root).unwrap();
        let manual = root.join("user-project.protocad");
        fs::write(&manual, "manual work").unwrap();
        let first = r#"{"schemaVersion":2,"id":"project-1","name":"Draft","wires":[]}"#;
        let second = r#"{"schemaVersion":2,"id":"project-1","name":"Revised","wires":[]}"#;
        save_snapshot(&root, "project-1", first).unwrap();
        save_snapshot(&root, "project-1", second).unwrap();
        let recovery = snapshot_path(&root, "project-1").unwrap();
        assert_eq!(fs::read_to_string(recovery).unwrap(), second);
        assert_eq!(fs::read_to_string(manual).unwrap(), "manual work");
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn lists_reads_and_discards_only_valid_private_recoveries() {
        let root = test_dir();
        let first = r#"{"schemaVersion":2,"id":"one","name":"Botty Fisher","wires":[]}"#;
        let second = r#"{"schemaVersion":2,"id":"two","name":"Draft","wires":[]}"#;
        save_snapshot(&root, "one", first).unwrap();
        save_snapshot(&root, "two", second).unwrap();
        fs::write(root.join("recovery").join("bad.protocad.recovery.json"),
            r#"{"schemaVersion":2,"id":"some-other-id"}"#).unwrap();
        let list = list_snapshots(&root).unwrap();
        assert_eq!(list.len(), 2);
        assert!(list.iter().any(|item| item.project_id == "one"
            && item.name == "Botty Fisher"));
        assert_eq!(read_snapshot(&root, "one").unwrap(), first);
        assert!(read_snapshot(&root, "../one").is_err());
        discard_snapshot(&root, "one").unwrap();
        assert_eq!(list_snapshots(&root).unwrap().len(), 1);
        assert_eq!(read_snapshot(&root, "two").unwrap(), second);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn rejects_path_traversal_invalid_json_and_other_project_ids() {
        let root = test_dir();
        assert!(snapshot_path(&root, "../evil").is_err());
        assert!(snapshot_path(&root, "a/b").is_err());
        assert!(snapshot_path(&root, "").is_err());
        assert!(save_snapshot(&root, "valid", "not json").is_err());
        assert!(save_snapshot(&root, "valid", r#"{"schemaVersion":2,"id":"other"}"#).is_err());
        assert!(!root.exists());
    }
}
