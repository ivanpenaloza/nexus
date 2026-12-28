import theme from 'material-icon-theme/dist/material-icons.json';

import { lastOf } from './names';

type Names = Record<string, string | undefined>;
const FILES: Names = theme.fileNames;
const ENDS: Names = theme.fileExtensions;
const FOLDERS: Names = theme.folderNames;
/** On a white page some drawings have a darker one. */
const LIGHT: { files: Names; ends: Names; folders: Names } = {
  files: theme.light.fileNames,
  ends: theme.light.fileExtensions,
  folders: theme.light.folderNames,
};
/** Folders of a model that the theme does not know. */
const OURS: Names = {
  training: 'folder-robot',
  inference: 'folder-target',
  production: 'folder-server',
};

/** "trees.test.py" is first looked for as "test.py", and then as "py". */
function byEnd(name: string, ends: Names): string | undefined {
  for (let at = name.indexOf('.'); at >= 0; at = name.indexOf('.', at + 1)) {
    const found = ends[name.slice(at + 1)];
    if (found) return found;
  }
  return undefined;
}

/** The drawing that VS Code shows for a file or a folder with Material Icon Theme. */
export function iconOf(path: string, folder?: 'open' | 'shut'): string {
  const name = lastOf(path).toLowerCase();
  if (folder) {
    const found = LIGHT.folders[name] ?? FOLDERS[name] ?? OURS[name] ?? theme.folder;
    if (folder === 'shut') return found;
    return found.endsWith('_light') ? found.replace(/_light$/, '-open_light') : `${found}-open`;
  }
  return (
    LIGHT.files[name] ?? FILES[name] ?? byEnd(name, LIGHT.ends) ?? byEnd(name, ENDS) ?? theme.file
  );
}

export function FileIcon(props: { path: string; folder?: 'open' | 'shut'; size?: number }) {
  const { path, folder, size = 18 } = props;
  return (
    <img
      src={`/file-icons/${iconOf(path, folder)}.svg`}
      alt=""
      width={size}
      height={size}
      style={{ flex: 'none', display: 'block' }}
    />
  );
}
