/**
 * Server data through the generated client (spec API-01) and TanStack Query.
 * The API is reached at /v1 on the same origin; in development Vite proxies it to
 * http://127.0.0.1:3000 (vite.config.ts).
 */
import { type Launches, LaunchStatusChange } from '@kaksha/shared';
import { createApiClient } from '@kaksha/shared/client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';

export const api = createApiClient('');

/** Thrown for any non-2xx answer; carries the API's error message when it sent one. */
export class ApiRequestError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = 'ApiRequestError';
    this.status = status;
  }
}

function fail(response: Response, error: unknown): never {
  const message =
    typeof error === 'object' && error !== null && 'error' in error
      ? String((error as { error: { message?: unknown } }).error.message)
      : `The API answered ${response.status}.`;
  throw new ApiRequestError(response.status, message);
}

/** Element sets change every 2 hours at most; refetch at most every 5 minutes. */
const ELEMENTS_STALE_MS = 5 * 60_000;
/** An open page asks again this often; the answer is a bodyless 304 until ingestion adds rows. */
const OPEN_PAGE_REFETCH_MS = 30 * 60_000;

export function useLatestElements() {
  return useQuery({
    queryKey: ['elements', 'latest'],
    staleTime: ELEMENTS_STALE_MS,
    refetchInterval: OPEN_PAGE_REFETCH_MS,
    queryFn: async () => {
      const { data, error, response } = await api.GET('/v1/elements/latest');
      if (data === undefined) fail(response, error);
      return data;
    },
  });
}

export function useSatelliteSearch(q: string) {
  return useQuery({
    queryKey: ['satellites', q],
    enabled: q.trim().length > 0,
    queryFn: async () => {
      const { data, error, response } = await api.GET('/v1/satellites', {
        params: { query: { q, limit: 8 } },
      });
      if (data === undefined) fail(response, error);
      return data;
    },
  });
}

export function useSatellite(noradId: number | null) {
  return useQuery({
    queryKey: ['satellite', noradId],
    enabled: noradId !== null,
    queryFn: async () => {
      const { data, error, response } = await api.GET('/v1/satellites/{noradId}', {
        params: { path: { noradId: noradId ?? 0 } },
      });
      if (data === undefined) fail(response, error);
      return data;
    },
  });
}

export function useDerivedHistory(noradId: number | null) {
  return useQuery({
    queryKey: ['derived', noradId],
    enabled: noradId !== null,
    queryFn: async () => {
      const { data, error, response } = await api.GET('/v1/satellites/{noradId}/derived', {
        params: { path: { noradId: noradId ?? 0 } },
      });
      if (data === undefined) fail(response, error);
      return data;
    },
  });
}

export function useOrbitEvents(noradId: number | null) {
  return useQuery({
    queryKey: ['events', noradId],
    enabled: noradId !== null,
    queryFn: async () => {
      const { data, error, response } = await api.GET('/v1/satellites/{noradId}/events', {
        params: { path: { noradId: noradId ?? 0 } },
      });
      if (data === undefined) fail(response, error);
      return data;
    },
  });
}

export function useDecay(noradId: number | null) {
  return useQuery({
    queryKey: ['decay', noradId],
    enabled: noradId !== null,
    queryFn: async () => {
      const { data, error, response } = await api.GET('/v1/satellites/{noradId}/decay', {
        params: { path: { noradId: noradId ?? 0 } },
      });
      if (data === undefined) fail(response, error);
      return data;
    },
  });
}

export function useConjunctions(noradId: number | null) {
  return useQuery({
    queryKey: ['conjunctions', noradId],
    enabled: noradId !== null,
    refetchInterval: OPEN_PAGE_REFETCH_MS,
    queryFn: async () => {
      const { data, error, response } = await api.GET('/v1/satellites/{noradId}/conjunctions', {
        params: { path: { noradId: noradId ?? 0 } },
      });
      if (data === undefined) fail(response, error);
      return data;
    },
  });
}

/** Kp updates every 3 hours; refetch at most every 30 minutes. */
const SPACE_WEATHER_STALE_MS = 30 * 60_000;

export function useSpaceWeather(days: number) {
  return useQuery({
    queryKey: ['space-weather', days],
    staleTime: SPACE_WEATHER_STALE_MS,
    queryFn: async () => {
      const { data, error, response } = await api.GET('/v1/space-weather', { params: { query: { days } } });
      if (data === undefined) fail(response, error);
      return data;
    },
  });
}

