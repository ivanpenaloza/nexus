import { useStyletron } from 'baseui';

import type { Pipeline } from '../types';

/** Marks a pipeline that someone should look at. */
export function PersonTag({ pipeline }: { pipeline: Pipeline }) {
  const [css] = useStyletron();
  if (!pipeline.needs_person) return null;
  return (
    <span
      title={pipeline.needs_person}
      className={css({
        padding: '0 9px',
        borderRadius: '99px',
        backgroundColor: '#FDF3DC',
        color: '#6B4700',
        fontSize: '13px',
        lineHeight: '18px',
        fontWeight: 600,
      })}
    >
      Needs a person
    </span>
  );
}
