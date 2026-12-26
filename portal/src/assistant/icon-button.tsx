import { useStyletron } from 'baseui';

import { NEXUS_PALETTE } from '../theme/nexus-theme';
import { Icon } from './icons';

import type { ComponentProps } from 'react';

/** A round button with only a picture. Its name is read aloud and shown on hover. */
export function IconButton(props: {
  icon: ComponentProps<typeof Icon>['name'];
  name: string;
  onPress?: () => void;
  isSubmit?: boolean;
  isDisabled?: boolean;
  isPressed?: boolean;
  /** Filled, for what most people press next. */
  isMain?: boolean;
  colour?: string;
}) {
  const [css] = useStyletron();
  const { isMain, isDisabled } = props;
  return (
    <button
      type={props.isSubmit ? 'submit' : 'button'}
      aria-label={props.name}
      aria-pressed={props.isPressed}
      title={props.name}
      disabled={isDisabled}
      onClick={props.onPress}
      className={css({
        flex: 'none',
        width: '44px',
        height: '44px',
        padding: 0,
        border: 0,
        borderRadius: '50%',
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        cursor: isDisabled ? 'default' : 'pointer',
        color: isMain ? '#fff' : isDisabled ? '#6E858D' : (props.colour ?? NEXUS_PALETTE.teal800),
        backgroundColor: isMain ? (isDisabled ? '#6E858D' : NEXUS_PALETTE.teal800) : 'transparent',
        ':hover': isDisabled
          ? {}
          : { backgroundColor: isMain ? NEXUS_PALETTE.teal700 : NEXUS_PALETTE.teal100 },
        ':focus-visible': { outline: '3px solid #0B5CAD', outlineOffset: '2px' },
      })}
    >
      <Icon name={props.icon} />
    </button>
  );
}
