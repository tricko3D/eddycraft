import {describe,expect,it} from 'vitest';
import {
  defaultProjectFilename, ensureEddySavePath, saveAsDefaultPath,
  displayedProjectFilename, displayedProjectStem,
  PROJECT_EXTENSIONS,
} from './project-file';

describe('EddyCraft .eddy project paths',()=>{
  it('uses .eddy exclusively and sanitizes suggested filenames',()=>{
    expect(PROJECT_EXTENSIONS).toEqual(['eddy']);
    expect(defaultProjectFilename('Chess Robot')).toBe('Chess Robot.eddy');
    expect(defaultProjectFilename('bad:/name')).toBe('bad__name.eddy');
    expect(defaultProjectFilename('Project.eddy')).toBe('Project.eddy');
    expect(defaultProjectFilename(' ')).toBe('Untitled.eddy');
  });
  it('keeps the actual chosen .eddy filename for Save As',()=>{
    expect(saveAsDefaultPath('C:\\Work\\My circuit.eddy','Other')).toBe('C:\\Work\\My circuit.eddy');
    expect(saveAsDefaultPath(null,'Other')).toBe('Other.eddy');
    expect(ensureEddySavePath('D:\\Work\\Draft')).toBe('D:\\Work\\Draft.eddy');
    expect(ensureEddySavePath('D:\\Work\\Draft.EDDY')).toBe('D:\\Work\\Draft.EDDY');
    expect(saveAsDefaultPath('C:\\Work\\Old.protobo','New')).toBe('New.eddy');
  });
  it('shows the saved filename rather than inventing the extension',()=>{
    expect(displayedProjectFilename('C:\\Work\\Controller.eddy','Different')).toBe('Controller.eddy');
    expect(displayedProjectStem('/tmp/Assembly.eddy','Different')).toBe('Assembly');
    expect(displayedProjectStem(null,'No Path')).toBe('No Path');
  });
});
