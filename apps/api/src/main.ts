/** `pnpm api`: serves the API on API_HOST:API_PORT (default 127.0.0.1:3000). */
import { buildApp } from './app.ts';
import { createDb } from './db/queries.ts';
import { loadEnv } from './env.ts';
import { createTelemetryDb } from './telemetry/db.ts';
import { TelemetryService } from './telemetry/service.ts';

const env = loadEnv();
const db = createDb(env.DATABASE_URL);
const telemetryDb =
  env.TELEMETRY_DATABASE_URL === undefined ? undefined : createTelemetryDb(env.TELEMETRY_DATABASE_URL);
const app = await buildApp({
  db,
  localFeatures: env.KAKSHA_LOCAL_FEATURES,
  trustProxy: env.API_TRUST_PROXY,
  logger: { redact: ['req.headers.authorization', 'req.headers.cookie'] },
  ...(telemetryDb !== undefined &&
    env.TELEMETRY_INGEST_TOKEN !== undefined && {
      telemetry: {
        db: telemetryDb,
        service: new TelemetryService(telemetryDb),
        ingestToken: env.TELEMETRY_INGEST_TOKEN,
      },
    }),
});
app.addHook('onClose', async () => {
  await db.destroy();
  await telemetryDb?.destroy();
});
await app.listen({ host: env.API_HOST, port: env.API_PORT });
app.log.info(
  { localFeatures: env.KAKSHA_LOCAL_FEATURES, telemetry: telemetryDb !== undefined },
  'Kaksha API ready',
);

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => void app.close());
}
