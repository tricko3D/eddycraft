/** KiCad netlist exporters emit individual nets for explicit no-connect flags.
 * These are markers of deliberately unused pins, not routable copper nets.
 * Preserve the original imported names, excluding them only from derived views. */
export function isRoutableKiCadNet(value:string):boolean{
  return Boolean(value) && !/^unconnected-\(/i.test(value);
}

/** Root-sheet KiCad local nets have one leading slash. Remove it only for
 * display, retaining hierarchical paths and the original net IDs unchanged. */
export function displayKiCadNetName(name:string):string{
  return name.startsWith('/') && name.length>1 && !name.includes('/',1)
    ?name.slice(1):name;
}
