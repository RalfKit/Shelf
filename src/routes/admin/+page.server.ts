import { auth } from '#lib/server/auth.js';
import { db } from '#lib/server/db/index.js';
import { arrWatchlistSyncModes, user, type ArrWatchlistSyncMode } from '#lib/server/db/schema.js';
import {
	parseTmdbRefreshDays,
	parseWatchDuplicateWindowMinutes,
	registrationOpen,
	setRegistrationOpen,
	setTmdbRefreshIntervals,
	setWatchDuplicateWindowMinutes,
	tmdbRefreshIntervals,
	watchDuplicateWindowMinutes
} from '#lib/server/settings.js';
import {
	effectiveJellyfinConnection,
	jellyfinAdminView,
	regenerateWebhookSecret,
	saveJellyfinSettings,
	syncIntervals
} from '#lib/server/jellyfin-config.js';
import {
	getJellyfinUsers,
	jellyfinErrorMessage,
	testJellyfinConnection
} from '#lib/server/jellyfin.js';
import {
	jellyfinSyncProgress,
	triggerJellyfinSyncInBackground
} from '#lib/server/jellyfin-sync.js';
import {
	effectiveSonarrConnection,
	isSonarrMonitor,
	regenerateSonarrListToken,
	saveSonarrSettings,
	sonarrAdminView,
	sonarrSyncIntervals
} from '#lib/server/sonarr-config.js';
import {
	getSonarrQualityProfiles,
	getSonarrRootFolders,
	sonarrErrorMessage,
	testSonarrConnection
} from '#lib/server/sonarr.js';
import { sonarrSyncProgress, triggerSonarrSyncInBackground } from '#lib/server/sonarr-sync.js';
import {
	effectiveRadarrConnection,
	isArrWatchedAction,
	isArrWatchlistRemoveAction,
	isRadarrAvailability,
	radarrAdminView,
	radarrSyncIntervals,
	regenerateRadarrListToken,
	saveRadarrSettings
} from '#lib/server/radarr-config.js';
import {
	getRadarrQualityProfiles,
	getRadarrRootFolders,
	radarrErrorMessage,
	testRadarrConnection
} from '#lib/server/radarr.js';
import { radarrSyncProgress, triggerRadarrSyncInBackground } from '#lib/server/radarr-sync.js';
import { saveTraktSettings, traktAdminView } from '#lib/server/trakt-config.js';
import { jellyfinConfig } from '#lib/server/db/schema.js';
import { eq } from 'drizzle-orm';
import { BETTER_AUTH_URL } from '$app/env/private';
import { isInputError, readAccount, readPassword } from '#lib/server/users.js';
import { error, fail, redirect } from '@sveltejs/kit';
import { APIError } from 'better-auth';
import type { Actions, PageServerLoad } from './$types';
import { logInfo } from '#lib/server/log.js';

function requireAdmin(locals: App.Locals) {
	if (!locals.user) redirect(303, '/login');
	if (locals.user.role !== 'admin') error(403, 'Nur Administratoren dürfen die Verwaltung öffnen.');
	return locals.user;
}

function isArrWatchlistSyncMode(value: string): value is ArrWatchlistSyncMode {
	return (arrWatchlistSyncModes as readonly string[]).includes(value);
}

