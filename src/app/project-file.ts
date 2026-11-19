/** EddyCraft project filenames are .eddy only. Stored project schema is separate. */
export const PROJECT_EXTENSION = 'eddy';
export const PROJECT_EXTENSIONS = ['eddy'] as const;
export const PROJECT_DIALOG_NAME = 'EddyCraft Project';

export function defaultProjectFilename(name: string): string {
  const cleaned = name.trim().replace(/[<>:"/\\|?*\x00-\x1f]/g,'_')
    .replace(/[. ]+$/g,'') || 'Untitled';
  return cleaned.replace(/\.eddy$/i,'') + '.eddy';
}

export function ensureEddySavePath(path: string): string {
  return /\.eddy$/i.test(path) ? path : path + '.eddy';
}

export function saveAsDefaultPath(path: string | null, name: string): string {
  return path && /\.eddy$/i.test(path) ? path : defaultProjectFilename(name);
}

export function displayedProjectFilename(path: string | null, name: string): string {
  return path?.split(/[\\/]/).pop() || defaultProjectFilename(name);
}

export function displayedProjectStem(path: string | null, name: string): string {
  return displayedProjectFilename(path,name).replace(/\.eddy$/i,'');
}
