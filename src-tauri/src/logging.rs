//! One application-wide persistent diagnostic log, shared by Rust and the UI.
//! Model conversion, KiCad import, recovery, and renderer warnings all go here.
use serde::Serialize;
use std::{
    fs::{self, OpenOptions},
    io::Write,
    path::{Path, PathBuf},
    sync::{Mutex, OnceLock},
    time::{SystemTime, UNIX_EPOCH},
};
use tauri::{AppHandle, Manager};

const MAX_SIZE: u64 = 5 * 1024 * 1024;
const RETAIN_SIZE: usize = 4 * 1024 * 1024;
const PREVIEW_SIZE: usize = 512 * 1024;
static PATH: OnceLock<PathBuf> = OnceLock::new();
static WRITE_LOCK: Mutex<()> = Mutex::new(());

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ApplicationLog {
    pub path: String,
    pub contents: String,
}

pub(crate) fn location(app: &AppHandle) -> Result<PathBuf, String> {
    app.path().app_data_dir().map(|dir| dir.join("app.log"))
        .map_err(|error| format!("Cannot locate EddyCraft application log: {error}"))
}
fn utc_timestamp(unix: u64) -> String {
    // Convert Unix days to Gregorian UTC without pulling in a date/time
    // dependency solely to format diagnostic lines.
    let days = (unix / 86_400) as i64;
    let seconds = unix % 86_400;
    let z = days + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let day_of_era = z - era * 146_097;
    let year_of_era = (day_of_era - day_of_era / 1_460
        + day_of_era / 36_524 - day_of_era / 146_096) / 365;
    let year = year_of_era + era * 400;
    let day_of_year = day_of_era - (365 * year_of_era + year_of_era / 4
        - year_of_era / 100);
    let month_part = (5 * day_of_year + 2) / 153;
    let day = day_of_year - (153 * month_part + 2) / 5 + 1;
    let month = month_part + if month_part < 10 { 3 } else { -9 };
    let year = year + if month <= 2 { 1 } else { 0 };
    let hour = seconds / 3600;
    let minute = (seconds % 3600) / 60;
    let second = seconds % 60;
    format!("{year:04}-{month:02}-{day:02}T{hour:02}:{minute:02}:{second:02}Z")
}
fn timestamp() -> String {
    let seconds = SystemTime::now().duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_secs()).unwrap_or_default();
    utc_timestamp(seconds)
}
fn compact(value: &str, max: usize) -> String {
    let trimmed = value.trim();
    let mut out: String = trimmed.chars().take(max).collect();
    if trimmed.chars().count() > max { out.push_str(" ... [truncated]"); }
    out
}

fn append_to(path: &Path, level: &str, category: &str, message: &str) -> Result<(), String> {
    if let Some(dir) = path.parent() { fs::create_dir_all(dir).map_err(|e|e.to_string())?; }
    if fs::metadata(path).map(|m|m.len() > MAX_SIZE).unwrap_or(false) {
        let old = fs::read(path).map_err(|e|e.to_string())?;
        let mut first = old.len().saturating_sub(RETAIN_SIZE);
        if let Some(newline) = old[first..].iter().position(|byte| *byte == b'\n') {
            first += newline + 1;
        }
        fs::write(path, &old[first..]).map_err(|e|e.to_string())?;
    }
    let mut file = OpenOptions::new().create(true).append(true).open(path)
        .map_err(|error| error.to_string())?;
    writeln!(file, "[{}] [{}] [{}] {}",
        timestamp(), level, category, message)
        .map_err(|error| error.to_string())
}

fn write(level: &str, category: &str, message: &str) {
    let Some(path) = PATH.get() else {
        eprintln!("EddyCraft {level} [{category}]: {message}");
        return;
    };
    if let Ok(_lock) = WRITE_LOCK.lock() {
        if let Err(error) = append_to(path,level,category,message) {
            eprintln!("EddyCraft application logging failed: {error}");
        }
    }
}

pub fn info(category: &str, message: &str) { write("INFO",category,message); }
pub fn warn(category: &str, message: &str) { write("WARN",category,message); }
pub fn error(category: &str, message: &str) { write("ERROR",category,message); }