export const load: PageServerLoad = async ({ locals, url }) => {
	const current = requireAdmin(locals);
	const people = await db
		.select({
			id: user.id,
			name: user.name,
			email: user.email,
			role: user.role,
			jellyfinUserId: user.jellyfinUserId,
			sonarrWatchlistSync: user.sonarrWatchlistSync,
			radarrWatchlistSync: user.radarrWatchlistSync
		})
		.from(user);
	const jellyfin = await jellyfinAdminView();
	let jellyfinUsers: { id: string; name: string }[] = [];
	const connection = await effectiveJellyfinConnection();
	if (connection) {
		try {
			jellyfinUsers = await getJellyfinUsers({ ...connection, timeoutMs: 5000 });
		} catch {
			jellyfinUsers = [];
		}
	}
	const sonarr = await sonarrAdminView();
	let sonarrRootFolders: { id: number; path: string }[] = [];
	let sonarrQualityProfiles: { id: number; name: string }[] = [];
	const sonarrConnection = await effectiveSonarrConnection();
	if (sonarrConnection) {
		try {
			const timed = { ...sonarrConnection, timeoutMs: 5000 };
			[sonarrRootFolders, sonarrQualityProfiles] = await Promise.all([
				getSonarrRootFolders(timed),
				getSonarrQualityProfiles(timed)
			]);
		} catch {
			sonarrRootFolders = [];
			sonarrQualityProfiles = [];
		}
	}
	const radarr = await radarrAdminView();
	let radarrRootFolders: { id: number; path: string }[] = [];
	let radarrQualityProfiles: { id: number; name: string }[] = [];
	const radarrConnection = await effectiveRadarrConnection();
	if (radarrConnection) {
		try {
			const timed = { ...radarrConnection, timeoutMs: 5000 };
			[radarrRootFolders, radarrQualityProfiles] = await Promise.all([
				getRadarrRootFolders(timed),
				getRadarrQualityProfiles(timed)
			]);
		} catch {
			radarrRootFolders = [];
			radarrQualityProfiles = [];
		}
	}
	return {
		people,
		selfId: current.id,
		openRegistration: await registrationOpen(),
		watchDuplicateWindowMinutes: await watchDuplicateWindowMinutes(),
		tmdbRefresh: await tmdbRefreshIntervals(),
		jellyfin,
		jellyfinUsers,
		sync: jellyfinSyncProgress(),
		webhookUrl: `${BETTER_AUTH_URL.replace(/\/+$/, '')}/api/webhooks/jellyfin`,
		sonarr,
		sonarrRootFolders,
		sonarrQualityProfiles,
		sonarrSync: sonarrSyncProgress(),
		sonarrListUrl: `${BETTER_AUTH_URL.replace(/\/+$/, '')}/api/lists/sonarr?token=${sonarr.listToken}`,
		radarr,
		radarrRootFolders,
		radarrQualityProfiles,
		radarrSync: radarrSyncProgress(),
		radarrListUrl: `${BETTER_AUTH_URL.replace(/\/+$/, '')}/api/lists/radarr?token=${radarr.listToken}`,
		trakt: await traktAdminView(),
		traktRedirectUri: `${url.origin}/api/trakt/callback`
	};
};

