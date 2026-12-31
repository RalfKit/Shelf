import { building } from '$app/env';
import { redirect } from '@sveltejs/kit';
import type { Handle, ServerInit } from '@sveltejs/kit/hooks';
import { auth } from '#lib/server/auth.js';
import { svelteKitHandler } from 'better-auth/svelte-kit';
import {
	db,
	ensureJellyfinSchema,
	ensureRadarrSchema,
	ensureSettingsSchema,
	ensureSonarrSchema,
	ensureTraktSchema,
	ensureFileImportSchema,
	ensureStatusSchema,
	ensureWatchlistAddedAtColumn,
	ensureThemeColumn,
	ensureTmdbRefreshSchema,
	ensureTmdbStatusColumn,
	ensureEpisodesCachedAtColumn,
	ensureWatchHistoryTable
} from '#lib/server/db/index.js';
import { startTmdbRefreshScheduler } from '#lib/server/tmdb-refresh.js';
import { startJellyfinScheduler } from '#lib/server/jellyfin-sync.js';
import { effectiveJellyfinConnection } from '#lib/server/jellyfin-config.js';
import { jellyfinErrorMessage, testJellyfinConnection } from '#lib/server/jellyfin.js';
import { startSonarrScheduler } from '#lib/server/sonarr-sync.js';
import { effectiveSonarrConnection } from '#lib/server/sonarr-config.js';
import { sonarrErrorMessage, testSonarrConnection } from '#lib/server/sonarr.js';
import { startRadarrScheduler } from '#lib/server/radarr-sync.js';
import { startSeriesEpisodeCacheRefresh } from '#lib/server/series-episodes.js';
import { effectiveRadarrConnection } from '#lib/server/radarr-config.js';
import { radarrErrorMessage, testRadarrConnection } from '#lib/server/radarr.js';
import { user } from '#lib/server/db/schema.js';
import { themeFor } from '#lib/server/catalog.js';
import { registrationOpen } from '#lib/server/settings.js';
import { themePreference } from '#lib/theme.js';
import { logContext, logError, logInfo, logSlowRequest, withLogContext } from '#lib/server/log.js';

async function hasUsers() {
	const existing = await db.select({ id: user.id }).from(user).limit(1);
	return existing.length > 0;
}

function checkJellyfinOnStartup() {
	const globalState = globalThis as typeof globalThis & { shelfJellyfinStartupCheck?: boolean };
	if (globalState.shelfJellyfinStartupCheck) return;
	globalState.shelfJellyfinStartupCheck = true;
	void (async () => {
		const connection = await effectiveJellyfinConnection();
		if (!connection) return;
		try {
			const info = await withLogContext({ action: 'Verbindungstest', quietRequests: true }, () =>
				testJellyfinConnection(connection)
			);
			logInfo('jellyfin', `Verbunden mit ${info.name} (${info.version || 'unbekannte Version'})`);
		} catch (cause) {
			logError('jellyfin', `Verbindung fehlgeschlagen: ${jellyfinErrorMessage(cause)}`, cause);
		}
	})();
}

function checkSonarrOnStartup() {
	const globalState = globalThis as typeof globalThis & { shelfSonarrStartupCheck?: boolean };
	if (globalState.shelfSonarrStartupCheck) return;
	globalState.shelfSonarrStartupCheck = true;
	void (async () => {
		const connection = await effectiveSonarrConnection();
		if (!connection) return;
		try {
			const info = await withLogContext({ action: 'Verbindungstest', quietRequests: true }, () =>
				testSonarrConnection(connection)
			);
			logInfo('sonarr', `Verbunden mit ${info.appName} (${info.version || 'unbekannte Version'})`);
		} catch (cause) {
			logError('sonarr', `Verbindung fehlgeschlagen: ${sonarrErrorMessage(cause)}`, cause);
		}
	})();
}

function checkRadarrOnStartup() {
	const globalState = globalThis as typeof globalThis & { shelfRadarrStartupCheck?: boolean };
	if (globalState.shelfRadarrStartupCheck) return;
	globalState.shelfRadarrStartupCheck = true;
	void (async () => {
		const connection = await effectiveRadarrConnection();
		if (!connection) return;
		try {
			const info = await withLogContext({ action: 'Verbindungstest', quietRequests: true }, () =>
				testRadarrConnection(connection)
			);
			logInfo('radarr', `Verbunden mit ${info.appName} (${info.version || 'unbekannte Version'})`);
		} catch (cause) {
			logError('radarr', `Verbindung fehlgeschlagen: ${radarrErrorMessage(cause)}`, cause);
		}
	})();
}

