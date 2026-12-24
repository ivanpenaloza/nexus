import { useStyletron } from 'baseui';
import { Link } from 'react-router-dom';

import type { ReactNode } from 'react';

/** A link inside the portal that looks like one. */
export function TextLink(props: { to: string; children: ReactNode }) {
  const [css, theme] = useStyletron();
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
