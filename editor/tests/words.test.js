const assert = require('node:assert/strict');
const { test } = require('node:test');

const words = require('../extension/words');

const calm = { problem: null, waiting: [], refused: {}, conflicts: {} };

test('the state of the files, with the worst first', () => {
  assert.equal(words.saved(null).text, 'Looking for Nexus');
  assert.equal(words.saved(calm).text, 'Saved in Nexus');
  assert.equal(words.saved({ ...calm, waiting: ['a.py'] }).text, 'Saving in Nexus');
  const refused = words.saved({ ...calm, waiting: ['b'], refused: { 'a b.py': 'Bad name.' } });
  assert.deepEqual([refused.text, refused.why], ['1 file not saved', 'a b.py: Bad name.']);
  const both = words.saved({ ...calm, refused: { a: 'x' }, conflicts: { b: '/b', c: '/c' } });
  assert.equal(both.text, '2 files to choose');
  const down = words.saved({ ...calm, problem: 'Nexus does not answer.', conflicts: { b: '/b' } });
  assert.deepEqual([down.text, down.isWrong], ['Not saved in Nexus', true]);
});

test('a training in one line, always with the kind of data', () => {
  const run = { name: 'Run 4', state: 'waiting', points: [], unit: 'Round', validation: {} };
  assert.equal(words.training(run), 'Run 4: waiting');
  const learning = { ...run, state: 'training', points: [{ step: 9, val_auc: 0.81234 }] };
  assert.equal(
    words.training(learning),
    'Run 4: training, round 10, AUC 0.812 on validation data'
  );
  const done = { ...run, state: 'finished', validation: { auc: 0.8 } };
  assert.equal(words.training(done), 'Run 4: finished. AUC 0.800 on validation data');
  const failed = { ...run, state: 'failed', problem: 'trees.py, line 3.' };
  assert.equal(words.training(failed), 'Run 4: failed. trees.py, line 3.');
  assert.ok(words.isMoving(learning) && !words.isMoving(done) && !words.isMoving(undefined));
});

test('only the new lines of the log', () => {
  assert.deepEqual(words.newLines(1, ['a', 'b', 'c']), ['b', 'c']);
  assert.deepEqual(words.newLines(3, ['z']), ['z']);
});
