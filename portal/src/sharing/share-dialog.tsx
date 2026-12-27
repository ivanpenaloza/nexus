import { useEffect, useRef, useState } from 'react';
import { useStyletron } from 'baseui';
import { Button } from 'baseui/button';
import { Input } from 'baseui/input';
import { Modal } from 'baseui/modal';

import { useApi } from '../api/api-context';
import { Loading, Problem } from '../components/layout';
import { useShareChanges, useShares } from './hooks';
import { Icon } from './icons';
import { isSame, KIND_WORDS, linkOf, stateOf, whatTheySee } from './words';

import type { FormEvent, ReactNode } from 'react';
import type { ShareRequest } from '../api/types';
import type { Shareable } from './words';

const FOCUS_RING = { outline: '3px solid #0B5CAD', outlineOffset: '2px' };
const DANGER = '#B00020';
const COPIED_MS = 2500;
// What is removed leaves its place under the pointer to something else: the next person, or
// Copy link. A second press, a moment later, was not meant for it.
const PAUSE_MS = 600;

/** The window over what is shared: who can see it, who can open the link, and what they see. */
export function ShareDialog(props: { project: string; what: Shareable; onClose: () => void }) {
  const [css, theme] = useStyletron();
  const { email: me } = useApi();
  const { project, what, onClose } = props;
  const shares = useShares(project, true);
  const changes = useShareChanges(project);
  const { change, newLink, remove, stop } = changes;
  const [email, setEmail] = useState('');
  const [said, setSaid] = useState('');
  const [asking, setAsking] = useState<'stop' | 'new-link'>();
  const [linkToCopy, setLinkToCopy] = useState<string>();
  const removedAt = useRef(-Infinity);
  const hasJustRemoved = () => performance.now() - removedAt.current < PAUSE_MS;
  const [keepsClosed, setKeepsClosed] = useState(false); // they pressed “Only these people”

  const share = shares.data?.shares.find((one) => isSame(one, what));
  const areLinksAllowed = shares.data?.open_links ?? true;
  const isOpen = Boolean(share?.is_open && areLinksAllowed);
  const hasPeople = Boolean(share?.people.length);
  const opensOnCopy = areLinksAllowed && !isOpen && !(keepsClosed && hasPeople);
  // Until it is known who can open it, nothing is said about it and nothing can be changed.
  const isBusy = !shares.data || Object.values(changes).some((one) => one.isPending);
  const problem = shares.error ?? Object.values(changes).find((one) => one.error)?.error;
  const { sees, not } = whatTheySee({ ...what, about: share?.about ?? what.about });

  useEffect(() => {
    if (!said) return undefined;
    const timer = setTimeout(() => setSaid(''), COPIED_MS);
    return () => clearTimeout(timer);
  }, [said]);

  const act = async (action: () => Promise<unknown>) => {
    Object.values(changes).forEach((one) => one.reset());
    setAsking(undefined);
    setSaid('');
    try {
      await action();
    } catch {
      // Each change keeps its own error, which is shown below.
    }
  };
  /** Shares it as it is on the screen now. It also works when someone else has just stopped it. */
  const shareIt = (how: Pick<ShareRequest, 'email' | 'is_open'>) => {
    const { kind, id, model, view } = what;
    return changes.share.mutateAsync({ kind, id, model, view, ...how });
  };

  const send = (event: FormEvent) => {
    event.preventDefault();
    if (!email.trim() || isBusy) return;
    void act(async () => {
      await shareIt({ email: email.trim() });
      setEmail('');
    });
  };
  const letOpen = (is_open: boolean) => {
    setKeepsClosed(!is_open);
    void act(async () => {
      if (is_open) return shareIt({ is_open });
      // It says that nothing is shared, but someone else can have shared it since then.
      const now = share ?? (await shares.refetch()).data?.shares.find((one) => isSame(one, what));
      return now && change.mutateAsync({ number: now.number, is_open });
    });
  };
  /** A copied link opens for anyone, unless they have just said that it is only for the list. */
  const copy = async () => {
    if (hasJustRemoved()) return;
    await act(async () => {
      const { key } = await shareIt(areLinksAllowed ? { is_open: isOpen || opensOnCopy } : {});
      try {
        await navigator.clipboard.writeText(linkOf(key));
        setSaid('Link copied');
        setLinkToCopy(undefined);
      } catch {
        setLinkToCopy(linkOf(key)); // the browser does not let the page copy
      }
    });
  };

  const removePerson = (number: number, person: string) => {
    if (isBusy || hasJustRemoved()) return;
    void act(async () => {
      await remove.mutateAsync({ number, email: person });
      removedAt.current = performance.now();
    });
  };

  return (
    <Modal
      isOpen
      onClose={onClose}
      closeable
      autoFocus={false}
      overrides={{
        Dialog: {
          props: { 'aria-label': `Share “${what.name}”` },
          style: {
            width: 'min(560px, 94vw)',
            maxHeight: 'calc(100vh - 48px)',
            overflowY: 'auto',
            borderRadius: '24px',
            color: theme.colors.contentPrimary,
          },
        },
        Close: { component: () => null },
      }}
    >
      <div
        className={css({
          ...theme.typography.ParagraphSmall,
          display: 'flex',
          flexDirection: 'column',
          gap: '20px',
          padding: '24px',
        })}
      >
        <header className={css({ display: 'flex', gap: '12px', alignItems: 'flex-start' })}>
          <div className={css({ flex: 1, minWidth: 0 })}>
            <h2
              className={css({
                ...theme.typography.HeadingXSmall,
                margin: 0,
                overflowWrap: 'anywhere',
              })}
            >
              Share “{what.name}”
            </h2>
            <span className={css({ color: theme.colors.contentSecondary })}>
              {KIND_WORDS[what.kind]}
            </span>
          </div>
          <Button
            kind="tertiary"
            size="compact"
            shape="circle"
            aria-label="Close"
            onClick={onClose}
          >
            <Icon name="close" size={20} />
          </Button>
        </header>

        <form onSubmit={send} noValidate>
          <Label for="share-email">Share with a person</Label>
          <div className={css({ display: 'flex', gap: '8px' })}>
            <Input
              id="share-email"
              type="email"
              value={email}
              onChange={(event) => setEmail(event.currentTarget.value)}
              placeholder="Their email"
              autoComplete="off"
              autoFocus
            />
            <Button
              type="submit"
              isLoading={changes.share.isPending && Boolean(changes.share.variables?.email)}
              disabled={isBusy || !email.trim()}
            >
              Send
            </Button>
          </div>
        </form>

        <ul
          aria-label="Who can see it"
          className={css({
            display: 'flex',
            flexDirection: 'column',
            gap: '10px',
            listStyle: 'none',
            margin: 0,
            padding: 0,
          })}
        >
          <Person email={`${me} (you)`} state="Owner" isMe />
          {share?.people.map((person) => (
            <Person key={person.email} email={person.email} state={stateOf(person)}>
              <Button
                kind="tertiary"
                size="mini"
                aria-label={`Remove ${person.email}`}
                onClick={() => removePerson(share.number, person.email)}
              >
                Remove
              </Button>
            </Person>
          ))}
        </ul>

        {share?.is_behind && (
          <Box>
            <span className={css({ flex: 1 })}>
              You changed this comparison after sharing it. They still see it as it was.
            </span>
            <Button
              size="mini"
              onClick={() =>
                void act(() => change.mutateAsync({ number: share.number, is_updated: true }))
              }
            >
              Share the changes
            </Button>
          </Box>
        )}

        {shares.isPending && <Loading />}
        {shares.data && (
          <div>
            <Label id="share-link">Who can open the link</Label>
            {areLinksAllowed && (
              <div
                role="radiogroup"
                aria-labelledby="share-link"
                className={css({ display: 'flex', flexWrap: 'wrap', gap: '8px' })}
              >
                <Choice isOn={!isOpen} isDisabled={isBusy} onPick={() => letOpen(false)}>
                  Only these people
                </Choice>
                <Choice isOn={isOpen} isDisabled={isBusy} onPick={() => letOpen(true)}>
                  Anyone with the link
                </Choice>
              </div>
            )}
            <p className={css({ margin: '8px 0 0', color: theme.colors.contentSecondary })}>
              {whoOpensTheLink({ isOpen, hasPeople, opensOnCopy })}{' '}
              {share && asking !== 'new-link' && (
                <TextButton onPress={() => setAsking('new-link')}>Make a new link</TextButton>
              )}
            </p>
            {share && asking === 'new-link' && (
              <Question
                ask="The link you have sent stops working. The people above find the new one in “Shared with me”."
                yes="Make a new link"
                no="Keep this one"
                onYes={() =>
                  void act(async () => {
                    await newLink.mutateAsync(share.number);
                    setLinkToCopy(undefined);
                    setSaid('New link made');
                  })
                }
                onNo={() => setAsking(undefined)}
              />
            )}
          </div>
        )}

        <Box>
          <Icon name="eye" size={20} />
          <span className={css({ flex: 1, color: theme.colors.contentSecondary })}>
            <strong className={css({ color: theme.colors.contentPrimary, fontWeight: 600 })}>
              {sees}
            </strong>
            <br />
            {not} View only.
          </span>
        </Box>

        {problem ? <Problem error={problem} /> : null}
        {!shares.data && shares.error && (
          <span>
            <Button kind="secondary" size="compact" onClick={() => void shares.refetch()}>
              Try again
            </Button>
          </span>
        )}
        {linkToCopy && (
          <div>
            <Label for="share-address">Copy this link</Label>
            <LinkToCopy address={linkToCopy} />
          </div>
        )}

        {/* The button says it too, but only who sees it would know. */}
        <span role="status" className={css({ position: 'absolute', left: '-10000px' })}>
          {said}
        </span>
        {share && asking === 'stop' ? (
          <Question
            ask="Nobody will be able to open it any more, and its link stops working."
            yes="Stop sharing"
            no="Keep sharing"
            onYes={() =>
              void act(async () => {
                await stop.mutateAsync(share.number);
                removedAt.current = performance.now();
                setLinkToCopy(undefined);
                setKeepsClosed(false);
              })
            }
            onNo={() => setAsking(undefined)}
          />
        ) : (
          <footer
            className={css({
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              gap: '8px',
            })}
          >
            <Button
              kind="secondary"
              onClick={() => void copy()}
              disabled={isBusy || (!areLinksAllowed && !hasPeople)}
              startEnhancer={<Icon name="link" />}
            >
              {said || 'Copy link'}
            </Button>
            {share && (
              <Button
                kind="tertiary"
                onClick={() => setAsking('stop')}
                overrides={{ BaseButton: { style: { color: DANGER } } }}
              >
                Stop sharing
              </Button>
            )}
            <span className={css({ marginLeft: 'auto' })}>
              <Button onClick={onClose}>Done</Button>
            </span>
          </footer>
        )}
      </div>
    </Modal>
  );
}

