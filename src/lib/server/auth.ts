import { building } from '$app/env';
import { BETTER_AUTH_SECRET, BETTER_AUTH_URL } from '$app/env/private';
import { getRequestEvent } from '$app/server';
import { drizzleAdapter } from '@better-auth/drizzle-adapter';
import { betterAuth } from 'better-auth';
import { admin } from 'better-auth/plugins';
import { sveltekitCookies } from 'better-auth/svelte-kit';
import { db } from './db/index.js';
import { account, session, user, verification } from './db/schema';
import { metadataLanguageFromHeader } from './language';

const secret =
	BETTER_AUTH_SECRET || (building ? 'build-placeholder-secret-not-used-at-runtime' : '');

function languageForNewUser() {
	try {
		const event = getRequestEvent();
		if (event.url.pathname.startsWith('/admin')) return 'de';
		return metadataLanguageFromHeader(event.request.headers.get('accept-language'));
	} catch {
		return 'de' as const;
	}
}

export const auth = betterAuth({
	secret,
	baseURL: BETTER_AUTH_URL || 'http://localhost:5173',
	database: drizzleAdapter(db, {
		provider: 'sqlite',
		schema: { user, session, account, verification }
	}),
	emailAndPassword: { enabled: true },
	advanced: {
		cookiePrefix: 'shelf-auth'
	},
	user: {
		additionalFields: {
			jellyfinUserId: { type: 'string', required: false, input: false },
			metadataLanguage: { type: 'string', required: false, defaultValue: 'de', input: false },
			theme: { type: 'string', required: false, defaultValue: 'system', input: false }
		}
	},
	databaseHooks: {
		user: {
			create: {
				before: async (data) => {
					const existing = await db.select({ id: user.id }).from(user).limit(1);
					const next = { ...data };
					next.metadataLanguage = languageForNewUser();
					if (existing.length === 0) next.role = 'admin';
					else if (!next.role) next.role = 'user';
					return { data: next };
				}
			}
		}
	},
	plugins: [
		admin({ defaultRole: 'user', adminRoles: ['admin'] }),
		sveltekitCookies(getRequestEvent)
	]
});
