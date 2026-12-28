import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const env = vi.hoisted(() => ({
	DATABASE_URL: '/tmp/shelf-vitest-config.sqlite',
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

function resetEnv() {
	env.JELLYFIN_URL = '';
	env.JELLYFIN_API_KEY = '';
	env.JELLYFIN_ALLOW_INSECURE_TLS = '';
	env.SONARR_URL = '';
	env.SONARR_API_KEY = '';
	env.SONARR_ALLOW_INSECURE_TLS = '';
	env.RADARR_URL = '';
	env.RADARR_API_KEY = '';
	env.RADARR_ALLOW_INSECURE_TLS = '';
	env.TRAKT_CLIENT_ID = '';
}

describe('service connection reset', () => {
	beforeEach(() => {
		resetEnv();
	});

	afterEach(() => {
		resetEnv();
	});

	it('lets .env url, api key, and tls take effect after a full Jellyfin reset', async () => {
		env.JELLYFIN_URL = 'http://nas.local:8096';
		env.JELLYFIN_API_KEY = 'env-jellyfin-key';
		env.JELLYFIN_ALLOW_INSECURE_TLS = 'true';

		const {
			effectiveJellyfinConnection,
			jellyfinAdminView,
			jellyfinConfigRow,
			saveJellyfinSettings
		} = await import('./jellyfin-config.js');

		await saveJellyfinSettings({
			url: 'http://jellyfin:8096',
			apiKey: 'db-jellyfin-key',
			syncIntervalMinutes: 30,
			clearKey: false,
			allowInsecureTls: false
		});

		await saveJellyfinSettings({
			url: 'http://jellyfin:8096',
			apiKey: '',
			syncIntervalMinutes: 30,
			clearKey: true,
			allowInsecureTls: false
		});

		const row = await jellyfinConfigRow();
		expect(row.url).toBeNull();
		expect(row.apiKey).toBeNull();
		expect(row.allowInsecureTls).toBeNull();
		expect(row.syncIntervalMinutes).toBe(30);
		expect(row.webhookSecret).toBeTruthy();

		const view = await jellyfinAdminView();
		expect(view.url).toBe('');
		expect(view.envUrl).toBe('http://nas.local:8096');
		expect(view.envActive).toBe(true);
		expect(view.allowInsecureTls).toBe(true);

		await expect(effectiveJellyfinConnection()).resolves.toEqual({
			url: 'http://nas.local:8096',
			apiKey: 'env-jellyfin-key',
			allowInsecureTls: true
		});
	});

	it('preserves the Sonarr DB url when only SONARR_API_KEY is set in .env', async () => {
		env.SONARR_API_KEY = 'env-sonarr-key';

		const { effectiveSonarrConnection, saveSonarrSettings, sonarrAdminView, sonarrConfigRow } =
			await import('./sonarr-config.js');

		await saveSonarrSettings({
			url: 'http://sonarr:8989',
			apiKey: 'db-sonarr-key',
			clearKey: false,
			allowInsecureTls: true,
			rootFolderPath: '/tv',
			qualityProfileId: 4,
			defaultMonitor: 'all',
			watchlistRemoveAction: 'unmonitor',
			watchedAction: 'unmonitor',
			searchOnAdd: true,
			syncIntervalMinutes: 60
		});

		await saveSonarrSettings({
			url: 'http://sonarr:8989',
			apiKey: '',
			clearKey: true,
			allowInsecureTls: true,
			rootFolderPath: '/tv',
			qualityProfileId: 4,
			defaultMonitor: 'all',
			watchlistRemoveAction: 'unmonitor',
			watchedAction: 'unmonitor',
			searchOnAdd: true,
			syncIntervalMinutes: 60
		});

		const row = await sonarrConfigRow();
		expect(row.url).toBe('http://sonarr:8989');
		expect(row.apiKey).toBeNull();
		expect(row.allowInsecureTls).toBe(true);
		expect(row.rootFolderPath).toBe('/tv');
		expect(row.qualityProfileId).toBe(4);
		expect(row.watchlistRemoveAction).toBe('unmonitor');
		expect(row.watchedAction).toBe('unmonitor');
		expect(row.listToken).toBeTruthy();

		const view = await sonarrAdminView();
		expect(view.url).toBe('http://sonarr:8989');
		expect(view.keySource).toBe('env');
		expect(view.envActive).toBe(true);

		await expect(effectiveSonarrConnection()).resolves.toEqual({
			url: 'http://sonarr:8989',
			apiKey: 'env-sonarr-key',
			allowInsecureTls: true
		});
	});

	it('does not persist .env tls as a DB override when saving without changing it', async () => {
		env.RADARR_URL = 'http://nas.local:7878';
		env.RADARR_API_KEY = 'env-radarr-key';
		env.RADARR_ALLOW_INSECURE_TLS = 'true';

		const { radarrConfigRow, saveRadarrSettings } = await import('./radarr-config.js');

		await saveRadarrSettings({
			url: '',
			apiKey: '',
			clearKey: false,
			allowInsecureTls: true,
			rootFolderPath: '',
			qualityProfileId: null,
			minimumAvailability: 'released',
			watchlistRemoveAction: 'none',
			watchedAction: 'none',
			searchOnAdd: true,
			syncIntervalMinutes: 15
		});

		const row = await radarrConfigRow();
		expect(row.url).toBeNull();
		expect(row.apiKey).toBeNull();
		expect(row.allowInsecureTls).toBeNull();
	});

	it('clears the Trakt DB client id only when TRAKT_CLIENT_ID is set', async () => {
		const { saveTraktSettings, traktAdminView, traktConfigRow } = await import('./trakt-config.js');

		await saveTraktSettings({ clientId: 'db-client' });
		await saveTraktSettings({ clientId: 'db-client', clearKey: true });
		expect((await traktConfigRow()).clientId).toBe('db-client');

		env.TRAKT_CLIENT_ID = 'env-client';
		await saveTraktSettings({ clientId: 'db-client', clearKey: true });
		expect((await traktConfigRow()).clientId).toBeNull();

		const view = await traktAdminView();
		expect(view.clientId).toBe('');
		expect(view.envClientId).toBe('env-client');
		expect(view.envActive).toBe(true);
	});

	it('reports a gray .env badge while DB overrides are active', async () => {
		env.JELLYFIN_URL = 'http://nas.local:8096';
		env.JELLYFIN_API_KEY = 'env-jellyfin-key';
		env.JELLYFIN_ALLOW_INSECURE_TLS = 'true';

		const { jellyfinAdminView, saveJellyfinSettings } = await import('./jellyfin-config.js');
		await saveJellyfinSettings({
			url: 'http://jellyfin:8096',
			apiKey: 'db-jellyfin-key',
			syncIntervalMinutes: 15,
			clearKey: false,
			allowInsecureTls: false
		});

		const view = await jellyfinAdminView();
		expect(view.envConfigured).toBe(true);
		expect(view.envActive).toBe(false);
		expect(view.url).toBe('http://jellyfin:8096');
	});
});
