import type {BuildOperation} from './planner';

export function isComponentDemo(operation: BuildOperation | undefined, componentTask: boolean) {
  return componentTask && operation !== undefined &&
    ['align', 'install-component', 'flip-to-solder', 'solder'].includes(operation.kind);
}

export function componentDemoFrame(kind: BuildOperation['kind'], time: number) {
  const t = Math.max(0, Math.min(1, time));
  const eased = t * t * (3 - 2 * t);
  return {
    offsetMm: kind === 'align' ? 10 - 5 * eased : kind === 'install-component' ? 5 * (1 - eased) : 0,
    boardAngle: kind === 'flip-to-solder' ? Math.PI * eased : kind === 'solder' ? Math.PI : 0,
    solderAmount: kind === 'solder' ? eased : 0,
  };
}