function whoOpensTheLink(link: {
  isOpen: boolean;
  hasPeople: boolean;
  opensOnCopy: boolean;
}): string {
  if (link.isOpen) return 'Anyone who has the link can open it, without an account.';
  const now = link.hasPeople
    ? 'Only the people above and those of this project can open it, after they log in.'
    : 'Only the people of this project can open it.';
  if (link.opensOnCopy) return `${now} “Copy link” lets anyone who has the link open it.`;
  return link.hasPeople ? now : `${now} Add a person first.`;
}

function Label(props: { id?: string; for?: string; children: ReactNode }) {
  const [css, theme] = useStyletron();
  const className = css({
    ...theme.typography.LabelSmall,
    display: 'block',
    marginBottom: '8px',
  });
  return props.for ? (
    <label htmlFor={props.for} className={className}>
      {props.children}
    </label>
  ) : (
    <span id={props.id} className={className}>
      {props.children}
    </span>
  );
}

function Person(props: { email: string; state: string; isMe?: boolean; children?: ReactNode }) {
  const [css, theme] = useStyletron();
  return (
    <li className={css({ display: 'flex', alignItems: 'center', gap: '12px' })}>
      <span
        aria-hidden
        className={css({
          ...theme.typography.LabelSmall,
          flex: 'none',
          width: '36px',
          height: '36px',
          borderRadius: '50%',
          display: 'grid',
          placeItems: 'center',
          backgroundColor: props.isMe ? '#A0D6E2' : theme.colors.backgroundTertiary,
        })}
      >
        {props.email[0].toUpperCase()}
      </span>
      <span className={css({ flex: 1, minWidth: 0, overflowWrap: 'anywhere' })}>
        <span className={css({ ...theme.typography.LabelSmall, display: 'block' })}>
          {props.email}
        </span>
        <span className={css({ color: theme.colors.contentSecondary })}>{props.state}</span>
      </span>
      {props.children}
    </li>
  );
}

