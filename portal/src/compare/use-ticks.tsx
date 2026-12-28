import { useState } from 'react';
import { Button } from 'baseui/button';
import { Checkbox } from 'baseui/checkbox';
import { useNavigate } from 'react-router-dom';

import type { ReactNode } from 'react';
import type { Evaluation } from '../api/types';
import type { Column } from '../components/data-table';

/** Ticks for a list of evaluations, and the button that compares the ones ticked. */
export function useTicks(project: string): { column: Column<Evaluation>; button: ReactNode } {
  const navigate = useNavigate();
  const [ticked, setTicked] = useState<number[]>([]);
  const toggle = (id: number) =>
    setTicked((ids) => (ids.includes(id) ? ids.filter((i) => i !== id) : [...ids, id]));

  return {
    column: {
      header: 'Compare',
      narrow: true,
      cell: (e) => (
        <Checkbox
          checked={ticked.includes(e.id)}
          disabled={e.status !== 'succeeded'}
          onChange={() => toggle(e.id)}
          aria-label={`Compare ${e.name}${e.version ? ` (v${e.version})` : ''}`}
        />
      ),
    },
    button: (
      <Button
        kind="secondary"
        disabled={ticked.length < 2}
        onClick={() => navigate(`/p/${project}/compare?ids=${ticked.join(',')}`)}
      >
        {ticked.length < 2 ? 'Tick two or more to compare' : `Compare ${ticked.length}`}
      </Button>
    ),
  };
}
