import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { drizzle } from 'drizzle-orm/node-sqlite';
import { DATABASE_URL } from '$app/env/private';

if (!DATABASE_URL) throw new Error('DATABASE_URL ist nicht gesetzt');

mkdirSync(dirname(DATABASE_URL), { recursive: true });

export const db = drizzle({ client: new DatabaseSync(DATABASE_URL) });
