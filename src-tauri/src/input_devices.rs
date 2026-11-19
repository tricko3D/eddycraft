use serde::Serialize;

/// Connected pointing-device inventory, not per-event attribution. On
/// Windows, precision trackpad "mousing" is often emitted as a synthesized
/// mouse event. A device list cannot reliably tell which connected device
/// generated a given WebView pointerdown.
#[derive(Debug, Clone, Default, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PointingDevices {
    pub has_mouse: bool,
    pub has_trackpad: bool,
    pub available: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum NativeDevice {
    Mouse,
    Trackpad,
    GenericMouse,
    Other,
}

fn classify_device(line: &str) -> NativeDevice {
    let name = line.to_ascii_lowercase();
    // Check trackpads before 'mouse': some are registered as pointer mice.
    if ["trackpad", "touchpad", "touch pad", "clickpad", "click pad",
        "precision touch", "synaptics pointing", "elan pointing",
    ].iter().any(|term| name.contains(term)) {
        NativeDevice::Trackpad
    } else if name.contains("hid-compliant mouse") || name.contains("ps/2 compatible mouse") {
        NativeDevice::GenericMouse
    } else if name.contains("mouse") || name.contains("trackball") {
        NativeDevice::Mouse
    } else {
        NativeDevice::Other
    }
}

fn inventory_from_lines(lines: &str, available: bool) -> PointingDevices {
    let mut devices = PointingDevices { available, ..Default::default() };
    let mut generic_mouse = false;
    for line in lines.lines() {
        match classify_device(line) {
            NativeDevice::Mouse => devices.has_mouse = true,
            NativeDevice::Trackpad => devices.has_trackpad = true,
            NativeDevice::GenericMouse => generic_mouse = true,
            NativeDevice::Other => {}
        }
    }
    // On Windows a built-in Precision Touchpad can also appear as a
    // "HID-compliant mouse". That generic entry is not evidence of a
    // separate external mouse when a trackpad is detected as well.
    if generic_mouse && !devices.has_trackpad {
        devices.has_mouse = true;
    }
    devices
}

#[cfg(target_os = "macos")]
fn detect_native() -> PointingDevices {
    // Apple's hidutil uses the native HID service, including built-in
    // trackpads that a WebView cannot distinguish from generic mouse input.
    match crate::child_process::command("/usr/bin/hidutil").arg("list").output() {
        Ok(result) if result.status.success() => {
            inventory_from_lines(&String::from_utf8_lossy(&result.stdout), true)
        }
        _ => PointingDevices::default(),
    }
}

#[cfg(target_os = "windows")]
fn detect_native() -> PointingDevices {
    // Query Windows' native Plug-and-Play inventory, not navigator.platform.
    // PnP friendly names are not uniformly populated by all OEM drivers.
    const QUERY: &str = "Get-PnpDevice -PresentOnly | Where-Object { $_.Class -in @('Mouse','HIDClass') -and $_.FriendlyName } | ForEach-Object { $_.FriendlyName }";
    match crate::child_process::command("powershell.exe")
        .args(["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", QUERY])
        .output()
    {
        Ok(result) if result.status.success() => {
            inventory_from_lines(&String::from_utf8_lossy(&result.stdout), true)
        }
        _ => PointingDevices::default(),
    }
}

#[cfg(not(any(target_os = "macos", target_os = "windows")))]
fn detect_native() -> PointingDevices {
    PointingDevices::default()
}

/// Run enumeration off the main Tauri thread. Browser and native fallback
/// continue to work if the OS device inventory cannot be read.
#[tauri::command]
pub async fn detect_pointing_devices() -> PointingDevices {
    tauri::async_runtime::spawn_blocking(detect_native).await.unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_apple_builtin_trackpad_and_separate_magic_mouse() {
        let devices = inventory_from_lines(
            "0x0 FIFO AppleHIDTransportHIDDevice Apple Internal Keyboard / Trackpad (null) 1\n0x4c Bluetooth AppleHSBluetoothHIDDriver Magic Mouse (null) 0",
            true,
        );
        assert_eq!(devices, PointingDevices {
            has_mouse: true, has_trackpad: true, available: true,
        });
    }

    #[test]
    fn avoids_calling_synthetic_hid_mouse_external_mouse() {
        let devices = inventory_from_lines(
            "HID-compliant mouse\nHID-compliant touch pad\nI2C HID Device",
            true,
        );
        assert!(!devices.has_mouse);
        assert!(devices.has_trackpad);
    }

    #[test]
    fn classifies_separate_usb_mice_and_touchpad_only_systems() {
        let mouse = inventory_from_lines("Logitech USB Mouse\nKeyboard", true);
        assert!(mouse.has_mouse);
        assert!(!mouse.has_trackpad);
        let builtin = inventory_from_lines("Apple Internal Keyboard / Trackpad", true);
        assert!(builtin.has_trackpad);
        assert!(!builtin.has_mouse);
    }

    #[test]
    fn preserves_inconclusive_enumeration() {
        let devices = inventory_from_lines("", false);
        assert!(!devices.available);
        assert!(!devices.has_mouse);
        assert!(!devices.has_trackpad);
    }
}
