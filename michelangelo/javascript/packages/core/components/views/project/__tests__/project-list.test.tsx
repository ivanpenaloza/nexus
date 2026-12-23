import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { buildWrapper } from '#core/test/wrappers/build-wrapper';
import { getBaseProviderWrapper } from '#core/test/wrappers/get-base-provider-wrapper';
import { getErrorProviderWrapper } from '#core/test/wrappers/get-error-provider-wrapper';
import { getIconProviderWrapper } from '#core/test/wrappers/get-icon-provider-wrapper';
import { getInterpolationProviderWrapper } from '#core/test/wrappers/get-interpolation-provider-wrapper';
import { getRouterWrapper } from '#core/test/wrappers/get-router-wrapper';
import {
  createQueryMockRouter,
  getServiceProviderWrapper,
} from '#core/test/wrappers/get-service-provider-wrapper';
import { ProjectList } from '../project-list';

test('renders project names from API response', async () => {
  const mockRequest = createQueryMockRouter({
    ListProject: {
      projectList: {
        items: [
          {
            metadata: { name: 'fraud-detection' },
            spec: { description: 'Detects fraud', owner: { owningTeam: 'ml-team' }, tier: 'P0' },
          },
          {
            metadata: { name: 'recommendation-engine' },
            spec: {
              description: 'Recommends items',
              owner: { owningTeam: 'reco-team' },
              tier: 'P1',
            },
          },
        ],
      },
    },
  });

  render(
    <ProjectList />,
    buildWrapper([
      getBaseProviderWrapper(),
      getErrorProviderWrapper(),
      getIconProviderWrapper(),
      getRouterWrapper({ location: '/' }),
      getServiceProviderWrapper({ request: mockRequest }),
    ])
  );

  expect(await screen.findByText('fraud-detection')).toBeInTheDocument();
  expect(screen.getByText('recommendation-engine')).toBeInTheDocument();
});

test('resolves the Owner column to a linked display name via a registered team resolver', async () => {
  const mockRequest = createQueryMockRouter({
    ListProject: {
      projectList: {
        items: [
          {
            metadata: { name: 'fraud-detection' },
            spec: { description: 'Detects fraud', owner: { owningTeam: 'ml-team' }, tier: 'P0' },
          },
        ],
      },
    },
  });
  const resolveTeams = vi.fn().mockResolvedValue({
    'ml-team': { id: 'ml-team', displayName: 'ML Team', url: 'https://example.com/ml-team' },
  });

  render(
    <ProjectList />,
    buildWrapper([
      getBaseProviderWrapper(),
      getErrorProviderWrapper(),
      getIconProviderWrapper(),
      getRouterWrapper({ location: '/' }),
      getServiceProviderWrapper({ request: mockRequest, resolvers: { team: resolveTeams } }),
    ])
  );

  const link = await screen.findByRole('link', { name: 'ML Team' });
  expect(link).toHaveAttribute('href', 'https://example.com/ml-team');
});

test('renders column headers when no projects exist', async () => {
  const mockRequest = createQueryMockRouter({
    ListProject: { projectList: { items: [] } },
  });

  render(
    <ProjectList />,
    buildWrapper([
      getBaseProviderWrapper(),
      getErrorProviderWrapper(),
      getIconProviderWrapper(),
      getRouterWrapper({ location: '/' }),
      getServiceProviderWrapper({ request: mockRequest }),
    ])
  );

  expect(await screen.findByRole('columnheader', { name: 'Name' })).toBeInTheDocument();
  expect(screen.getByRole('columnheader', { name: 'Owner' })).toBeInTheDocument();
});

test('shows the people who own a project when no team is resolved', async () => {
  const mockRequest = createQueryMockRouter({
    ListProject: {
      projectList: {
        items: [
          {
            metadata: { name: 'fraud-detection' },
            spec: {
              description: 'Detects fraud',
              owner: { owningTeam: 'ml-team', owners: ['ada', 'grace'] },
              tier: 'P0',
            },
          },
        ],
      },
    },
  });

  render(
    <ProjectList />,
    buildWrapper([
      getBaseProviderWrapper(),
      getErrorProviderWrapper(),
      getIconProviderWrapper(),
      getRouterWrapper({ location: '/' }),
      getServiceProviderWrapper({ request: mockRequest }),
    ])
  );

  expect(await screen.findByText('ada, grace')).toBeInTheDocument();
  expect(screen.queryByRole('link', { name: 'ada, grace' })).not.toBeInTheDocument();
});

test('explains what a project is when none exist', async () => {
  const mockRequest = createQueryMockRouter({
    ListProject: { projectList: { items: [] } },
  });

  render(
    <ProjectList />,
    buildWrapper([
      getBaseProviderWrapper(),
      getErrorProviderWrapper(),
      getIconProviderWrapper(),
      getRouterWrapper({ location: '/' }),
      getServiceProviderWrapper({ request: mockRequest }),
    ])
  );

  expect(await screen.findByText('No projects yet')).toBeInTheDocument();
});

test('creates a project from the New project form', async () => {
  const user = userEvent.setup();
  const mockRequest = createQueryMockRouter({
    ListProject: { projectList: { items: [] } },
    CreateProject: {},
  });

  render(
    <ProjectList />,
    buildWrapper([
      getBaseProviderWrapper(),
      getErrorProviderWrapper(),
      getIconProviderWrapper(),
      getInterpolationProviderWrapper(),
      getRouterWrapper({ location: '/' }),
      getServiceProviderWrapper({ request: mockRequest }),
    ])
  );

  await user.click(await screen.findByRole('button', { name: 'New project' }));
  const dialog = await screen.findByRole('dialog', { name: 'New project' });

  // Pasted, not typed key by key, so the test stays fast on a busy machine.
  await user.click(within(dialog).getByRole('textbox', { name: 'Name *' }));
  await user.paste('mortgage-risk');
  await user.click(within(dialog).getByRole('textbox', { name: 'Description *' }));
  await user.paste('Mortgage default models');
  await user.click(within(dialog).getByRole('textbox', { name: 'Code repository *' }));
  await user.paste('https://git.example.com/risk/mortgage.git');
  await user.click(within(dialog).getByRole('button', { name: 'Create project' }));

  await waitFor(
    () => {
      expect(mockRequest).toHaveBeenCalledWith(
        'CreateProject',
        {
          metadata: { name: 'mortgage-risk', namespace: 'mortgage-risk' },
          spec: {
            description: 'Mortgage default models',
            owner: { owningTeam: '00000000-0000-0000-0000-000000000001', owners: [] },
            tier: 3,
            gitRepo: 'https://git.example.com/risk/mortgage.git',
            rootDir: '.',
          },
        },
        expect.anything()
      );
    },
    { timeout: 4000 }
  );
});
