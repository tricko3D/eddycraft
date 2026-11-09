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
