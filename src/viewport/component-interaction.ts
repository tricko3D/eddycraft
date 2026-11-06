import type { ActiveTool } from '../app/store';

/** The component must not join the React Three Fiber pointer-intersection
 * queue while wiring. Otherwise its meshes occlude the drilled hole hit
 * targets behind/under it even when the selected tool is Wire. */
export function componentAcceptsPointer(tool: ActiveTool, preview: boolean): boolean {
  return !preview && tool !== 'wire';
}
