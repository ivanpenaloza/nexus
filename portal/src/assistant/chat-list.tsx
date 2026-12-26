import { useState } from 'react';
import { useStyletron } from 'baseui';
import { Button } from 'baseui/button';

import { Loading, Problem } from '../components/layout';
import { useDeleteChat, useRenameChat } from './hooks';
import { IconButton } from './icon-button';
import { RISES } from './motion';

import type { StyleObject } from 'styletron-react';
import type { Chat } from './types';

const FLOATING: StyleObject = {
  position: 'absolute',
  zIndex: 3,
  left: '8px',
  right: '8px',
  boxSizing: 'border-box',
  borderRadius: '16px',
  backgroundColor: '#fff',
  boxShadow: '0 8px 28px rgba(0, 30, 34, .26), 0 0 0 1px #DAE9EE',
};
const ROW: StyleObject = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: '12px',
  flex: '1 1 0',
  minWidth: 0,
  minHeight: '44px',
  padding: '0 12px',
  border: 0,
  borderRadius: '10px',
  fontFamily: 'inherit',
  fontSize: '15px',
  textAlign: 'left',
  color: 'inherit',
  cursor: 'pointer',
  ':focus-visible': { outline: '3px solid #0B5CAD', outlineOffset: '-2px' },
};
const NAME: StyleObject = {
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  minWidth: 0,
};

/** A chat gets its name from its first question. */
export const nameOf = (chat: Chat | undefined): string => chat?.title || 'New chat';

