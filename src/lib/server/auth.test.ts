import { rmSync } from 'node:fs';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { getSessionCookie } from 'better-auth/cookies';

const dbPath = '/tmp/shelf-vitest-auth.sqlite';

const env = vi.hoisted(() => ({
	DATABASE_URL: '/tmp/shelf-vitest-auth.sqlite',
	BETTER_AUTH_SECRET: 'vitest-placeholder-secret-not-used-in-unit-tests',
	BETTER_AUTH_URL: 'http://localhost:5173',
	TMDB_API_KEY: '',
	JELLYFIN_URL: '',
	JELLYFIN_API_KEY: '',
	JELLYFIN_ALLOW_INSECURE_TLS: '',
	SONARR_URL: '',
	SONARR_API_KEY: '',
	SONARR_ALLOW_INSECURE_TLS: '',
	RADARR_URL: '',
	RADARR_API_KEY: '',
	RADARR_ALLOW_INSECURE_TLS: '',
	TRAKT_CLIENT_ID: ''
}));

vi.mock('$app/env/private', () => env);
vi.mock('$app/env', () => ({ building: false }));
vi.mock('$app/server', () => ({
	getRequestEvent: () => ({
		cookies: {
			set: () => undefined
		}
	})
}));

const { auth } = await import('./auth.js');

function cookieNames(response: Response) {
	return response.headers.getSetCookie().map((header) => header.split('=', 1)[0] ?? '');
}

afterAll(() => {
	rmSync(dbPath, { force: true });
	rmSync(`${dbPath}-wal`, { force: true });
	rmSync(`${dbPath}-shm`, { force: true });
});

describe('auth cookies', () => {
	it('sets Shelf session cookies and ignores the default Better Auth name', async () => {
		const signUp = await auth.api.signUpEmail({
			body: {
				email: 'cookie-prefix@example.com',
				name: 'Cookie Prefix',
				password: 'password1'
			},
			asResponse: true
		});

		expect(signUp.ok).toBe(true);
		const names = cookieNames(signUp);
		expect(names).toContain('shelf-auth.session_token');
		expect(names.some((name) => name.startsWith('better-auth.'))).toBe(false);

		const sessionCookie = signUp.headers
			.getSetCookie()
			.find((header) => header.startsWith('shelf-auth.session_token='));
		expect(sessionCookie).toBeTruthy();

		const cookieHeader = sessionCookie!.split(';', 1)[0] ?? '';
		const session = await auth.api.getSession({
			headers: new Headers({ cookie: cookieHeader })
		});
		expect(session?.user.email).toBe('cookie-prefix@example.com');
		expect(
			getSessionCookie(new Headers({ cookie: cookieHeader }), { cookiePrefix: 'shelf-auth' })
		).toBeTruthy();

		const defaultNamed = cookieHeader.replace(
			'shelf-auth.session_token',
			'better-auth.session_token'
		);
		expect(
			await auth.api.getSession({
				headers: new Headers({ cookie: defaultNamed })
			})
		).toBeNull();
	});
});
