/** CSS Pencil cursor, with the pointed tip as the hotspot so the wire's
 * snapped preview sits precisely under the apparent tool position. */
const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32">
<g transform="rotate(45 16 16)" stroke-linejoin="round">
<rect x="12" y="2" width="8" height="23" rx="1" fill="#9be7fb" stroke="#10263f" stroke-width="2"/>
<path d="M12 24L16 30L20 24Z" fill="#f7ce75" stroke="#10263f" stroke-width="2"/>
<path d="M14 7V23" stroke="#fff" stroke-width="1.5"/>
</g>
</svg>`;
export const PENCIL_CURSOR=`url("data:image/svg+xml,${encodeURIComponent(svg)}") 5 26, crosshair`;
