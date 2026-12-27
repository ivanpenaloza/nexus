import { useStyletron } from 'baseui';
import { Link, useLocation } from 'react-router-dom';

import { pathOf, useOpenShare } from '../sharing/open-share';

type Step = { label: string; to?: string };

/** In a share the way up ends at what was shared, and nothing above it is named. */
function useSteps(steps: Step[]): Step[] {
  const share = useOpenShare();
  const { pathname } = useLocation();
  if (!share) return steps;
  const inside = steps.filter(({ to }) => to === undefined || share.canOpen(to));
  const root = pathOf(share.home);
  const isRootThere = pathname === root || inside.some(({ to }) => to && pathOf(to) === root);
  return isRootThere ? inside : [{ label: share.name, to: share.home }, ...inside];
}

/** Where this page sits: links back up to the project list. */
export function Trail(props: { steps: Step[] }) {
  const [css, theme] = useStyletron();
  const steps = useSteps(props.steps);
  if (steps.length < 2) return null;
  return (
    <nav aria-label="Breadcrumb" className={css({ marginBottom: theme.sizing.scale600 })}>
      <ol
        className={css({
          display: 'flex',
          flexWrap: 'wrap',
          gap: theme.sizing.scale300,
          listStyle: 'none',
          margin: 0,
          padding: 0,
          ...theme.typography.LabelSmall,
          color: theme.colors.contentSecondary,
        })}
      >
        {steps.map((step, index) => (
          <li key={step.label} className={css({ display: 'flex', gap: theme.sizing.scale300 })}>
            {index > 0 && <span aria-hidden>/</span>}
            {step.to ? (
              <Link to={step.to} className={css({ color: theme.colors.linkText })}>
                {step.label}
              </Link>
            ) : (
              <span aria-current="page">{step.label}</span>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}