export function useTelemetrySeries(spacecraft: string, channel: string, minutes: number) {
  return useQuery({
    queryKey: ['telemetry-series', spacecraft, channel, minutes],
    refetchInterval: 10_000,
    queryFn: async () => {
      const { data, error, response } = await api.GET('/v1/telemetry/{spacecraft}/series', {
        params: { path: { spacecraft }, query: { channel, minutes } },
      });
      if (data === undefined) fail(response, error);
      return data;
    },
  });
}

export function useAlarms(spacecraft: string) {
  return useQuery({
    queryKey: ['alarms', spacecraft],
    refetchInterval: 10_000,
    queryFn: async () => {
      const { data, error, response } = await api.GET('/v1/telemetry/{spacecraft}/alarms', {
        params: { path: { spacecraft }, query: { state: 'all', limit: 50 } },
      });
      if (data === undefined) fail(response, error);
      return data;
    },
  });
}

export async function acknowledgeAlarm(id: string) {
  const { data, error, response } = await api.POST('/v1/telemetry/alarms/{id}/ack', {
    params: { path: { id } },
  });
  if (data === undefined) fail(response, error);
  return data;
}

const SPACECRAFT_BUCKET_MS = 100 * 86_400_000;

/** Spacecraft states around the view time: refetched when it moves into another 100-day bucket. */
export function useSpacecraft(tMs: number) {
  const bucket = Math.floor(tMs / SPACECRAFT_BUCKET_MS);
  return useQuery({
    queryKey: ['spacecraft', bucket],
    staleTime: 60 * 60_000,
    queryFn: async () => {
      const centre = (bucket + 0.5) * SPACECRAFT_BUCKET_MS;
      const { data, error, response } = await api.GET('/v1/spacecraft', {
        params: {
          query: {
            from: new Date(centre - 2 * SPACECRAFT_BUCKET_MS).toISOString(),
            to: new Date(centre + 2 * SPACECRAFT_BUCKET_MS).toISOString(),
          },
        },
      });
      if (data === undefined) fail(response, error);
      return data;
    },
  });
}

/** SATCAT updates once or twice a day; refetch at most every 30 minutes. */
const CATALOGUE_STALE_MS = 30 * 60_000;

export function useCatalogueSummary() {
  return useQuery({
    queryKey: ['catalogue-summary'],
    staleTime: CATALOGUE_STALE_MS,
    refetchInterval: OPEN_PAGE_REFETCH_MS,
    queryFn: async () => {
      const { data, error, response } = await api.GET('/v1/catalogue/summary');
      if (data === undefined) fail(response, error);
      return data;
    },
  });
}

export function useCatalogueObjects() {
  return useQuery({
    queryKey: ['catalogue-objects'],
    staleTime: CATALOGUE_STALE_MS,
    refetchInterval: OPEN_PAGE_REFETCH_MS,
    queryFn: async () => {
      const { data, error, response } = await api.GET('/v1/catalogue/objects');
      if (data === undefined) fail(response, error);
      return data;
    },
  });
}

/** The worker downloads the upcoming list every 10 minutes; NET changes arrive by refetch. */
const LAUNCHES_REFETCH_MS = 5 * 60_000;
const LAUNCHES_KEY = ['launches'] as const;

export function useLaunches() {
  return useQuery({
    queryKey: LAUNCHES_KEY,
    staleTime: 60_000,
    refetchInterval: LAUNCHES_REFETCH_MS,
    queryFn: async () => {
      const { data, error, response } = await api.GET('/v1/launches');
      if (data === undefined) fail(response, error);
      return data;
    },
  });
}

export function useLaunchSites() {
  return useQuery({
    queryKey: ['launch-sites'],
    staleTime: 60 * 60_000,
    queryFn: async () => {
      const { data, error, response } = await api.GET('/v1/launch-sites');
      if (data === undefined) fail(response, error);
      return data;
    },
  });
}

/** Flown launches with their SATCAT matches (spec MAP-04); the list changes daily. */
export function useRecentLaunches(enabled: boolean) {
  return useQuery({
    queryKey: ['launches', 'recent'],
    enabled,
    refetchInterval: OPEN_PAGE_REFETCH_MS,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { data, error, response } = await api.GET('/v1/launches/recent');
      if (data === undefined) fail(response, error);
      return data;
    },
  });
}

