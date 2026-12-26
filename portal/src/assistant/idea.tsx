import { useStyletron } from 'baseui';

/** Something the person can say by pressing it. */
export function Idea({ text, onPress }: { text: string; onPress: () => void }) {
  const [css, theme] = useStyletron();
  return (
    <button
      type="button"
      onClick={onPress}
      className={css({
        minHeight: '44px',
        padding: '10px 16px',
        border: '1px solid #C4D9DF',
        borderRadius: '14px',
        backgroundColor: theme.colors.backgroundPrimary,
        fontFamily: 'inherit',
        fontSize: '15px',
        lineHeight: 1.35,
        textAlign: 'left',
        color: 'inherit',
        cursor: 'pointer',
        ':hover': { backgroundColor: theme.colors.backgroundSecondary },
        ':focus-visible': { outline: '3px solid #0B5CAD', outlineOffset: '2px' },
      })}
    >
      {text}
    </button>
  );
}
