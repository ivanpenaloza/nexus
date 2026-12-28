import { useStyletron } from 'baseui';
import { Link } from 'react-router-dom';

import { INK } from '../parts';
import { controlPath } from '../paths';
import { NEXUS_PALETTE } from '../../theme/nexus-theme';
import { focusRing } from './styles';

import type { Pipeline } from '../types';

/** Opens the form that starts a run. Only a new file starts the pipeline that cleans files. */
export function StartLink({ pipeline }: { pipeline: Pipeline }) {
  const [css] = useStyletron();
  if (pipeline.starts_with === 'file') return null;
  return (
    <Link
      to={controlPath(pipeline.project, pipeline.key, { do: 'start' })}
      aria-label={`Start ${pipeline.name}`}
      className={css({
        display: 'inline-flex',
        alignItems: 'center',
        height: '42px',
        padding: '0 17px',
        border: '1px solid #A9C6CE',
        borderRadius: '999px',
        backgroundColor: '#FFFFFF',
        color: INK.strong,
        fontSize: '15px',
        fontWeight: 600,
        textDecoration: 'none',
        ':hover': { backgroundColor: NEXUS_PALETTE.teal50 },
        ':focus-visible': focusRing,
      })}
    >
      Start
    </Link>
  );
}
