/** Native CSS cursor with scissors artwork and a precise blade hotspot.
 * Encoded as an SVG data URL so the same icon works in the Tauri WebView.
 */
const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32">
<g fill="none" stroke="#111827" stroke-linecap="round" stroke-linejoin="round" stroke-width="3.5">
<circle cx="7" cy="9" r="4"/><circle cx="7" cy="23" r="4"/>
<path d="M10.5 11.8L27 27M10.5 20.2L27 5"/>
</g>
<g fill="none" stroke="#facc15" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.75">
<circle cx="7" cy="9" r="4"/><circle cx="7" cy="23" r="4"/>
<path d="M10.5 11.8L27 27M10.5 20.2L27 5"/>
</g></svg>`;
export const SCISSORS_CURSOR=`url("data:image/svg+xml,${encodeURIComponent(svg)}") 15 16, crosshair`;
