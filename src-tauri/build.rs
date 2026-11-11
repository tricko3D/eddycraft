fn main() {
    println!("cargo:rerun-if-changed=../.git/HEAD");
    println!("cargo:rerun-if-changed=../.git/refs");
    if let Ok(output)=std::process::Command::new("git").args(["rev-parse","HEAD"]).output() {
        if output.status.success() {
            println!("cargo:rustc-env=PROTOCAD_GIT_REVISION={}",String::from_utf8_lossy(&output.stdout).trim());
        }
    }
    tauri_build::build()
}