function Choice(props: {
  isOn: boolean;
  isDisabled: boolean;
  onPick: () => void;
  children: ReactNode;
}) {
  const [css, theme] = useStyletron();
  return (
    <button
      type="button"
      role="radio"
      aria-checked={props.isOn}
      disabled={props.isDisabled}
      onClick={props.onPick}
      className={css({
        ...theme.typography.LabelSmall,
        flex: '1 1 180px',
        minHeight: '44px',
        padding: '0 16px',
        borderWidth: 0,
        borderRadius: '999px',
        cursor: 'pointer',
        color: props.isOn ? theme.colors.buttonPrimaryText : theme.colors.contentPrimary,
        backgroundColor: props.isOn
          ? theme.colors.buttonPrimaryFill
          : theme.colors.backgroundPrimary,
        boxShadow: props.isOn ? 'none' : 'inset 0 0 0 1px #BCD2D9',
        ':hover': props.isOn ? {} : { backgroundColor: theme.colors.backgroundSecondary },
        ':focus-visible': FOCUS_RING,
      })}
    >
      {props.children}
    </button>
  );
}

function Box({ children }: { children: ReactNode }) {
  const [css, theme] = useStyletron();
  return (
    <div
      className={css({
        display: 'flex',
        alignItems: 'flex-start',
        gap: '12px',
        padding: '12px 16px',
        borderRadius: '12px',
        backgroundColor: theme.colors.backgroundSecondary,
      })}
    >
      {children}
    </div>
  );
}

