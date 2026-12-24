import { useStyletron } from 'baseui';

/** One colour of a map with what it means. */
export function LegendItem(props: {
  background: string;
  label: string;
  /** For dots instead of areas. */
  isRound?: boolean;
}) {
  const [css] = useStyletron();
  const { background, label, isRound } = props;
  return (
    <span className={css({ display: 'inline-flex', alignItems: 'center', gap: '6px' })}>
      <span
        className={css({
          width: isRound ? '14px' : '22px',
          height: '14px',
          borderRadius: isRound ? '50%' : '3px',
          background,
          boxShadow: 'inset 0 0 0 1px rgba(0, 55, 70, .25)',
        })}
      />
      {label}
    </span>
  );
}
