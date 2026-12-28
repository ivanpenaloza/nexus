import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { useApi } from '../api/api-context';

import type { QueryClient } from '@tanstack/react-query';
import type {
  AssistantState,
  Chat,
  ChatWithMessages,
  Ideas,
  Message,
  Place,
  Proposal,
} from './types';

const STATE = ['assistant'];
const CHATS = ['assistant', 'chats'];
const SECONDS_TO_LOOK_AGAIN = 20;
const chatKey = (id: number) => ['assistant', 'chat', id];

/**
 * Whether the assistant works here, and where this person left its symbol. If Nexus could not say,
 * or it is not connected now, it looks again by itself: the symbol never stays lost until the page
 * is opened again.
 */
export function useAssistantState() {
  const { api } = useApi();
  return useQuery({
    queryKey: STATE,
    queryFn: () => api.get<AssistantState>('/assistant'),
    staleTime: Infinity,
    refetchInterval: ({ state }) => !state.data?.connected && SECONDS_TO_LOOK_AGAIN * 1000,
  });
}

/** What the person could ask on the screen they have open. It changes with the screen. */
export function useIdeas(where: { path: string; search: string }, enabled: boolean) {
  const { api } = useApi();
  const query = new URLSearchParams(where).toString();
  return useQuery({
    queryKey: ['assistant', 'ideas', query],
    queryFn: () => api.get<Ideas>(`/assistant/ideas?${query}`),
    enabled,
    retry: false, // the chat works without them
  });
}

/** Saves where the symbol is. It is there again after signing in, on any computer. */
export function useSavePlace() {
  const { api } = useApi();
  const client = useQueryClient();
  return useMutation({
    mutationFn: (place: Place) => api.send<Place>('PUT', '/assistant/place', place),
    onMutate: (place) =>
      client.setQueryData<AssistantState>(STATE, (now) => now && { ...now, place }),
  });
}

export function useChats(enabled: boolean) {
  const { api } = useApi();
  return useQuery({
    queryKey: CHATS,
    queryFn: () => api.get<Chat[]>('/assistant/chats'),
    enabled,
  });
}

export function useChat(id: number | undefined) {
  const { api } = useApi();
  return useQuery({
    queryKey: chatKey(id ?? 0),
    queryFn: () => api.get<ChatWithMessages>(`/assistant/chats/${id}`),
    enabled: id !== undefined,
    // Its answers are added as they end, so what is here is already the newest.
    staleTime: Infinity,
  });
}

export function useRenameChat() {
  const { api } = useApi();
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, title }: { id: number; title: string }) =>
      api.send<Chat>('PATCH', `/assistant/chats/${id}`, { title }),
    onSuccess: (chat) => keepChat(client, chat),
  });
}

export function useDeleteChat() {
  const { api } = useApi();
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => api.send<void>('DELETE', `/assistant/chats/${id}`),
    onSuccess: (_, id) => {
      client.setQueryData<Chat[]>(CHATS, (all) => all?.filter((chat) => chat.id !== id));
      client.removeQueries({ queryKey: chatKey(id) });
    },
  });
}

/** Confirms or cancels a change. After a change, every screen reads its content again. */
export function useDecide(chat: number | undefined) {
  const { api } = useApi();
  const client = useQueryClient();
  const reread = () => client.invalidateQueries({ queryKey: chatKey(chat ?? 0) });
  return useMutation({
    mutationFn: ({ id, does }: { id: number; does: 'confirm' | 'cancel' }) =>
      api.send<Proposal>('POST', `/assistant/proposals/${id}/${does}`),
    onSuccess: (proposal) => {
      client.setQueryData<ChatWithMessages>(
        chatKey(chat ?? 0),
        (now) =>
          now && {
            ...now,
            messages: now.messages.map((message) => ({
              ...message,
              cards: message.cards.map((card) =>
                card.kind === 'proposal' && card.proposal.id === proposal.id
                  ? { ...card, proposal }
                  : card
              ),
            })),
          }
      );
      if (proposal.state === 'confirmed') {
        void client.invalidateQueries({ predicate: ({ queryKey }) => queryKey[0] !== STATE[0] });
      }
    },
    onError: reread, // it was decided in another window, or its time ended
  });
}

/** Puts a chat first in the list, with its newest title. */
export function keepChat(client: QueryClient, chat: Chat) {
  client.setQueryData<Chat[]>(
    CHATS,
    (all) => all && [chat, ...all.filter((other) => other.id !== chat.id)].sort(byUse)
  );
  client.setQueryData<ChatWithMessages>(chatKey(chat.id), (now) => now && { ...now, ...chat });
}

const byUse = (a: Chat, b: Chat) => Date.parse(b.used_at) - Date.parse(a.used_at);

/** Adds a question and its answer to a chat that has been read. */
export function keepMessages(client: QueryClient, chat: Chat, messages: Message[]) {
  client.setQueryData<ChatWithMessages>(chatKey(chat.id), (now) => ({
    ...chat,
    messages: [
      ...(now?.messages ?? []).filter((old) => messages.every((one) => one.id !== old.id)),
      ...messages,
    ],
  }));
}

/** One question less for today. */
export function countQuestion(client: QueryClient) {
  client.setQueryData<AssistantState>(
    STATE,
    (now) => now && { ...now, questions_left: Math.max(0, now.questions_left - 1) }
  );
}

export function refreshChat(client: QueryClient, id: number) {
  void client.invalidateQueries({ queryKey: chatKey(id) });
}
