// What is said to the person. Without VS Code, so it is tested alone (editor/tests/words.test.js).

const MOVING = ['waiting', 'checking', 'training'];
const isMoving = (training) => Boolean(training) && MOVING.includes(training.state);

const files = (n) => `${n} ${n === 1 ? 'file' : 'files'}`;

/** The state of the files: an icon of VS Code, a few words, and the whole reason. */
function saved(state) {
  if (!state) return { icon: 'sync~spin', text: 'Looking for Nexus', isWrong: false };
  const conflicts = Object.keys(state.conflicts);
  const refused = Object.entries(state.refused);
  if (state.problem) {
    return { icon: 'warning', text: 'Not saved in Nexus', why: state.problem, isWrong: true };
  }
  if (conflicts.length > 0) {
    const why = `Two people changed: ${conflicts.join(', ')}. Press to choose.`;
    return { icon: 'git-compare', text: `${files(conflicts.length)} to choose`, why, isWrong: true };
  }
  if (refused.length > 0) {
    const why = refused.map(([path, reason]) => `${path}: ${reason}`).join('\n');
    return { icon: 'warning', text: `${files(refused.length)} not saved`, why, isWrong: true };
  }
  if (state.waiting.length > 0) return { icon: 'sync~spin', text: 'Saving in Nexus', isWrong: false };
  return { icon: 'check', text: 'Saved in Nexus', isWrong: false };
}

const IN_WORDS = {
  waiting: 'Waiting',
  checking: 'Checking the code',
  training: 'Training',
  finished: 'Finished',
  failed: 'Failed',
  stopped: 'Stopped',
};

const auc = (value) => (typeof value === 'number' ? value.toFixed(3) : null);

/** One line about a training. */
function training(one) {
  if (isMoving(one)) {
    const last = one.points?.at(-1);
    const step = last ? `, ${(one.unit ?? 'Round').toLowerCase()} ${last.step + 1}` : '';
    const now = last ? `, AUC ${auc(last.val_auc)} on validation data` : '';
    return `${one.name}: ${IN_WORDS[one.state].toLowerCase()}${step}${now}`;
  }
  const reached = auc(one.validation?.auc);
  if (one.state === 'finished' && reached) {
    return `${one.name}: finished. AUC ${reached} on validation data`;
  }
  return `${one.name}: ${IN_WORDS[one.state].toLowerCase()}. ${one.problem ?? ''}`.trim();
}

/** The new lines of a log that is read whole each time. */
function newLines(before, now) {
  return now.length >= before ? now.slice(before) : now;
}

module.exports = { IN_WORDS, auc, isMoving, newLines, saved, training };
