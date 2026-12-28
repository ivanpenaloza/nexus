// Saves what is on the screen now. Whoever goes on writing makes the same file dirty again at once,
// and then VS Code answers that not everything is saved: what counts is that each file that was
// not saved when this began has been written since.
const TRIES = 20;

/**
 * `unsaved` gives the files that are not saved, `saveAll` saves them, and `onSaved` calls with each
 * one that was written, and gives back how to stop. Says a file that could not be saved.
 */
async function save({ unsaved, saveAll, onSaved, pause }) {
  const written = new Set();
  const stop = onSaved((file) => written.add(file));
  try {
    const asked = unsaved();
    const left = () => {
      const still = new Set(unsaved());
      return asked.find((file) => still.has(file) && !written.has(file));
    };
    for (let time = 0; time < TRIES; time++) {
      if (time > 0) await pause();
      await saveAll();
      if (!left()) return '';
    }
    return left() ?? '';
  } finally {
    stop();
  }
}

module.exports = { save };
