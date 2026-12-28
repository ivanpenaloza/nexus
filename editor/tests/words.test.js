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

test('a file that is refused is said once, and again only after it was saved', () => {
  const said = new Set();
  const refused = { 'a b.py': 'Bad name.' };
  assert.equal(words.newlyRefused(null, said), '');
  assert.equal(words.newlyRefused({ refused }, said), 'a b.py is not saved in Nexus. Bad name.');
  assert.equal(words.newlyRefused({ refused }, said), '');
  const more = { ...refused, 'b.npy': 'Only text.', 'c.npy': 'Only text.' };
  assert.match(words.newlyRefused({ refused: more }, said), /^b.npy .* with 1 file more\.$/);
  words.newlyRefused({ refused: {} }, said);
  assert.notEqual(words.newlyRefused({ refused }, said), '');
});
