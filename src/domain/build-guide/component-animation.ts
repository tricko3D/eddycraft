import type {BuildOperation} from './planner';

export function isComponentDemo(operation: BuildOperation | undefined, componentTask: boolean) {
  return componentTask && operation !== undefined &&
    ['align', 'install-component', 'flip-to-solder', 'solder'].includes(operation.kind);
}

/** Only component solder demonstrations continue a physical board flip.
 * Wire placement, wire solder and bridges view the original underside. */
export function assemblyDemoBoardAngle(kind: BuildOperation['kind'], time: number, componentTask: boolean) {
  if (!componentTask) return 0;
  if (kind==='solder') return Math.PI;
  if (kind!=='flip-to-solder') return 0;
  const t=Math.max(0,Math.min(1,time));
  return Math.PI*t*t*(3-2*t);
}

export function componentDemoFrame(kind: BuildOperation['kind'], time: number) {
  const t = Math.max(0, Math.min(1, time));
  const eased = t * t * (3 - 2 * t);
  return {
    offsetMm: kind === 'align' ? 10 - 5 * eased : kind === 'install-component' ? 5 * (1 - eased) : 0,
    boardAngle: assemblyDemoBoardAngle(kind,time,true),
    solderAmount: kind === 'solder' ? eased : 0,
  };
}
