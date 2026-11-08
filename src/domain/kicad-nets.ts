/** KiCad netlist exporters emit individual nets for explicit no-connect flags.
 * These are markers of deliberately unused pins, not routable copper nets.
 * Preserve the original imported names, excluding them only from derived views. */
export function isRoutableKiCadNet(value:string):boolean{
  return Boolean(value) && !/^unconnected-\(/i.test(value);
}
