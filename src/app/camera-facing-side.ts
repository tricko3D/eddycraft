import {create} from 'zustand';
import type {CameraViewSide} from '../viewport/camera-view-side';

/**
 * Board face the 3D camera currently looks at, for the document-tab label.
 * Kept outside the App component so a camera crossing the board plane
 * re-renders only the label, not the whole editor and 3D scene.
 * Transient viewport state; never serialized into the project.
 */
export const useCameraFacingSide=create<{
  side:CameraViewSide;
  setSide:(side:CameraViewSide)=>void;
}>(set=>({
  side:'component',
  setSide:side=>set({side}),
}));
