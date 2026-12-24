import { useStyletron } from 'baseui';
import { Link } from 'react-router-dom';

/** Where this page sits: links back up to the project list. */
export function Trail({ steps }: { steps: { label: string; to?: string }[] }) {
  const [css, theme] = useStyletron();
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