function isAsset(pathname: string) {
	if (pathname.startsWith('/_app/remote/')) return false;
	return (
		pathname.startsWith('/_app/') ||
		pathname === '/robots.txt' ||
		pathname === '/favicon.ico' ||
		pathname === '/manifest.webmanifest' ||
		pathname.startsWith('/icons/')
	);
}

export const init: ServerInit = () => {
	if (building) return;

	ensureThemeColumn();
	ensureSettingsSchema();
	ensureWatchHistoryTable();
	ensureStatusSchema();
	ensureWatchlistAddedAtColumn();
	ensureTmdbStatusColumn();
	ensureEpisodesCachedAtColumn();
	ensureTmdbRefreshSchema();
	ensureJellyfinSchema();
	ensureSonarrSchema();
	ensureRadarrSchema();
	ensureTraktSchema();
	ensureFileImportSchema();
	startJellyfinScheduler();
	startSonarrScheduler();
	startRadarrScheduler();
	checkJellyfinOnStartup();
	checkSonarrOnStartup();
	checkRadarrOnStartup();
	setImmediate(() => {
		startSeriesEpisodeCacheRefresh();
		startTmdbRefreshScheduler();
	});
};

export const handle: Handle = async ({ event, resolve }) => {
	if (building) return svelteKitHandler({ event, resolve, auth, building });

	let pathname = event.url.pathname;
	try {
		pathname = decodeURIComponent(pathname);
	} catch {
		// keep the raw path
	}

	if (isAsset(pathname)) return svelteKitHandler({ event, resolve, auth, building });

	if (pathname === '/api/health') return resolve(event);

	const started = Date.now();
	let waitedOn: string | undefined;
	try {
		return await withLogContext({}, async () => {
			try {
				return await handleRequest(event, resolve, pathname);
			} finally {
				waitedOn = logContext().waitedOn;
			}
		});
	} finally {
		logSlowRequest(pathname, Date.now() - started, waitedOn);
	}
};

async function handleRequest(
	event: Parameters<Handle>[0]['event'],
	resolve: Parameters<Handle>[0]['resolve'],
	pathname: string
) {
	if (pathname.startsWith('/api/auth/sign-up') && !(await registrationOpen())) {
		return new Response('Registrierung ist geschlossen.', { status: 403 });
	}

	const session = await auth.api.getSession({ headers: event.request.headers });
	event.locals.user = session?.user ?? null;
	event.locals.session = session?.session ?? null;
	event.locals.theme = 'system';
	if (event.locals.user) {
		event.locals.theme = themePreference(await themeFor(event.locals.user.id));
	}

	if (
		!pathname.startsWith('/api/auth') &&
		pathname !== '/api/webhooks/jellyfin' &&
		pathname !== '/api/lists/sonarr' &&
		pathname !== '/api/lists/radarr'
	) {
		const setup = !(await hasUsers());
		const open = setup ? false : await registrationOpen();
		const routeId = event.route.id;
		const isSetup = routeId === '/setup';
		const isLogin = routeId === '/login';
		const isRegister = routeId === '/register';

		if (event.locals.user && (isLogin || isSetup || isRegister)) redirect(303, '/');
		if (setup && !isSetup) redirect(303, '/setup');
		if (!setup && isSetup) redirect(303, '/login');
		if (!setup && isRegister && !open) redirect(303, '/login');
		if (!setup && !event.locals.user && !isLogin && !(isRegister && open)) redirect(303, '/login');
	}

	return svelteKitHandler({
		event,
		resolve: (resolvedEvent) =>
			resolve(resolvedEvent, {
				transformPageChunk: async ({ html }) => {
					const theme = event.locals.user
						? themePreference(await themeFor(event.locals.user.id))
						: 'system';
					event.locals.theme = theme;
					if (theme === 'system') return html;
					return html.replace('<html lang="de">', `<html lang="de" data-theme="${theme}">`);
				}
			}),
		auth,
		building
	});
}
