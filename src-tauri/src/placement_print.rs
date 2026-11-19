#[cfg(any(target_os = "macos", target_os = "windows"))]
use std::{
    io::Write,
    process::{Command, Stdio},
};

#[tauri::command]
pub async fn print_placement_sheet(pdf: Vec<u8>, sheet: serde_json::Value) -> Result<(), String> {
    if !pdf.starts_with(b"%PDF-") || pdf.len() > 8_000_000 {
        return Err("Invalid placement PDF.".into());
    }
    tauri::async_runtime::spawn_blocking(move || print(pdf, sheet))
        .await
        .map_err(|error| error.to_string())?
}

#[tauri::command]
pub async fn save_placement_pdf(path: String, pdf: Vec<u8>) -> Result<(), String> {
    if !pdf.starts_with(b"%PDF-") || pdf.len() > 32_000_000 {
        return Err("Invalid placement PDF.".into());
    }
    tauri::async_runtime::spawn_blocking(move || std::fs::write(path, pdf))
        .await
        .map_err(|error| error.to_string())?
        .map_err(|error| error.to_string())
}

#[cfg(any(target_os = "macos", target_os = "windows"))]
fn run_dialog(mut command: Command, data: &[u8]) -> Result<(), String> {
    let mut child = command
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|error| error.to_string())?;
    let write = child.stdin.take().expect("piped stdin").write_all(data);
    if let Err(error) = write {
        let _ = child.kill();
        let _ = child.wait();
        return Err(error.to_string());
    }
    // A detached OS dialog must not leave the Print button disabled forever.
    let deadline = std::time::Instant::now() + std::time::Duration::from_secs(300);
    while child.try_wait().map_err(|error| error.to_string())?.is_none() {
        if std::time::Instant::now() >= deadline {
            let _ = child.kill();
            let _ = child.wait();
            return Err("The print dialog stopped responding. Try saving the PDF instead.".into());
        }
        std::thread::sleep(std::time::Duration::from_millis(100));
    }
    let output = child.wait_with_output().map_err(|error| error.to_string())?;
    if !output.status.success() {
        let message = String::from_utf8_lossy(&output.stderr);
        return Err(if message.trim().is_empty() {
            "The system print dialog could not print the placement sheet.".into()
        } else {
            message.trim().into()
        });
    }
    Ok(())
}

#[cfg(target_os = "macos")]
fn print(pdf: Vec<u8>, _sheet: serde_json::Value) -> Result<(), String> {
    let mut command = Command::new("/usr/bin/osascript");
    command.args(["-l", "JavaScript", "-e", include_str!("placement_print_macos.js")]);
    run_dialog(command, &pdf)
}

#[cfg(target_os = "windows")]
fn print(_pdf: Vec<u8>, sheet: serde_json::Value) -> Result<(), String> {
    use std::os::windows::process::CommandExt;
    let mut command = Command::new("powershell.exe");
    command.creation_flags(0x08000000); // CREATE_NO_WINDOW
    command.args([
        "-NoProfile", "-NonInteractive", "-STA", "-Command",
        include_str!("placement_print_windows.ps1"),
    ]);
    // Serialize as ASCII so Windows PowerShell's console code page cannot
    // corrupt board names or designators in the print job.
    let data: String = sheet.to_string().encode_utf16().map(|unit| {
        if unit > 127 { format!("\\u{unit:04x}") }
        else { char::from_u32(u32::from(unit)).unwrap().to_string() }
    }).collect();
    run_dialog(command, data.as_bytes())
}

#[cfg(not(any(target_os = "macos", target_os = "windows")))]
fn print(_pdf: Vec<u8>, _sheet: serde_json::Value) -> Result<(), String> {
    Err("Native printing is available on macOS and Windows. Save the PDF to print it from your system PDF viewer.".into())
}
