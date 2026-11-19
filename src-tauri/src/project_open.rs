//! Receive associated .eddy documents from Explorer/Finder. Queue cold opens
//! until React has installed its listener; emit an event for warm opens.
use std::path::PathBuf;
#[cfg(target_os="windows")]
use std::path::Path;
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager, State};

#[derive(Default)]
pub(crate) struct PendingOpen(pub(crate) Mutex<Option<String>>);

pub(crate) fn queue(app: &AppHandle, path: PathBuf) {
    if super::project_file::validate_extension(&path).is_err() || !path.is_file() {
        return;
    }
    let filename = path.canonicalize().unwrap_or(path).to_string_lossy().into_owned();
    if let Ok(mut pending) = app.state::<PendingOpen>().0.lock() {
        *pending = Some(filename.clone());
    }
    let _ = app.emit("eddycraft:open-project", filename);
}

#[cfg(target_os="windows")]
pub(crate) fn receive_args(
    app: &AppHandle, args: impl IntoIterator<Item=String>, cwd: &Path,
) {
    for argument in args {
        let path = PathBuf::from(argument);
        let resolved = if path.is_absolute() { path } else { cwd.join(path) };
        if super::project_file::validate_extension(&resolved).is_ok() && resolved.is_file() {
            queue(app, resolved);
            break;
        }
    }
}

#[tauri::command]
pub(crate) fn take_pending_project_open(state: State<'_, PendingOpen>) -> Option<String> {
    state.0.lock().ok().and_then(|mut pending| pending.take())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn starts_with_no_queued_file() {
        let queue = PendingOpen::default();
        assert!(queue.0.lock().unwrap().is_none());
    }
}
