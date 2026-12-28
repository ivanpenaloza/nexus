// Nexus inside VS Code: whether the files are saved, and Kiro. Training is in Nexus, beside it.
const { randomUUID } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vscode = require('vscode');

const { ask } = require('./door');
const { listen } = require('./listen');
const { save } = require('./save');
const words = require('./words');

let folder;
let state;
let view;
let savedItem;
const refused = new Set(); // what was already said

function activate(context) {
  folder = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
  if (!folder || !folder.includes(`${path.sep}work${path.sep}`)) return;

  view = new ModelView();
  savedItem = vscode.window.createStatusBarItem('nexus.saved', vscode.StatusBarAlignment.Left, 999);
  const hasKiro = (process.env.PATH ?? '')
    .split(path.delimiter)
    .some((place) => fs.existsSync(path.join(place, 'kiro-cli')));
  void vscode.commands.executeCommand('setContext', 'nexus.hasKiro', hasKiro);
  view.hasKiro = hasKiro;
  if (hasKiro) {
    const kiro = vscode.window.createStatusBarItem('nexus.kiro', vscode.StatusBarAlignment.Left, 998);
    kiro.text = '$(sparkle) Kiro';
    kiro.name = 'Kiro';
    kiro.tooltip = 'Open Kiro in the terminal. It sees only the code of this model.';
    kiro.command = 'nexus.kiro';
    kiro.show();
    context.subscriptions.push(kiro);
  }

  const does = (name, run) =>
    vscode.commands.registerCommand(name, async (...given) => {
      try {
        await run(...given);
      } catch (problem) {
        void vscode.window.showErrorMessage(problem.message);
      }
    });
  context.subscriptions.push(
    savedItem,
    vscode.window.registerTreeDataProvider('nexus.model', view),
    does('nexus.choose', choose),
    does('nexus.kiro', () => kiro('Kiro', 'kiro-cli whoami || kiro-cli login --use-device-flow; kiro-cli chat')),
    does('nexus.kiroSignIn', () => kiro('Kiro: sign in', 'kiro-cli login --use-device-flow'))
  );
  draw();
  void openFirst();

  const window = randomUUID();
  const listening = listen({
    look: (about) => ask('GET', '/state', { folder, window, ...about }),
    show: (now) => {
      state = now;
      draw();
      // Without an answer nothing is known of the files, and they would be said again.
      const said = now.problem ? '' : words.newlyRefused(now, refused);
      if (said) void vscode.window.showWarningMessage(said);
    },
    save: saveNow,
  });
  context.subscriptions.push(
    { dispose: listening.stop },
    // Whoever presses something outside can be leaving the page, and VS Code goes away with it.
    vscode.window.onDidChangeWindowState((now) => {
      if (!now.focused) void vscode.workspace.saveAll(false);
    })
  );
}

/** Saves what was written in this window. Says a file that could not be saved. */
function saveNow() {
  const nameOf = (one) => vscode.workspace.asRelativePath(one.uri);
  return save({
    unsaved: () =>
      [...vscode.workspace.textDocuments, ...vscode.workspace.notebookDocuments]
        .filter((one) => one.isDirty && !one.isUntitled)
        .map(nameOf),
    saveAll: () => vscode.workspace.saveAll(false),
    onSaved: (tell) => {
      const listening = [
        vscode.workspace.onDidSaveTextDocument((one) => tell(nameOf(one))),
        vscode.workspace.onDidSaveNotebookDocument((one) => tell(nameOf(one))),
      ];
      return () => listening.forEach((one) => one.dispose());
    },
    pause: () => new Promise((done) => setTimeout(done, 100)),
  });
}