function TextButton({ onPress, children }: { onPress: () => void; children: ReactNode }) {
  const [css, theme] = useStyletron();
  return (
    <button
      type="button"
      onClick={onPress}
      className={css({
        padding: 0,
        borderWidth: 0,
        cursor: 'pointer',
        fontFamily: 'inherit',
        fontSize: 'inherit',
        fontWeight: 600,
        color: theme.colors.linkText,
        backgroundColor: 'transparent',
        textDecoration: 'underline',
        textUnderlineOffset: '3px',
        ':focus-visible': FOCUS_RING,
      })}
    >
      {children}
    </button>
  );
}

/** Asked in the same place, before something that cannot be undone. */
function Question(props: {
  ask: string;
  yes: string;
  no: string;
  onYes: () => void;
  onNo: () => void;
}) {
  const [css] = useStyletron();
  return (
    <div role="group" aria-label={props.yes} className={css({ marginTop: '4px' })}>
      <p className={css({ margin: '0 0 10px' })}>{props.ask}</p>
      <div className={css({ display: 'flex', gap: '8px' })}>
        <Button
          size="compact"
          onClick={props.onYes}
          autoFocus
          overrides={{
            BaseButton: {
              style: { backgroundColor: DANGER, ':hover': { backgroundColor: '#8C001A' } },
            },
          }}
        >
          {props.yes}
        </Button>
        <Button size="compact" kind="tertiary" onClick={props.onNo}>
          {props.no}
        </Button>
      </div>
    </div>
  );
}

function LinkToCopy({ address }: { address: string }) {
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, [address]);
  return <Input id="share-address" inputRef={input} value={address} readOnly />;
}
