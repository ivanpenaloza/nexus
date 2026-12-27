import { ApiError, reachApi } from '../api/client';
import { SHARED_PROJECT } from './open-share';

import type { ApiClient } from '../api/client';

const ROOT = `/projects/${SHARED_PROJECT}`;

/** Where a share answers what the pages ask of a project. */
function shared(path: string): string {
  if (path === '/shared' || path === '/health') return path;
  if (path === ROOT) return '/shared/project';
  if (path.startsWith(`${ROOT}/`)) return `/shared${path.slice(ROOT.length)}`;
  if (path === '/catalog' || path.startsWith('/borders/')) return `/shared${path}`;
  throw new ApiError(404, 'not-shared', 'This is not part of what was shared.');
}

const readOnly = () => Promise.reject(new ApiError(405, 'read-only', 'This is only to look at.'));

/**
 * Reads what a link shares, and can do nothing else. The key of the link goes in a header, since
 * addresses end in logs. `token` is of the visitor, if they logged in.
 */
export function createShareClient(link: string, token: string | undefined): ApiClient {
  const headers: Record<string, string> = { 'X-Nexus-Link': link };
  if (token) headers.Authorization = `Bearer ${token}`;
  return {
    get: async <T>(path: string) => {
      const response = await reachApi(shared(path), { method: 'GET', headers });
      return (await response.json()) as T;
    },
    send: readOnly,
    upload: readOnly,
    stream: readOnly,
    open: () => {
      throw new ApiError(405, 'read-only', 'This is only to look at.');
    },
  };
}