export const actions: Actions = {
	registrierung: async ({ request, locals }) => {
		requireAdmin(locals);
		const form = await request.formData();
		await setRegistrationOpen(form.get('open') === 'on');
		redirect(303, '/admin');
	},
	verlauf: async ({ request, locals }) => {
		requireAdmin(locals);
		const form = await request.formData();
		const minutes = parseWatchDuplicateWindowMinutes(form.get('watchDuplicateWindowMinutes'));
		if (minutes === null) {
			return fail(400, {
				message: 'Das Dubletten-Fenster muss zwischen 0 und 1440 Minuten liegen.'
			});
		}
		await setWatchDuplicateWindowMinutes(minutes);
		return { saved: 'Dubletten-Fenster gespeichert.' };
	},
	tmdb: async ({ request, locals }) => {
		requireAdmin(locals);
		const form = await request.formData();
		const activeDays = parseTmdbRefreshDays(form.get('activeDays'));
		const endedDays = parseTmdbRefreshDays(form.get('endedDays'));
		const otherDays = parseTmdbRefreshDays(form.get('otherDays'));
		if (activeDays === null || endedDays === null || otherDays === null) {
			return fail(400, {
				message: 'Die TMDB-Intervalle müssen zwischen 0 und 3650 Tagen liegen.'
			});
		}
		await setTmdbRefreshIntervals({ activeDays, endedDays, otherDays });
		return { saved: 'TMDB-Aktualisierung gespeichert.' };
	},
	anlegen: async ({ request, locals }) => {
		requireAdmin(locals);
		const form = await request.formData();
		const parsed = readAccount(form, true);
		if (isInputError(parsed)) {
			return fail(400, {
				message: parsed.error,
				email: parsed.error ? String(form.get('email') ?? '') : ''
			});
		}
		try {
			await auth.api.createUser({
				body: {
					email: parsed.email,
					name: parsed.name,
					password: parsed.password,
					role: parsed.role
				},
				headers: request.headers
			});
		} catch (cause) {
			if (!(cause instanceof APIError)) throw cause;
			return fail(400, {
				message:
					'Die Person konnte nicht angelegt werden. Die E-Mail ist vielleicht schon vergeben.',
				email: parsed.email
			});
		}
		redirect(303, '/admin');
	},
	rolle: async ({ request, locals }) => {
		const current = requireAdmin(locals);
		const form = await request.formData();
		const userId = String(form.get('userId') ?? '');
		const role = String(form.get('role') ?? '');
		if (userId === current.id)
			return fail(400, { message: 'Die eigene Rolle lässt sich hier nicht ändern.' });
		if (role !== 'admin' && role !== 'user')
			return fail(400, { message: 'Die Rolle ist ungültig.' });
		try {
			await auth.api.setRole({ body: { userId, role }, headers: request.headers });
		} catch (cause) {
			if (!(cause instanceof APIError)) throw cause;
			return fail(400, { message: 'Die Rolle konnte nicht geändert werden.' });
		}
		redirect(303, '/admin');
	},
	jellyfin: async ({ request, locals }) => {
		requireAdmin(locals);
		const form = await request.formData();
		const intent = String(form.get('intent') ?? 'save');
		if (intent === 'secret') {
			await regenerateWebhookSecret();
			return { saved: 'Webhook-Geheimnis erneuert.' };
		}
		if (intent === 'test') {
			const connection = await effectiveJellyfinConnection();
			if (!connection) return fail(400, { message: 'Jellyfin ist nicht eingerichtet.' });
			try {
				const info = await testJellyfinConnection(connection);
				await db
					.update(jellyfinConfig)
					.set({ serverId: info.id, serverName: info.name })
					.where(eq(jellyfinConfig.id, 1));
				return { saved: `Verbunden mit ${info.name}${info.version ? ` (${info.version})` : ''}.` };
			} catch (cause) {
				return fail(400, { message: jellyfinErrorMessage(cause) });
			}
		}
		if (intent === 'sync') {
			const connection = await effectiveJellyfinConnection();
			if (!connection) return fail(400, { message: 'Jellyfin ist nicht eingerichtet.' });
			const started = triggerJellyfinSyncInBackground();
			return {
				saved: started
					? 'Synchronisierung im Hintergrund gestartet.'
					: 'Synchronisierung läuft bereits.'
			};
		}
		const interval = Number(String(form.get('syncIntervalMinutes') ?? ''));
		if (!syncIntervals.includes(interval as (typeof syncIntervals)[number])) {
			return fail(400, { message: 'Das Sync-Intervall ist ungültig.' });
		}
		await saveJellyfinSettings({
			url: String(form.get('url') ?? ''),
			apiKey: String(form.get('apiKey') ?? ''),
			syncIntervalMinutes: interval,
			clearKey: form.get('clearKey') === 'on',
			allowInsecureTls: form.get('allowInsecureTls') === 'on'
		});
		logInfo('admin', 'Jellyfin-Einstellungen gespeichert');
		return { saved: 'Jellyfin gespeichert.' };
	},
	sonarr: async ({ request, locals }) => {
		requireAdmin(locals);
		const form = await request.formData();
		const intent = String(form.get('intent') ?? 'save');
		if (intent === 'token') {
			await regenerateSonarrListToken();
			return { saved: 'Sonarr-Listen-Token erneuert.' };
		}
		if (intent === 'test') {
			const connection = await effectiveSonarrConnection();
			if (!connection) return fail(400, { message: 'Sonarr ist nicht eingerichtet.' });
			try {
				const info = await testSonarrConnection({ ...connection, timeoutMs: 5000 });
				return {
					saved: `Verbunden mit ${info.appName}${info.version ? ` (${info.version})` : ''}.`
				};
			} catch (cause) {
				return fail(400, { message: sonarrErrorMessage(cause) });
			}
		}
		if (intent === 'sync') {
			const connection = await effectiveSonarrConnection();
			if (!connection) return fail(400, { message: 'Sonarr ist nicht eingerichtet.' });
			const started = triggerSonarrSyncInBackground();
			return {
				saved: started
					? 'Sonarr-Synchronisierung im Hintergrund gestartet.'
					: 'Sonarr-Synchronisierung läuft bereits.'
			};
		}
		const interval = Number(String(form.get('syncIntervalMinutes') ?? ''));
		if (!sonarrSyncIntervals.includes(interval as (typeof sonarrSyncIntervals)[number])) {
			return fail(400, { message: 'Das Sync-Intervall ist ungültig.' });
		}
		const monitor = String(form.get('defaultMonitor') ?? 'all');
		if (!isSonarrMonitor(monitor))
			return fail(400, { message: 'Der Monitoring-Modus ist ungültig.' });
		const sonarrRemoveAction = String(form.get('watchlistRemoveAction') ?? 'none');
		if (!isArrWatchlistRemoveAction(sonarrRemoveAction)) {
			return fail(400, { message: 'Die Aktion beim Entfernen von der Merkliste ist ungültig.' });
		}
		const sonarrWatchedAction = String(form.get('watchedAction') ?? 'none');
		if (!isArrWatchedAction(sonarrWatchedAction)) {
			return fail(400, { message: 'Die Aktion für gesehene Folgen ist ungültig.' });
		}
		const qualityRaw = String(form.get('qualityProfileId') ?? '');
		const qualityProfileId = qualityRaw ? Number(qualityRaw) : null;
		if (
			qualityProfileId !== null &&
			(!Number.isInteger(qualityProfileId) || qualityProfileId <= 0)
		) {
			return fail(400, { message: 'Das Qualitätsprofil ist ungültig.' });
		}
		await saveSonarrSettings({
			url: String(form.get('url') ?? ''),
			apiKey: String(form.get('apiKey') ?? ''),
			clearKey: form.get('clearKey') === 'on',
			allowInsecureTls: form.get('allowInsecureTls') === 'on',
			rootFolderPath: String(form.get('rootFolderPath') ?? ''),
			qualityProfileId,
			defaultMonitor: monitor,
			watchlistRemoveAction: sonarrRemoveAction,
			watchedAction: sonarrWatchedAction,
			searchOnAdd: form.get('searchOnAdd') === 'on',
			syncIntervalMinutes: interval
		});
		logInfo('admin', 'Sonarr-Einstellungen gespeichert');
		return { saved: 'Sonarr gespeichert.' };
	},
	radarr: async ({ request, locals }) => {
		requireAdmin(locals);
		const form = await request.formData();
		const intent = String(form.get('intent') ?? 'save');
		if (intent === 'token') {
			await regenerateRadarrListToken();
			return { saved: 'Radarr-Listen-Token erneuert.' };
		}
		if (intent === 'test') {
			const connection = await effectiveRadarrConnection();
			if (!connection) return fail(400, { message: 'Radarr ist nicht eingerichtet.' });
			try {
				const info = await testRadarrConnection({ ...connection, timeoutMs: 5000 });
				return {
					saved: `Verbunden mit ${info.appName}${info.version ? ` (${info.version})` : ''}.`
				};
			} catch (cause) {
				return fail(400, { message: radarrErrorMessage(cause) });
			}
		}
		if (intent === 'sync') {
			const connection = await effectiveRadarrConnection();
			if (!connection) return fail(400, { message: 'Radarr ist nicht eingerichtet.' });
			const started = triggerRadarrSyncInBackground();
			return {
				saved: started
					? 'Radarr-Synchronisierung im Hintergrund gestartet.'
					: 'Radarr-Synchronisierung läuft bereits.'
			};
		}
		const interval = Number(String(form.get('syncIntervalMinutes') ?? ''));
		if (!radarrSyncIntervals.includes(interval as (typeof radarrSyncIntervals)[number])) {
			return fail(400, { message: 'Das Sync-Intervall ist ungültig.' });
		}
		const availability = String(form.get('minimumAvailability') ?? 'released');
		if (!isRadarrAvailability(availability))
			return fail(400, { message: 'Die Mindestverfügbarkeit ist ungültig.' });
		const radarrRemoveAction = String(form.get('watchlistRemoveAction') ?? 'none');
		if (!isArrWatchlistRemoveAction(radarrRemoveAction)) {
			return fail(400, { message: 'Die Aktion beim Entfernen von der Merkliste ist ungültig.' });
		}
		const radarrWatchedAction = String(form.get('watchedAction') ?? 'none');
		if (!isArrWatchedAction(radarrWatchedAction)) {
			return fail(400, { message: 'Die Aktion für gesehene Filme ist ungültig.' });
		}
		const qualityRaw = String(form.get('qualityProfileId') ?? '');
		const qualityProfileId = qualityRaw ? Number(qualityRaw) : null;
		if (
			qualityProfileId !== null &&
			(!Number.isInteger(qualityProfileId) || qualityProfileId <= 0)
		) {
			return fail(400, { message: 'Das Qualitätsprofil ist ungültig.' });
		}
		await saveRadarrSettings({
			url: String(form.get('url') ?? ''),
			apiKey: String(form.get('apiKey') ?? ''),
			clearKey: form.get('clearKey') === 'on',
			allowInsecureTls: form.get('allowInsecureTls') === 'on',
			rootFolderPath: String(form.get('rootFolderPath') ?? ''),
			qualityProfileId,
			minimumAvailability: availability,
			watchlistRemoveAction: radarrRemoveAction,
			watchedAction: radarrWatchedAction,
			searchOnAdd: form.get('searchOnAdd') === 'on',
			syncIntervalMinutes: interval
		});
		logInfo('admin', 'Radarr-Einstellungen gespeichert');
		return { saved: 'Radarr gespeichert.' };
	},
	trakt: async ({ request, locals }) => {
		requireAdmin(locals);
		const form = await request.formData();
		await saveTraktSettings({
			clientId: String(form.get('clientId') ?? ''),
			clearKey: form.get('clearKey') === 'on'
		});
		logInfo('admin', 'Trakt-Einstellungen gespeichert');
		return { saved: 'Trakt gespeichert.' };
	},
	sonarrWatchlist: async ({ request, locals }) => {
		requireAdmin(locals);
		const form = await request.formData();
		const userId = String(form.get('userId') ?? '');
		const mode = String(form.get('mode') ?? '');
		if (!userId) return fail(400, { message: 'Die Person ist ungültig.' });
		if (!isArrWatchlistSyncMode(mode)) {
			return fail(400, { message: 'Der Sonarr-Watchlist-Modus ist ungültig.' });
		}
		const [existing] = await db
			.select({ id: user.id })
			.from(user)
			.where(eq(user.id, userId))
			.limit(1);
		if (!existing) return fail(400, { message: 'Die Person ist ungültig.' });
		await db.update(user).set({ sonarrWatchlistSync: mode }).where(eq(user.id, userId));
		return { saved: 'Sonarr-Watchlist-Modus gespeichert.' };
	},
	radarrWatchlist: async ({ request, locals }) => {
		requireAdmin(locals);
		const form = await request.formData();
		const userId = String(form.get('userId') ?? '');
		const mode = String(form.get('mode') ?? '');
		if (!userId) return fail(400, { message: 'Die Person ist ungültig.' });
		if (!isArrWatchlistSyncMode(mode)) {
			return fail(400, { message: 'Der Radarr-Watchlist-Modus ist ungültig.' });
		}
		const [existing] = await db
			.select({ id: user.id })
			.from(user)
			.where(eq(user.id, userId))
			.limit(1);
		if (!existing) return fail(400, { message: 'Die Person ist ungültig.' });
		await db.update(user).set({ radarrWatchlistSync: mode }).where(eq(user.id, userId));
		return { saved: 'Radarr-Watchlist-Modus gespeichert.' };
	},
	jellyfinUser: async ({ request, locals }) => {
		requireAdmin(locals);
		const form = await request.formData();
		const userId = String(form.get('userId') ?? '');
		const jellyfinUserId = String(form.get('jellyfinUserId') ?? '').trim();
		if (!userId) return fail(400, { message: 'Die Person ist ungültig.' });
		let jellyfinUserName: string | null = null;
		if (jellyfinUserId) {
			const connection = await effectiveJellyfinConnection();
			if (connection) {
				try {
					jellyfinUserName =
						(await getJellyfinUsers(connection)).find((entry) => entry.id === jellyfinUserId)
							?.name ?? null;
				} catch {
					jellyfinUserName = null;
				}
			}
			const taken = await db
				.select({ id: user.id })
				.from(user)
				.where(eq(user.jellyfinUserId, jellyfinUserId));
			if (taken.some((row) => row.id !== userId)) {
				return fail(400, { message: 'Dieser Jellyfin-Benutzer ist schon verknüpft.' });
			}
		}
		await db
			.update(user)
			.set({
				jellyfinUserId: jellyfinUserId || null,
				jellyfinUserName
			})
			.where(eq(user.id, userId));
		return { saved: 'Zuordnung gespeichert.' };
	},
	passwort: async ({ request, locals }) => {
		const current = requireAdmin(locals);
		const form = await request.formData();
		const userId = String(form.get('userId') ?? '');
		if (userId === current.id)
			return fail(400, { message: 'Das eigene Passwort änderst du im Konto.' });
		const parsed = readPassword(form);
		if (isInputError(parsed)) return fail(400, { message: parsed.error });
		try {
			await auth.api.setUserPassword({
				body: { userId, newPassword: parsed.password },
				headers: request.headers
			});
		} catch (cause) {
			if (!(cause instanceof APIError)) throw cause;
			return fail(400, { message: 'Das Passwort konnte nicht gesetzt werden.' });
		}
		redirect(303, '/admin');
	}
};