/** When a chat was last used: "Today", "Yesterday" or a day. */
export function lastUsed(iso: string, now = new Date()): string {
  const day = new Date(iso);
  const start = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const days = Math.round((start(now).getTime() - start(day).getTime()) / 86_400_000);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Yesterday';
  return day.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

/** The chats of the person, under the title of the open one. */
export function ChatList(props: {
  chats: Chat[] | undefined;
  error: unknown;
  most: number;
  openId: number | undefined;
  onOpen: (id: number) => void;
  onDeleted: (id: number) => void;
}) {
  const [css, theme] = useStyletron();
  const { chats, most, openId } = props;
  const [editing, setEditing] = useState<{ id: number; does: 'rename' | 'delete' }>();
  const [title, setTitle] = useState('');
  const rename = useRenameChat();
  const remove = useDeleteChat();
  const done = () => setEditing(undefined);

  return (
    <div className={css({ ...FLOATING, top: '60px', padding: '8px', ...RISES })}>
      <div
        className={css({
          padding: '6px 12px',
          fontSize: '14px',
          color: theme.colors.contentSecondary,
        })}
      >
        {chats ? `${chats.length} of ${most} chats` : 'Your chats'}
      </div>
      {!chats && (props.error ? <Problem error={props.error} /> : <Loading />)}
      <ul
        className={css({
          margin: 0,
          padding: 0,
          listStyle: 'none',
          maxHeight: '460px',
          overflowY: 'auto',
        })}
      >
        {chats?.map((chat) => {
          const does = editing?.id === chat.id ? editing.does : undefined;
          return (
            <li key={chat.id} className={css({ display: 'flex', alignItems: 'center' })}>
              {does === 'rename' ? (
                <form
                  className={css({ display: 'flex', flex: '1 1 0', gap: '6px', padding: '4px' })}
                  onSubmit={(event) => {
                    event.preventDefault();
                    if (title.trim()) {
                      rename.mutate({ id: chat.id, title: title.trim() }, { onSuccess: done });
                    }
                  }}
                >
                  <input
                    autoFocus
                    aria-label="Name of the chat"
                    value={title}
                    maxLength={80}
                    onChange={(event) => setTitle(event.target.value)}
                    className={css({
                      flex: '1 1 0',
                      minWidth: 0,
                      height: '40px',
                      padding: '0 12px',
                      border: '1.5px solid #A9C6CE',
                      borderRadius: '10px',
                      fontFamily: 'inherit',
                      fontSize: '15px',
                    })}
                  />
                  <Button type="submit" size="compact" isLoading={rename.isPending}>
                    Save
                  </Button>
                </form>
              ) : does === 'delete' ? (
                <div
                  className={css({
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    flex: '1 1 0',
                    minWidth: 0,
                    padding: '4px 4px 4px 12px',
                    borderRadius: '10px',
                    backgroundColor: '#FCE8EE',
                  })}
                >
                  <span className={css({ ...NAME, flex: '1 1 0' })}>Delete “{nameOf(chat)}”?</span>
                  <Button
                    size="compact"
                    autoFocus
                    isLoading={remove.isPending}
                    onClick={() =>
                      remove.mutate(chat.id, {
                        onSuccess: () => {
                          done();
                          props.onDeleted(chat.id);
                        },
                      })
                    }
                  >
                    Delete
                  </Button>
                  <Button size="compact" kind="tertiary" onClick={done}>
                    Keep
                  </Button>
                </div>
              ) : (
                <>
                  <button
                    type="button"
                    aria-current={chat.id === openId || undefined}
                    onClick={() => props.onOpen(chat.id)}
                    className={css({
                      ...ROW,
                      backgroundColor:
                        chat.id === openId ? theme.colors.backgroundTertiary : 'transparent',
                      ':hover': { backgroundColor: theme.colors.backgroundSecondary },
                    })}
                  >
                    <span className={css(NAME)}>{nameOf(chat)}</span>
                    <When chat={chat} />
                  </button>
                  <IconButton
                    icon="rename"
                    name={`Rename ${nameOf(chat)}`}
                    onPress={() => {
                      setTitle(chat.title);
                      setEditing({ id: chat.id, does: 'rename' });
                    }}
                  />
                  <IconButton
                    icon="remove"
                    name={`Delete ${nameOf(chat)}`}
                    onPress={() => setEditing({ id: chat.id, does: 'delete' })}
                  />
                </>
              )}
            </li>
          );
        })}
      </ul>
      {rename.error || remove.error ? <Problem error={rename.error ?? remove.error} /> : null}
    </div>
  );
}

function When({ chat }: { chat: Chat }) {
  const [css, theme] = useStyletron();
  return (
    <span className={css({ flex: 'none', fontSize: '14px', color: theme.colors.contentSecondary })}>
      {lastUsed(chat.used_at)}
    </span>
  );
}

/** There is no room for one more: the person says which chat can go. The oldest is first. */
export function ChooseChat(props: {
  chats: Chat[];
  most: number;
  onDeleted: (id: number) => void;
  onKeep: () => void;
}) {
  const [css] = useStyletron();
  const oldestFirst = [...props.chats].reverse();
  const [chosen, setChosen] = useState<number>();
  const remove = useDeleteChat();
  return (
    <section
      aria-label="Choose a chat to delete"
      className={css({
        ...FLOATING,
        bottom: '84px',
        padding: '16px',
        display: 'grid',
        gap: '12px',
        ...RISES,
      })}
    >
      <div className={css({ fontWeight: 600 })}>You have {props.most} chats. Which one can go?</div>
      <div
        role="radiogroup"
        aria-label="Chats"
        className={css({ display: 'grid', maxHeight: '236px', overflowY: 'auto' })}
      >
        {oldestFirst.map((chat) => (
          <label
            key={chat.id}
            className={css({
              ...ROW,
              boxSizing: 'border-box',
              backgroundColor: chat.id === chosen ? '#FCE8EE' : 'transparent',
            })}
          >
            <input
              type="radio"
              name="chat-to-delete"
              checked={chat.id === chosen}
              onChange={() => setChosen(chat.id)}
              className={css({ margin: 0, accentColor: '#003746' })}
            />
            <span className={css({ ...NAME, flex: '1 1 0' })}>{nameOf(chat)}</span>
            <When chat={chat} />
          </label>
        ))}
      </div>
      {remove.error ? <Problem error={remove.error} /> : null}
      <div className={css({ display: 'flex', flexWrap: 'wrap', gap: '8px' })}>
        <Button
          size="compact"
          disabled={chosen === undefined}
          isLoading={remove.isPending}
          onClick={() =>
            chosen !== undefined &&
            remove.mutate(chosen, { onSuccess: () => props.onDeleted(chosen) })
          }
        >
          Delete and start a new chat
        </Button>
        <Button size="compact" kind="secondary" onClick={props.onKeep}>
          Keep all
        </Button>
      </div>
    </section>
  );
}