/** Detail panels (spec MAP-05). Each is one small request, kept a minute. */
const DETAIL_STALE_MS = 60_000;

export function useLaunchDetail(id: string | null) {
  return useQuery({
    queryKey: ['launch', id],
    enabled: id !== null,
    staleTime: DETAIL_STALE_MS,
    queryFn: async () => {
      const { data, error, response } = await api.GET('/v1/launches/{id}', {
        params: { path: { id: id ?? '' } },
      });
      if (data === undefined) fail(response, error);
      return data;
    },
  });
}

export function useSiteDetail(id: number | null) {
  return useQuery({
    queryKey: ['launch-site', id],
    enabled: id !== null,
    staleTime: DETAIL_STALE_MS,
    queryFn: async () => {
      const { data, error, response } = await api.GET('/v1/launch-sites/{id}', {
        params: { path: { id: id ?? 0 } },
      });
      if (data === undefined) fail(response, error);
      return data;
    },
  });
}

export function useVehicleDetail(id: number | null) {
  return useQuery({
    queryKey: ['vehicle', id],
    enabled: id !== null,
    staleTime: DETAIL_STALE_MS,
    queryFn: async () => {
      const { data, error, response } = await api.GET('/v1/vehicles/{id}', {
        params: { path: { id: id ?? 0 } },
      });
      if (data === undefined) fail(response, error);
      return data;
    },
  });
}

export function useSatcatObject(noradId: number | null) {
  return useQuery({
    queryKey: ['satcat-object', noradId],
    enabled: noradId !== null,
    staleTime: DETAIL_STALE_MS,
    queryFn: async () => {
      const { data, error, response } = await api.GET('/v1/catalogue/objects/{noradId}', {
        params: { path: { noradId: noradId ?? 0 } },
      });
      if (data === undefined) fail(response, error);
      return data;
    },
  });
}

export function useOwnerDetail(code: string | null) {
  return useQuery({
    queryKey: ['owner', code],
    enabled: code !== null,
    staleTime: DETAIL_STALE_MS,
    queryFn: async () => {
      const { data, error, response } = await api.GET('/v1/catalogue/owners/{code}', {
        params: { path: { code: code ?? '' } },
      });
      if (data === undefined) fail(response, error);
      return data;
    },
  });
}

export type StreamState = 'connecting' | 'open' | 'retrying';

/** A change applied to the cached list: the launch takes its new status; the change goes on top. */
export function applyStatusChange(list: Launches, change: LaunchStatusChange): Launches {
  if (list.recentChanges.some((c) => c.id === change.id)) return list;
  return {
    ...list,
    items: list.items.map((l) => (l.id === change.launchId ? { ...l, status: change.to } : l)),
    recentChanges: [change, ...list.recentChanges],
    lastChangeId: change.id,
  };
}

/**
 * Status changes over SSE (GET /v1/launches/stream, spec MAP-03), merged into the cached list
 * without a reload. Opens once the list has loaded, from its lastChangeId, so nothing between
 * the list and the stream is missed; the browser reconnects with Last-Event-ID by itself.
 */
export function useLaunchStream(): { readonly state: StreamState; readonly lastEventAt: number | null } {
  const queryClient = useQueryClient();
  const loaded = useLaunches().data !== undefined;
  const [state, setState] = useState<StreamState>('connecting');
  const [lastEventAt, setLastEventAt] = useState<number | null>(null);

  useEffect(() => {
    if (!loaded) return;
    const after = queryClient.getQueryData<Launches>(LAUNCHES_KEY)?.lastChangeId ?? '0';
    const source = new EventSource(`/v1/launches/stream?after=${encodeURIComponent(after)}`);
    source.onopen = () => setState('open');
    source.onerror = () => setState('retrying');
    source.addEventListener('status', (event) => {
      const parsed = LaunchStatusChange.safeParse(JSON.parse((event as MessageEvent<string>).data));
      if (!parsed.success) return;
      queryClient.setQueryData<Launches>(LAUNCHES_KEY, (list) =>
        list === undefined ? list : applyStatusChange(list, parsed.data),
      );
      setLastEventAt(Date.now());
    });
    return () => source.close();
  }, [loaded, queryClient]);

  return { state, lastEventAt };
}
