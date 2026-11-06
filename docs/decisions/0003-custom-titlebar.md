# ADR-0003: Single custom Windows title bar

ProtoCad is Windows-first. The main Tauri window uses `decorations: false` and renders exactly one application title bar using the existing 39 px app header. This follows the documented Tauri 2 frameless window pattern.

The menu is kept interactive at the left. The remaining header area shows the project name and is a drag surface. Double-clicking the drag area toggles maximize/restore. Three Windows-style buttons at the right call Tauri's native minimize, toggleMaximize and close APIs. The maximize/restore symbol updates when the native window is resized.

Only the minimum Tauri window permissions necessary for these operations have been added. The controls remain inert outside Tauri during browser-only preview.

The tool strip, panels, camera, model, wire editor and project data are unchanged. Any future macOS or Linux support will need to review native window conventions separately.
