import { useStyletron } from 'baseui';
import { Link } from 'react-router-dom';

import { useCanOpen } from '../sharing/open-share';

import type { ReactNode } from 'react';

/** A link inside the portal that looks like one. In a share, only text if it leads out of it. */
export function TextLink(props: { to: string; children: ReactNode }) {
  const [css, theme] = useStyletron();
  const canOpen = useCanOpen();
  if (!canOpen(props.to)) return <>{props.children}</>;
  return (
    <Link
      to={props.to}
      className={css({
        color: theme.colors.linkText,
        fontWeight: 600,
        textDecoration: 'underline',
        textUnderlineOffset: '3px',
        ':hover': { color: theme.colors.linkHover },
      })}
    >
      {props.children}
    </Link>
  );
}