/// Preserve existing native diagnostic history during the move to one log.
fn migrate_legacy(path: &Path, source: &Path, label: &str) {
    if !source.is_file() { return; }
    let Ok(bytes) = fs::read(source) else { return };
    let first = bytes.len().saturating_sub(1024 * 1024);
    let text = String::from_utf8_lossy(&bytes[first..]);
    if let Ok(_guard) = WRITE_LOCK.lock() {
        if append_to(path,"INFO","logging",&format!("Migrated previous {label} log from {}",source.display())).is_ok()
            && append_to(path,"INFO",label,&text).is_ok() {
            let _ = fs::remove_file(source);
        }
    }
}

pub fn initialize(app: &AppHandle) -> Result<(), String> {
    let path = location(app)?;
    fs::create_dir_all(path.parent().ok_or("Invalid log path")?)
        .map_err(|e|e.to_string())?;
    PATH.set(path.clone()).map_err(|_|"Logging already initialized".to_string())?;
    let root = path.parent().ok_or("Invalid log directory")?;
    migrate_legacy(&path,&root.join("kicad").join("footprint-resolution.log"),"kicad.footprints");
    migrate_legacy(&path,&root.join("kicad-assets").join("v1").join("model-import.log"),"kicad.models");
    info("app", &format!("EddyCraft {} started on {}",env!("CARGO_PKG_VERSION"),std::env::consts::OS));
    std::panic::set_hook(Box::new(|panic| {
        error("panic",&format!("{panic}"));
    }));
    Ok(())
}

#[tauri::command]
pub fn log_client_event(level: String, source: String, message: String) {
    let level = match level.as_str() {
        "ERROR" => "ERROR",
        "WARN" => "WARN",
        _ => "INFO",
    };
    write(level,&format!("ui.{}",compact(&source,64)),&compact(&message,8192));
}

#[tauri::command]
pub fn read_application_log(app: AppHandle) -> Result<ApplicationLog, String> {
    let path = location(&app)?;
    let _lock = WRITE_LOCK.lock().map_err(|_|"Log writer unavailable")?;
    let contents = match fs::read(&path) {
        Ok(bytes) => {
            let start = bytes.len().saturating_sub(PREVIEW_SIZE);
            String::from_utf8_lossy(&bytes[start..]).into_owned()
        },
        Err(error) if error.kind()==std::io::ErrorKind::NotFound => String::new(),
        Err(error) => return Err(format!("Cannot open application log: {error}")),
    };
    Ok(ApplicationLog { path:path.to_string_lossy().into_owned(),contents })
}

#[tauri::command]
pub fn export_application_log(app: AppHandle, destination: String) -> Result<(), String> {
    let source = location(&app)?;
    let _lock = WRITE_LOCK.lock().map_err(|_|"Log writer unavailable")?;
    if source == Path::new(&destination) { return Ok(()); }
    fs::copy(&source,&destination)
        .map_err(|error|format!("Could not export application log: {error}"))?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn logs_severity_and_component_in_one_file() {
        let dir = std::env::temp_dir().join(format!("protobo-unified-log-{}",std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        let path = dir.join("app.log");
        append_to(&path,"WARN","kicad.footprints","Missing footprint J1").unwrap();
        append_to(&path,"ERROR","kicad.models","GLB conversion failed").unwrap();
        let log = fs::read_to_string(&path).unwrap();
        assert!(log.contains("[WARN] [kicad.footprints]"));
        assert!(log.contains("[ERROR] [kicad.models]"));
        fs::remove_dir_all(dir).unwrap();
    }
    #[test]
    fn timestamps_are_readable_utc() {
        assert_eq!(utc_timestamp(0), "1970-01-01T00:00:00Z");
        assert_eq!(utc_timestamp(1_735_689_600), "2025-01-01T00:00:00Z");
    }
    #[test]
    fn trims_long_messages() {
        let value = "x".repeat(200);
        let shortened = compact(&value,16);
        assert!(shortened.starts_with(&"x".repeat(16)));
        assert!(shortened.len() < 200);
    }
}
