import { useStyletron } from 'baseui';
import { Notification } from 'baseui/notification';
import { Spinner } from 'baseui/spinner';
import { HeadingMedium, HeadingXSmall, ParagraphMedium, ParagraphSmall } from 'baseui/typography';

import { ApiError } from '../api/client';

import type { ReactNode } from 'react';

/** Title of a page, an optional sentence under it, and its main actions on the right. */
export function PageHeader(props: { title: string; lead?: ReactNode; actions?: ReactNode }) {
  const [css, theme] = useStyletron();
  return (
    <div
      className={css({
        display: 'flex',
        alignItems: 'flex-start',
        justifyContent: 'space-between',
        gap: theme.sizing.scale600,
        flexWrap: 'wrap',
        marginBottom: theme.sizing.scale700,
      })}
    >
      <div className={css({ maxWidth: '70ch' })}>
        <HeadingMedium as="h1" margin={0}>
          {props.title}
        </HeadingMedium>
        {props.lead && (
          <ParagraphMedium marginTop="scale200" marginBottom={0} color="contentSecondary">
            {props.lead}
          </ParagraphMedium>
        )}
      </div>
      {props.actions && (
        <div
          className={css({
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            gap: theme.sizing.scale300,
          })}
        >
          {props.actions}
        </div>
      )}
    </div>
  );
}

/** A titled block of a page. */
export function Section(props: {
  title: string;
  lead?: ReactNode;
  /** A button beside the title. */
  action?: ReactNode;
  children: ReactNode;
}) {
  const [css, theme] = useStyletron();
  return (
    <section className={css({ marginTop: theme.sizing.scale900 })}>
      <div
        className={css({
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: theme.sizing.scale500,
          marginBottom: theme.sizing.scale200,
        })}
      >
        <HeadingXSmall as="h2" margin={0}>
          {props.title}
        </HeadingXSmall>
        {props.action}
      </div>
      {props.lead && (
        <ParagraphSmall marginTop={0} marginBottom="scale500" color="contentSecondary">
          {props.lead}
        </ParagraphSmall>
      )}
      {props.children}
    </section>
  );
}

/** A white rounded surface. */
export function Panel(props: { children: ReactNode; padded?: boolean }) {
  const [css, theme] = useStyletron();
  return (
    <div
      data-panel // on paper it is not cut between two pages
      className={css({
        backgroundColor: theme.colors.backgroundPrimary,
        border: `1px solid ${theme.colors.borderOpaque}`,
        borderRadius: theme.borders.radius400,
        padding: props.padded === false ? 0 : theme.sizing.scale700,
        overflow: 'hidden',
      })}
    >
      {props.children}
    </div>
  );
}

/** Shown where a list would be when it has nothing yet: what it is, and what to do. */
export function EmptyState(props: { title: string; children: ReactNode; action?: ReactNode }) {
  const [css, theme] = useStyletron();
  return (
    <div
      className={css({
        textAlign: 'center',
        padding: `${theme.sizing.scale1200} ${theme.sizing.scale700}`,
        border: `1px dashed ${theme.colors.borderOpaque}`,
        borderRadius: theme.borders.radius400,
        backgroundColor: theme.colors.backgroundSecondary,
      })}
    >
      <HeadingXSmall as="h3" margin={0}>
        {props.title}
      </HeadingXSmall>
      <ParagraphMedium
        color="contentSecondary"
        marginTop="scale300"
        marginBottom={props.action ? 'scale600' : 0}
        className={css({ maxWidth: '60ch', marginLeft: 'auto', marginRight: 'auto' })}
      >
        {props.children}
      </ParagraphMedium>
      {props.action}
    </div>
  );
}

export function Loading() {
  const [css, theme] = useStyletron();
  return (
    <div
      role="status"
      aria-label="Loading"
      className={css({
        display: 'flex',
        justifyContent: 'center',
        padding: theme.sizing.scale1200,
      })}
    >
      <Spinner $size="32px" />
    </div>
  );
}

export function Problem({ error }: { error: unknown }) {
  const message =
    error instanceof ApiError ? error.message : 'Something went wrong. Try again in a moment.';
  return (
    <Notification
      kind="negative"
      overrides={{ Body: { style: { width: 'auto' }, props: { role: 'alert' } } }}
    >
      {message}
    </Notification>
  );
}

/**
 * Renders a query: a spinner while it loads, the problem if it failed, else its data.
 */
export function Loaded<T>(props: {
  query: { data: T | undefined; error: unknown; isPending: boolean };
  children: (data: T) => ReactNode;
}) {
  if (props.query.data !== undefined) return <>{props.children(props.query.data)}</>;
  if (props.query.isPending) return <Loading />;
  return <Problem error={props.query.error} />;
}
