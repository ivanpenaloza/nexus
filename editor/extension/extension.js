// Nexus inside VS Code: whether the files are saved, the button that trains, and Kiro.
const fs = require('node:fs');
const path = require('node:path');
const vscode = require('vscode');

const { ask } = require('./door');
const words = require('./words');

const LOOK_MS = 1500;
const TRAINING_MS = 700;

let folder;
let state;
let training;
let output;
let view;
let savedItem;
let trainItem;
const wait = (ms) => new Promise((done) => setTimeout(done, ms));

function activate(context) {
  folder = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
  if (!folder || !folder.includes(`${path.sep}work${path.sep}`)) return;

  output = vscode.window.createOutputChannel('Nexus: training');
  view = new ModelView();
  // The Train button is the first thing at the left of the bar below.
  trainItem = vscode.window.createStatusBarItem('nexus.train', vscode.StatusBarAlignment.Left, 1000);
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
    output,
    trainItem,
    savedItem,
    vscode.window.registerTreeDataProvider('nexus.model', view),
    does('nexus.train', train),
    does('nexus.stop', stop),
    does('nexus.log', () => output.show(true)),
    does('nexus.choose', choose),
    does('nexus.kiro', () => kiro('Kiro', 'kiro-cli whoami || kiro-cli login --use-device-flow; kiro-cli chat')),
    does('nexus.kiroSignIn', () => kiro('Kiro: sign in', 'kiro-cli login --use-device-flow'))
  );
  draw();
  void openFirst();

  let isOver = false;
  context.subscriptions.push({ dispose: () => (isOver = true) });
  void (async () => {
    while (!isOver) {
      try {
        state = await ask('GET', '/state', { folder });
      } catch (problem) {
        state = { problem: problem.message, waiting: [], refused: {}, conflicts: {}, files: 0 };
      }
      draw();
      await wait(LOOK_MS);
    }
  })();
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

  const isTraining = words.isMoving(training);
  trainItem.name = 'Train in Nexus';
  trainItem.text = isTraining ? '$(debug-stop) Stop' : '$(play) Train';
  trainItem.tooltip = isTraining
    ? words.training(training)
    : 'Nexus trains with these files, where the data is.';
  trainItem.command = isTraining ? 'nexus.stop' : 'nexus.train';
  trainItem.show();
  void vscode.commands.executeCommand('setContext', 'nexus.isTraining', isTraining);
  view.refresh();
}

// Training ----------------------------------------------------------------------------

async function train() {
  if (words.isMoving(training)) return;
  if (!(await vscode.workspace.saveAll(false))) throw new Error('Some files could not be saved.');
  training = await ask('POST', '/train', { folder });
  output.clear();
  output.show(true);
  output.appendLine(`${training.name}: Nexus trains with the files as they are now.`);
  draw();
  await vscode.window.withProgress(
    { location: vscode.ProgressLocation.Notification, title: training.name, cancellable: true },
    async (progress, cancelled) => {
      cancelled.onCancellationRequested(() => vscode.commands.executeCommand('nexus.stop'));
      await follow(progress);
    }
  );
  const said = words.training(training);
  output.appendLine('');
  output.appendLine(said);
  if (training.state === 'finished') void vscode.window.showInformationMessage(said);
  else if (training.state === 'failed') void vscode.window.showErrorMessage(said);
}

/** Until it ends: the checks and what the code says, in the panel below. */
async function follow(progress) {
  const checked = new Set();
  let lines = 0;
  let failures = 0;
  for (;;) {
    for (const check of training.checks) {
      if (!['passed', 'failed'].includes(check.state) || checked.has(check.name)) continue;
      checked.add(check.name);
      const isFine = check.state === 'passed';
      output.appendLine(`${isFine ? '✓' : '✗'} ${check.name}${check.why ? `. ${check.why}` : ''}`);
    }
    for (const line of words.newLines(lines, training.log)) output.appendLine(line);
    lines = training.log.length;
    progress.report({ message: words.training(training).replace(`${training.name}: `, '') });
    draw();
    if (!words.isMoving(training)) return;
    await wait(TRAINING_MS);
    try {
      training = await ask('GET', '/training', { folder, key: training.key });
      failures = 0;
    } catch (problem) {
      // Nexus goes on training although it does not answer for a moment.
      if (++failures > 20) throw problem;
    }
  }
}

async function stop() {
  if (words.isMoving(training)) await ask('POST', '/stop', { folder, key: training.key });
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
    const now = JSON.stringify([state, training?.state, training?.points?.length]);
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
    if (training) {
      const icon = { finished: 'pass', failed: 'error', stopped: 'circle-slash' }[training.state];
      const said = words.training(training);
      rows.push(row(said, icon ?? 'loading~spin', { command: 'nexus.log', about: said }));
    } else {
      rows.push(row('Train', 'play', { command: 'nexus.train', said: 'in Nexus, with the data' }));
    }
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
