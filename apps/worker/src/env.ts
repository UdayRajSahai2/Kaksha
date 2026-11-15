/**
 * Environment for the worker, validated at startup. Values come from the process
 * environment; a .env file at the repository root fills in any that are unset.
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pino } from 'pino';
import { z } from 'zod';

export const REPO_ROOT = fileURLToPath(new URL('../../../', import.meta.url));

const EnvSchema = z.object({
  DATABASE_URL: z.string().startsWith('postgres://'),
  // Optional contact address for the ingestion User-Agent (docs/data-sources.md).
  KAKSHA_CONTACT: z
    .string()
    .trim()
    .max(200)
    .optional()
    .transform((value) => (value === '' ? undefined : value)),
  // Local-only features (spec ING-08): Space-Track jobs refuse to run unless this is 'true'.
  KAKSHA_LOCAL_FEATURES: z
    .enum(['true', 'false', ''])
    .default('false')
    .transform((v) => v === 'true'),
  SPACETRACK_USER: z
    .string()
    .optional()
    .transform((v) => (v === undefined || v.trim() === '' ? undefined : v.trim())),
  SPACETRACK_PASSWORD: z
    .string()
    .optional()
    .transform((v) => (v === undefined || v === '' ? undefined : v)),
});

export type Env = z.infer<typeof EnvSchema>;

export function loadEnv(): Env {
  const file = join(REPO_ROOT, '.env');
  if (existsSync(file)) process.loadEnvFile(file);
  const parsed = EnvSchema.safeParse(process.env);
  if (!parsed.success) {
    throw new Error(`Invalid environment (see .env.example): ${z.prettifyError(parsed.error)}`);
  }
  return parsed.data;
}

export const log = pino({
  name: 'kaksha-worker',
  // Database URLs carry the password; never log them.
  redact: [
    'DATABASE_URL',
    '*.DATABASE_URL',
    'connectionString',
    '*.connectionString',
    'SPACETRACK_PASSWORD',
    '*.SPACETRACK_PASSWORD',
    'password',
    '*.password',
    'credentials',
    '*.credentials',
    '*.headers.Cookie',
  ],
});

export type Logger = typeof log;
