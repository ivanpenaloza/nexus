import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { useApi } from '../api/api-context';
import { ApiError } from '../api/client';

import type { ReceivedShare, Share, ShareRequest, Shares } from '../api/types';

/** Everything that is shared of a project. Only its owners can ask. */
export function useShares(project: string, isOwner: boolean) {
  const { api } = useApi();
  return useQuery({
    queryKey: ['projects', project, 'shares'],
    queryFn: () => api.get<Shares>(`/projects/${project}/shares`),
    enabled: isOwner,
    // Another owner, or this one in another tab, can change it at any moment.
    refetchOnWindowFocus: true,
  });
}

/** Sharing a thing, and every change to what is already shared. */
export function useShareChanges(project: string) {
  const { api } = useApi();
  const client = useQueryClient();
  const path = `/projects/${project}/shares`;
  const key = ['projects', project, 'shares'];
  const keep = (change: (shares: Share[]) => Share[]) => {
    client.setQueryData<Shares>(key, (now) => now && { ...now, shares: change(now.shares) });
    void client.invalidateQueries({ queryKey: ['projects', project, 'activity'], exact: true });
  };
  const onSuccess = (share: Share) =>
    keep((shares) =>
      shares.some((one) => one.number === share.number)
        ? shares.map((one) => (one.number === share.number ? share : one))
        : [share, ...shares]
    );

  // What is read while something changes could arrive later and be older. And when a change is
  // refused, someone else may have changed it first, so the truth is read again.
  const same = {
    onMutate: () => client.cancelQueries({ queryKey: key }),
    onError: () => void client.invalidateQueries({ queryKey: key }),
  };

  const share = useMutation({
    mutationFn: (body: ShareRequest) => api.send<Share>('POST', path, body),
    onSuccess,
    ...same,
  });
  const change = useMutation({
    mutationFn: ({ number, ...body }: { number: number; is_open?: boolean; is_updated?: true }) =>
      api.send<Share>('PATCH', `${path}/${number}`, body),
    onSuccess,
    ...same,
  });
  const newLink = useMutation({
    mutationFn: (number: number) => api.send<Share>('POST', `${path}/${number}/new-link`),
    onSuccess,
    ...same,
  });
  const remove = useMutation({
    mutationFn: ({ number, email }: { number: number; email: string }) =>
      api.send<Share>('DELETE', `${path}/${number}/people/${encodeURIComponent(email)}`),
    onSuccess,
    ...same,
  });
  const stop = useMutation({
    mutationFn: (number: number) =>
      api.send<void>('DELETE', `${path}/${number}`).catch((error: unknown) => {
        // Someone else has just stopped it, which is what was wanted.
        if (!(error instanceof ApiError && error.status === 404)) throw error;
      }),
    onSuccess: (_, number) => keep((shares) => shares.filter((one) => one.number !== number)),
    ...same,
  });
  return { share, change, newLink, remove, stop };
}

/** What other people let this person see, newest first. */
export function useReceivedShares() {
  const { api } = useApi();
  return useQuery({
    queryKey: ['shares'],
    queryFn: () => api.get<ReceivedShare[]>('/shares'),
    // Someone can share at any moment, and there is a number of new ones in the bar on top.
    refetchOnWindowFocus: true,
  });
}
