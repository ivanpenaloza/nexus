// What is said to the person. Without VS Code, so it is tested alone (editor/tests/words.test.js).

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

/** A message for the files that Nexus has just refused. Each one is said once, until it is saved. */
function newlyRefused(state, said) {
  const refused = Object.entries(state?.refused ?? {});
  const fresh = refused.filter(([path]) => !said.has(path));
  said.clear();
  for (const [path] of refused) said.add(path);
  if (fresh.length === 0) return '';
  const [path, why] = fresh[0];
  const others = fresh.length > 1 ? ` The same happens with ${files(fresh.length - 1)} more.` : '';
  return `${path} is not saved in Nexus. ${why}${others}`;
}

module.exports = { newlyRefused, saved };
