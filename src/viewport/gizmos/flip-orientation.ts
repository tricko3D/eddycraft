/** Keep a vertical plate facing the camera without tilting its "down" axis.
 * Plane normal starts as +Z; yaw is the only permitted billboard rotation.
 * At a perfectly overhead/underhead camera position its visible face has
 * zero area, so preserve the last stable azimuth rather than jittering.
 */
export function verticalBillboardYaw(
  cameraX:number,cameraZ:number,originX:number,originZ:number,
  previousYaw=0,
):number {
  const dx=cameraX-originX, dz=cameraZ-originZ;
  if(!Number.isFinite(dx)||!Number.isFinite(dz)
    ||dx*dx+dz*dz<1e-8)return previousYaw;
  return Math.atan2(dx,dz);
}
