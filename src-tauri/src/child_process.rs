//! Launch application-owned helper executables without flashing console
//! windows on Windows. Preserve normal stdout/stderr capture and exit status.
use std::ffi::OsStr;
use std::process::Command;

#[cfg(windows)]
use std::os::windows::process::CommandExt;

// Windows CREATE_NO_WINDOW, see Win32 process creation flags.
// This only affects console allocation; it does not hide the subprocess,
// change its privileges, or suppress errors captured by Command::output.
#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x08000000;

#[cfg(windows)]
pub(crate) fn command<S: AsRef<OsStr>>(program: S) -> Command {
    let mut child = Command::new(program);
    child.creation_flags(CREATE_NO_WINDOW);
    child
}

#[cfg(not(windows))]
pub(crate) fn command<S: AsRef<OsStr>>(program: S) -> Command {
    Command::new(program)
}