/** An empty window says nothing: the file that nexus.yaml trains with is a good place to begin. */
async function openFirst() {
  if (vscode.window.tabGroups.all.some((group) => group.tabs.length > 0)) return;
  try {
    const recipe = await fs.promises.readFile(path.join(folder, 'nexus.yaml'), 'utf8');
    const file = /^train:\s*["']?([\w./-]+)/m.exec(recipe)?.[1];
    if (file) await vscode.window.showTextDocument(vscode.Uri.file(path.join(folder, file)));
  } catch {
    // Without nexus.yaml, or without that file, the person opens what they want.
  }
}

function draw() {
  const now = words.saved(state);
  const color = now.isWrong ? new vscode.ThemeColor('statusBarItem.warningBackground') : undefined;
  savedItem.name = 'Saved in Nexus';
  savedItem.text = `$(${now.icon}) ${now.text}`;
  savedItem.tooltip = now.why ?? 'The files of this folder and those of Nexus are the same.';
  savedItem.backgroundColor = color;
  const hasConflicts = Object.keys(state?.conflicts ?? {}).length > 0;
  savedItem.command = hasConflicts ? 'nexus.choose' : 'nexus.model.focus';
  savedItem.show();
  view.refresh();
}

// Two people, one file --------------------------------------------------------------

async function choose() {
  const conflicts = Object.entries(state?.conflicts ?? {});
  if (conflicts.length === 0) return;
  const file =
    conflicts.length === 1
      ? conflicts[0][0]
      : await vscode.window.showQuickPick(conflicts.map(([name]) => name));
  if (!file) return;
  await vscode.commands.executeCommand(
    'vscode.diff',
    vscode.Uri.file(state.conflicts[file]),
    vscode.Uri.file(path.join(folder, file)),
    `${file}: in Nexus ↔ yours`
  );
  const keep = { 'Keep mine': 'mine', 'Take the one of Nexus': 'theirs' };
  const picked = await vscode.window.showWarningMessage(
    `${file} was changed here and in Nexus. Which one stays?`,
    ...Object.keys(keep)
  );
  if (!picked) return;
  await vscode.workspace.saveAll(false);
  state = await ask('POST', '/resolve', { folder, path: file, keep: keep[picked] });
  draw();
}

// Kiro ------------------------------------------------------------------------------

function kiro(name, command) {
  const there = vscode.window.terminals.find((one) => one.name === name && !one.exitStatus);
  if (there) return there.show();
  const terminal = vscode.window.createTerminal({ name, cwd: folder });
  terminal.show();
  terminal.sendText(command);
}

// The view at the left --------------------------------------------------------------

class ModelView {
  constructor() {
    this.changed = new vscode.EventEmitter();
    this.onDidChangeTreeData = this.changed.event;
    this.drawn = '';
  }

  refresh() {
    // Only when something is different, or the list would blink.
    const now = JSON.stringify({ ...state, save: undefined });
    if (now === this.drawn) return;
    this.drawn = now;
    this.changed.fire();
  }

  getTreeItem(item) {
    return item;
  }

  getChildren() {
    const now = words.saved(state);
    const rows = [row(now.text, now.icon, { about: now.why })];
    for (const file of Object.keys(state?.conflicts ?? {})) {
      rows.push(row(`Choose: ${file}`, 'git-compare', { command: 'nexus.choose' }));
    }
    for (const [file, why] of Object.entries(state?.refused ?? {})) {
      rows.push(row(file, 'warning', { said: why, about: why }));
    }
    rows.push(row('Train is at the right, in Nexus', 'info'));
    if (this.hasKiro) {
      rows.push(row('Open Kiro', 'sparkle', { command: 'nexus.kiro', said: 'in the terminal' }));
    }
    return rows;
  }
}

function row(label, icon, { command, said, about } = {}) {
  const item = new vscode.TreeItem(label);
  const [name, moves] = icon.split('~');
  item.iconPath = new vscode.ThemeIcon(moves ? `${name}~${moves}` : name);
  item.description = said;
  item.tooltip = about ?? label;
  if (command) item.command = { command, title: label };
  return item;
}

module.exports = { activate, deactivate: () => undefined };
