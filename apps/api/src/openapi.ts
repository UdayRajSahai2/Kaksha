/**
 * `pnpm api:generate` step 1: writes the OpenAPI document generated from the route schemas
 * to packages/shared/openapi.json. No database connection is opened.
 */
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { REPO_ROOT } from './env.ts';
import { buildOpenApi } from './openapi-document.ts';

const file = join(REPO_ROOT, 'packages', 'shared', 'openapi.json');
await writeFile(file, `${JSON.stringify(await buildOpenApi(), null, 2)}\n`);
