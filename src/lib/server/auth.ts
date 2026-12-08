import { building } from '$app/env';
import { BETTER_AUTH_SECRET, BETTER_AUTH_URL } from '$app/env/private';
import { getRequestEvent } from '$app/server';
import { drizzleAdapter } from '@better-auth/drizzle-adapter';
import { betterAuth } from 'better-auth';
import { admin, username } from 'better-auth/plugins';
import { sveltekitCookies } from 'better-auth/svelte-kit';
import { db } from './db/index.js';
import { account, session, user, verification } from './db/schema';

const secret =
	BETTER_AUTH_SECRET || (building ? 'build-placeholder-secret-not-used-at-runtime' : '');

export const auth = betterAuth({
	secret,
	baseURL: BETTER_AUTH_URL || 'http://localhost:5173',
	database: drizzleAdapter(db, {
		provider: 'sqlite',
		schema: { user, session, account, verification }
	}),
	emailAndPassword: { enabled: true },
	user: {
		additionalFields: {
			jellyfinUserId: { type: 'string', required: false, input: false },
			metadataLanguage: { type: 'string', required: false, defaultValue: 'de', input: false }
		}
	},
	databaseHooks: {
		user: {
			create: {
				before: async (data) => {
					const existing = await db.select({ id: user.id }).from(user).limit(1);
					const next = { ...data };
					if (!next.metadataLanguage) next.metadataLanguage = 'de';
					if (existing.length === 0) next.role = 'admin';
					else if (!next.role) next.role = 'user';
					return { data: next };
				}
			}
		}
	},
	plugins: [
		username(),
		admin({ defaultRole: 'user', adminRoles: ['admin'] }),
		sveltekitCookies(getRequestEvent)
	]
});

export function shelfEmail(name: string) {
	return `${name.trim().toLowerCase()}@users.shelf.example`;
}
