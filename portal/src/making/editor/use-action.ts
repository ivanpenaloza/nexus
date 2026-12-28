import { useState } from 'react';

/** Something that takes several steps: whether it is going, and what went wrong. */
export function useAction<In extends unknown[]>(work: (...given: In) => Promise<void>) {
  const [isGoing, setIsGoing] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const run = (...given: In) => {
    setIsGoing(true);
    setError(null);
    void work(...given)
      .catch(setError)
      .finally(() => setIsGoing(false));
  };
  return { isGoing, error, run };
}
