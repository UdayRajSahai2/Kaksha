/**
 * API environment, validated at startup. The process environment wins; a .env file at the
 * repository root fills in anything unset.
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

export const REPO_ROOT = fileURLToPath(new URL('../../../', import.meta.url));

const EnvSchema = z
  .object({
    DATABASE_URL: z.string().startsWith('postgres://'),
    API_HOST: z.string().default('127.0.0.1'),
    API_PORT: z.coerce.number().int().min(1).max(65_535).default(3000),
    /**
     * Local-only features (spec ING-08): when not exactly 'true', Space-Track element sets are
     * never read, so a public deployment cannot serve them by accident.
     */
    KAKSHA_LOCAL_FEATURES: z
      .enum(['true', 'false', ''])
      .default('false')
      .transform((v) => v === 'true'),
    /** 'true' only when every request comes through a reverse proxy (infra/compose.stack.yml). */
    API_TRUST_PROXY: z
      .enum(['true', 'false', ''])
      .default('false')
      .transform((v) => v === 'true'),
    /** Telemetry (TimescaleDB); unset or empty runs the API without telemetry. */
    TELEMETRY_DATABASE_URL: z
      .string()
      .optional()
      .transform((v) => (v === undefined || v.trim() === '' ? undefined : v))
      .pipe(z.string().startsWith('postgres://').optional()),
    /** Shared secret the simulator sends with its packets. */
    TELEMETRY_INGEST_TOKEN: z
      .string()
      .optional()
      .transform((v) => (v === undefined || v === '' ? undefined : v))
      .pipe(z.string().min(24).optional()),
  })
  .refine((e) => e.TELEMETRY_DATABASE_URL === undefined || e.TELEMETRY_INGEST_TOKEN !== undefined, {
    message: 'TELEMETRY_INGEST_TOKEN (24 characters or more) is required when TELEMETRY_DATABASE_URL is set',
  });

export type Env = z.infer<typeof EnvSchema>;

export function loadEnv(): Env {
  const file = join(REPO_ROOT, '.env');
  if (existsSync(file)) process.loadEnvFile(file);
  const parsed = EnvSchema.safeParse(process.env);
  if (!parsed.success)
    throw new Error(`Invalid environment (see .env.example): ${z.prettifyError(parsed.error)}`);
  return parsed.data;
}
