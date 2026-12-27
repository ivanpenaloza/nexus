import { createContext, useContext } from 'react';

import type { ApiClient } from './client';

type ApiContextValue = { api: ApiClient; email: string };

const ApiContext = createContext<ApiContextValue | undefined>(undefined);

export const ApiProvider = ApiContext.Provider;

/** The API client and the email of the signed-in person. */
export function useApi(): ApiContextValue {
  const value = useContext(ApiContext);
  if (!value) throw new Error('useApi must be used inside ApiProvider');
  return value;
}
