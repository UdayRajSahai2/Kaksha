import { buildApp } from './app.ts';
import { createDb } from './db/queries.ts';
import { createTelemetryDb } from './telemetry/db.ts';
import { TelemetryService } from './telemetry/service.ts';

/**
 * The OpenAPI document, built from the routes. pg pools connect lazily and no route runs,
 * so no database is needed.
 */
export async function buildOpenApi(): Promise<unknown> {
  const db = createDb('postgres://openapi@localhost/unused');
  // Telemetry routes are documented too, though a deployment may run without them.
  const telemetryDb = createTelemetryDb('postgres://openapi@localhost/unused');
  const app = await buildApp({
    db,
    localFeatures: false,
    logger: false,
    telemetry: { db: telemetryDb, service: new TelemetryService(telemetryDb), ingestToken: 'x'.repeat(24) },
  });
  await app.ready();
  const document = app.swagger();
  await app.close();
  await db.destroy();
  await telemetryDb.destroy();
  return document;
}
