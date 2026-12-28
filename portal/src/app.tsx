import { lazy, Suspense, useMemo } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BaseProvider, createLightTheme } from 'baseui';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Client as Styletron } from 'styletron-engine-atomic';
import { Provider as StyletronProvider } from 'styletron-react';

import { AccessScreen } from './access/access-screen';
import { createApiAccountStore } from './access/api-account-store';
import { useAccessSession } from './access/use-access-session';
import { ApiProvider } from './api/api-context';
import { createApiClient } from './api/client';
import { Loading } from './components/layout';
import { TablePage } from './data/table-page';
import { FlowPage } from './making/flow-page';
import { ProductionPage } from './making/production-page';
import { SystemPage } from './making/system-page';
import { ComparePage } from './pages/compare-page';
import { EvaluationPage } from './pages/evaluation-page';
import { ModelPage } from './pages/model-page';
import { NewEvaluationPage } from './pages/new-evaluation-page';
import { ProjectPage } from './pages/project-page';
import { ProjectsPage } from './pages/projects-page';
import { RunsPage } from './pages/runs-page';
import { BlockPage } from './pipelines/block/block-page';
import { ControlPage } from './pipelines/control/control-page';
import { EnginePage } from './pipelines/engine/engine-page';
import { PipelinesPage } from './pipelines/list/pipelines-page';
import { PipelinePage } from './pipelines/one/pipeline-page';
import { SchedulesPage } from './pipelines/schedules/schedules-page';
import { SharedApp } from './sharing/shared-app';
import { SharedWithMePage } from './sharing/shared-with-me';
import { AppShell } from './shell/app-shell';
import { NEXUS_OVERRIDES } from './theme/nexus-theme';

import type { AccountStore } from './access/types';

// The editor of code is large, and most screens do not need it.
const EditorPage = lazy(() =>
  import('./making/editor/editor-page').then((page) => ({ default: page.EditorPage }))
);

const VsCodePage = lazy(() =>
  import('./making/editor/vscode-page').then((page) => ({ default: page.VsCodePage }))
);

const engine = new Styletron();
const theme = createLightTheme(NEXUS_OVERRIDES);
// Accounts are kept by the Nexus API. Single sign-on replaces this one store.
const defaultAccounts = createApiAccountStore();

/** The key of a share, when the address is of one: /s/KEY and whatever comes after. */
function linkInAddress(): string | undefined {
  const { pathname, search, hash } = window.location;
  const [, key, stuck, rest] = /^\/s\/([\w-]+)([^/]*)(.*)$/.exec(pathname) ?? [];
  // Whoever copies a link from a message can take the full stop after it too.
  if (stuck) window.history.replaceState(null, '', `/s/${key}${rest}${search}${hash}`);
  return key;
}

export function App({ accounts = defaultAccounts }: { accounts?: AccountStore }) {
  const session = useAccessSession(accounts);
  const { email, token, signOut } = session;
  const link = linkInAddress();

  const signedIn = useMemo(() => {
    if (!email || !token) return undefined;
    return {
      api: { api: createApiClient(token, signOut), email },
      // One cache per signed-in person, so nothing is shown from someone else's session.
      queries: new QueryClient({
        defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
      }),
    };
  }, [email, token, signOut]);

  return (
    <StyletronProvider value={engine}>
      <BaseProvider theme={theme}>
        {link ? (
          <SharedApp link={link} accounts={accounts} session={session} />
        ) : signedIn ? (
          <QueryClientProvider client={signedIn.queries}>
            <ApiProvider value={signedIn.api}>
              <BrowserRouter>
                <AppShell onSignOut={signOut}>
                  <Routes>
                    <Route path="/" element={<ProjectsPage />} />
                    <Route path="/p/:project" element={<ProjectPage />} />
                    <Route path="/p/:project/models/:model" element={<ModelPage />} />
                    <Route path="/p/:project/models/:model/runs" element={<RunsPage />} />
                    <Route
                      path="/p/:project/models/:model/editor"
                      element={
                        <Suspense fallback={<Loading />}>
                          <EditorPage />
                        </Suspense>
                      }
                    />
                    <Route
                      path="/p/:project/models/:model/vscode"
                      element={
                        <Suspense fallback={<Loading />}>
                          <VsCodePage />
                        </Suspense>
                      }
                    />
                    <Route
                      path="/p/:project/models/:model/production"
                      element={<ProductionPage />}
                    />
                    <Route path="/p/:project/system" element={<SystemPage />} />
                    <Route path="/p/:project/data-and-features" element={<FlowPage />} />
                    <Route path="/p/:project/evaluations/new" element={<NewEvaluationPage />} />
                    <Route path="/p/:project/evaluations/:id" element={<EvaluationPage />} />
                    <Route path="/p/:project/compare" element={<ComparePage />} />
                    <Route path="/p/:project/data/:table" element={<TablePage />} />
                    <Route path="/pipelines" element={<PipelinesPage />} />
                    <Route path="/schedules" element={<SchedulesPage />} />
                    <Route path="/engine" element={<EnginePage />} />
                    <Route path="/shared" element={<SharedWithMePage />} />
                    <Route path="/p/:project/pipelines/:pipeline" element={<PipelinePage />} />
                    <Route
                      path="/p/:project/pipelines/:pipeline/control"
                      element={<ControlPage />}
                    />
                    <Route
                      path="/p/:project/pipelines/:pipeline/runs/:run/:block"
                      element={<BlockPage />}
                    />
                    <Route path="*" element={<Navigate to="/" replace />} />
                  </Routes>
                </AppShell>
              </BrowserRouter>
            </ApiProvider>
          </QueryClientProvider>
        ) : (
          <AccessScreen accounts={accounts} onSignedIn={session.signIn} />
        )}
      </BaseProvider>
    </StyletronProvider>
  );
}
