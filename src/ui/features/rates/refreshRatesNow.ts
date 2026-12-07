import type { RateRow, RatesProvider } from '../../../contracts/rates';
import type { RatesService, Services } from '../../../contracts/services';
import { createFrankfurterProvider } from '../../../rates/frankfurterProvider';
import { refreshRates, shouldRefresh, type RatesStore, type RefreshResult } from '../../../rates/refresh';
import { currencyChoices, currentReportingCurrency, parseRatesMode, RATES_MODE_SETTING, refreshSymbols } from './ratesSettings';

/** Adapter: src/rates writes through RatesStore, the data layer exposes RatesService. */
export function createRatesStore(rates: Pick<RatesService, 'putProviderRows' | 'lastFetchedAt'>): RatesStore {
  return {
    putProviderRates: (rows: RateRow[]) => rates.putProviderRows(rows),
    lastFetchedAt: () => rates.lastFetchedAt(),
  };
}

export type RatesRefreshOutcome =
  | { kind: 'skipped'; reason: 'manual' | 'offline' | 'recent' | 'nothing' }
  | { kind: 'done'; result: RefreshResult };

export interface RatesRefreshDeps {
  services: Pick<Services, 'rates' | 'settings' | 'accounts'>;
  online: () => Promise<boolean>;
  now?: () => number;
  /** Injectable for tests. Defaults to the Frankfurter provider (api.frankfurter.dev, currency codes only). */
  provider?: RatesProvider;
}

let inFlight: Promise<RatesRefreshOutcome> | null = null;
let defaultProvider: RatesProvider | null = null;

/**
 * One refresh, following the ADR-012 policy: nothing happens in manual mode (the network is not touched), offline,
 * or, for automatic runs, when the last fetch is under 24h old. Concurrent calls share one request.
 * Only currency codes are sent to the provider. Never throws.
 */
export function runRatesRefresh(deps: RatesRefreshDeps, opts: { explicit: boolean }): Promise<RatesRefreshOutcome> {
  if (inFlight) return inFlight;
  const run = doRefresh(deps, opts).finally(() => { inFlight = null; });
  inFlight = run;
  return run;
}

async function doRefresh(deps: RatesRefreshDeps, opts: { explicit: boolean }): Promise<RatesRefreshOutcome> {
  try {
    const { services } = deps;
    const now = (deps.now ?? Date.now)();
    const mode = parseRatesMode(services.settings.get<unknown>(RATES_MODE_SETTING));
    if (mode === 'manual') return { kind: 'skipped', reason: 'manual' };
    const online = await deps.online();
    const lastFetchedAt = services.rates.lastFetchedAt();
    if (!shouldRefresh({ mode, lastFetchedAt, now, online, explicit: opts.explicit })) {
      return { kind: 'skipped', reason: online ? 'recent' : 'offline' };
    }
    const base = currentReportingCurrency(services);
    const symbols = refreshSymbols(base, currencyChoices(services));
    if (symbols.length === 0) return { kind: 'skipped', reason: 'nothing' };
    const provider = deps.provider ?? (defaultProvider ??= createFrankfurterProvider());
    const result = await refreshRates({ provider, base, symbols, now, store: createRatesStore(services.rates) });
    return { kind: 'done', result };
  } catch {
    return { kind: 'done', result: { ok: false, error: 'invalid' } };
  }
}
