import React, { createContext, useContext } from 'react';
import type { createSecurity } from '../../security';

export type Security = ReturnType<typeof createSecurity>;

const SecurityContext = createContext<Security | null>(null);

export function SecurityProvider({ security, children }: { security: Security; children: React.ReactNode }) {
  return <SecurityContext.Provider value={security}>{children}</SecurityContext.Provider>;
}

export function useSecurity(): Security {
  const security = useContext(SecurityContext);
  if (!security) throw new Error('useSecurity must be used inside <SecurityProvider>');
  return security;
}
