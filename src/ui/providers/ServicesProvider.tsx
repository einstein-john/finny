import React, { createContext, useContext } from 'react';
import type { Services } from '../../contracts/services';

const ServicesContext = createContext<Services | null>(null);

/** Supplies the service layer (ADR-001: UI -> services -> repositories -> db). Screens never touch the db. */
export function ServicesProvider({ services, children }: { services: Services; children: React.ReactNode }) {
  return <ServicesContext.Provider value={services}>{children}</ServicesContext.Provider>;
}

export function useServices(): Services {
  const services = useContext(ServicesContext);
  if (!services) throw new Error('useServices must be used inside <ServicesProvider>');
  return services;
}
