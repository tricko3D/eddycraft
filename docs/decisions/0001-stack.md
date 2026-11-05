# ADR-0001: Application stack

Decision: Tauri 2 for desktop integration, Rust for native I/O and KiCad source parsing/synchronisation, React/TypeScript for UI and physical document state, React Three Fiber / Three.js for 3D.

Reasons: fast Windows development, reusable Three.js rendering/export pipeline, strong typed native boundary, lower application footprint than shipping Chromium separately. Use shared Evergreen WebView2 with offline installer support rather than require a pinned bundled runtime.

Consequences: Windows build runners must compile Rust and WebView2. Do not mirror KiCad parser logic in TypeScript. A future high-cost router can be implemented in Rust.
