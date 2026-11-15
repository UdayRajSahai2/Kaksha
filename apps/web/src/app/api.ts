/**
 * Server data through the generated client (spec API-01) and TanStack Query.
 * The API is reached at /v1 on the same origin; in development Vite proxies it to
 * http://127.0.0.1:3000 (vite.config.ts).
 */
import { createApiClient } from '@kaksha/shared/client';
import { useQuery } from '@tanstack/react-query';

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

export function useLatestElements() {
  return useQuery({
    queryKey: ['elements', 'latest'],
    staleTime: ELEMENTS_STALE_MS,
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
