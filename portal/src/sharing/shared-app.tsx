import { useMemo, useState } from 'react';
import { QueryCache, QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { Button } from 'baseui/button';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';

import { AccessScreen } from '../access/access-screen';
import { ApiProvider, useApi } from '../api/api-context';
import { ApiError } from '../api/client';
import { EmptyState, Loading, Problem } from '../components/layout';
import { TextLink } from '../components/text-link';
import { ComparePage } from '../pages/compare-page';
import { EvaluationPage } from '../pages/evaluation-page';
import { ModelPage } from '../pages/model-page';
import { ProjectPage } from '../pages/project-page';
import { RunsPage } from '../pages/runs-page';
import { OpenShareProvider, toOpenShare, useOpenShare } from './open-share';
import { createShareClient } from './share-client';
import { SharedMapPage } from './shared-map-page';
import { SharedShell } from './shared-shell';

import type { AccessMode, AccessSession, AccountStore } from '../access/types';
import type { SharedThing } from '../api/types';

/** What the API answers when the link itself does not open any more for this visitor. */
const CLOSED = ['no-session', 'not-for-you', 'share-ended'];

/** A cache that asks again what the link opens as soon as an answer says that it is closed. */
function createQueries(): QueryClient {
  const queries: QueryClient = new QueryClient({
    queryCache: new QueryCache({
      onError: (error, query) => {
        const isClosed = error instanceof ApiError && CLOSED.includes(error.code);
        if (isClosed && query.queryKey[0] !== 'shared') {
          void queries.resetQueries({ queryKey: ['shared'] });
        }
      },
    }),
    defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
  });
  return queries;
}

/**
 * What the address /s/KEY opens. It draws the pages of a project with a client that can only
 * read what was shared, and with a cache of its own, so nothing mixes with the projects of the
 * person. It opens without an account when anyone with the link can see it.
 */
export function SharedApp(props: { link: string; accounts: AccountStore; session: AccessSession }) {
  const { link, accounts, session } = props;
  const { email, token, signIn } = session;
  const [access, setAccess] = useState<AccessMode>();
  const { api, queries } = useMemo(
    () => ({
      api: createShareClient(link, token),
      queries: createQueries(),
    }),
    [link, token]
  );

  if (access) {
    return (
      <AccessScreen
        accounts={accounts}
        start={access}
        onClose={() => setAccess(undefined)}
        onSignedIn={(nextEmail, nextToken) => {
          signIn(nextEmail, nextToken);
          setAccess(undefined);
        }}
      />
    );
  }
  return (
    <QueryClientProvider client={queries}>
      <ApiProvider value={{ api, email: email ?? '' }}>
        <BrowserRouter basename={`/s/${link}`}>
          <Door onAccess={setAccess} />
        </BrowserRouter>
      </ApiProvider>
    </QueryClientProvider>
  );
}

/** Asks what the link opens, and lets the visitor in or says why not. */
function Door({ onAccess }: { onAccess: (mode: AccessMode) => void }) {
  const { api, email } = useApi();
  const thing = useQuery({ queryKey: ['shared'], queryFn: () => api.get<SharedThing>('/shared') });
  const share = useMemo(() => thing.data && toOpenShare(thing.data), [thing.data]);
  const isLoggedOut = thing.error instanceof ApiError && thing.error.status === 401;
  const me = share ? (share.email ?? undefined) : (!isLoggedOut && email) || undefined;
  return (
    <OpenShareProvider value={share}>
      <SharedShell share={share} me={me}>
        {share ? (
          <SharedPages />
        ) : thing.isPending ? (
          <Loading />
        ) : (
          <Closed error={thing.error} onAccess={onAccess} />
        )}
      </SharedShell>
    </OpenShareProvider>
  );
}

function Closed(props: { error: unknown; onAccess: (mode: AccessMode) => void }) {
  const { error, onAccess } = props;
  const status = error instanceof ApiError ? error.status : 0;
  if (status === 401) {
    return (
      <EmptyState
        title="Log in to see this"
        action={
          <span style={{ display: 'inline-flex', flexWrap: 'wrap', gap: 12 }}>
            <Button onClick={() => onAccess('login')}>Log in</Button>
            <Button kind="secondary" onClick={() => onAccess('signup')}>
              Create account
            </Button>
          </span>
        }
      >
        It was shared with some people only. Use the email it was shared with, or ask whoever sent
        you the link to let anyone open it.
      </EmptyState>
    );
  }
  if (status === 403) {
    return (
      <EmptyState
        title="You cannot see this"
        action={<Button onClick={() => onAccess('login')}>Log in with another email</Button>}
      >
        {(error as ApiError).message}
      </EmptyState>
    );
  }
  if (status === 404) {
    return (
      <EmptyState title="This is no longer shared">
        If you still need it, ask the person who sent you the link.
      </EmptyState>
    );
  }
  return <Problem error={error} />;
}

function SharedPages() {
  const share = useOpenShare()!;
  const { pathname } = useLocation();
  if (pathname === '/') return <Navigate to={share.home} replace />;
  if (!share.canOpen(pathname)) {
    return (
      <EmptyState
        title="This is not part of what was shared"
        action={<TextLink to={share.home}>Go back to “{share.name}”</TextLink>}
      >
        You can only see what was shared with you, and what is inside it.
      </EmptyState>
    );
  }
  return (
    <Routes>
      <Route path="/p/:project" element={<ProjectPage />} />
      <Route path="/p/:project/map" element={<SharedMapPage />} />
      <Route path="/p/:project/models/:model" element={<ModelPage />} />
      <Route path="/p/:project/models/:model/runs" element={<RunsPage />} />
      <Route path="/p/:project/evaluations/:id" element={<EvaluationPage />} />
      <Route path="/p/:project/compare" element={<ComparePage />} />
    </Routes>
  );
}
