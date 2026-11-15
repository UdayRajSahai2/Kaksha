/**
 * The typed API client (spec API-01): openapi-fetch over types generated from the API's
 * OpenAPI document. Regenerate with `pnpm api:generate` after changing a schema in api.ts.
 */
import createClient from 'openapi-fetch';
import type { paths } from './api.gen.ts';

export type ApiPaths = paths;

export function createApiClient(baseUrl: string) {
  return createClient<paths>({ baseUrl });
}

export type ApiClient = ReturnType<typeof createApiClient>;
