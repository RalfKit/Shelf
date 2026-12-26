import { randomBytes } from 'node:crypto';
import { SONARR_ALLOW_INSECURE_TLS, SONARR_API_KEY, SONARR_URL } from '$app/env/private';
import { eq } from 'drizzle-orm';
import { db } from './db/index.js';
import { arrWatchlistRemoveActions, sonarrConfig, sonarrMonitorModes } from './db/schema.js';
import type { ArrWatchlistRemoveAction } from './radarr-config.js';
import type { SonarrConnection } from './sonarr.js';

export const sonarrSyncIntervals = [0, 15, 30, 60] as const;
export type SonarrMonitor = (typeof sonarrMonitorModes)[number];
export type KeySource = 'env' | 'db' | 'none';

function envUrl() {
	return SONARR_URL.trim().replace(/\/+$/, '');
}

function envKey() {
	return SONARR_API_KEY.trim();
}

function envAllowsInsecureTls() {
	return /^(1|true|yes)$/i.test(SONARR_ALLOW_INSECURE_TLS.trim());
}

function effectiveAllowInsecureTls(value: boolean | null | undefined) {
	if (value === true || value === false) return value;
	return envAllowsInsecureTls();
}

export function isSonarrMonitor(value: string): value is SonarrMonitor {
	return (sonarrMonitorModes as readonly string[]).includes(value);
}

export function isArrWatchlistRemoveAction(value: string): value is ArrWatchlistRemoveAction {
	return (arrWatchlistRemoveActions as readonly string[]).includes(value);
}

export async function sonarrConfigRow() {
	const [row] = await db.select().from(sonarrConfig).where(eq(sonarrConfig.id, 1)).limit(1);
	if (row) {
		if (!row.listToken) {
			const listToken = randomBytes(24).toString('hex');
			await db.update(sonarrConfig).set({ listToken }).where(eq(sonarrConfig.id, 1));
			return { ...row, listToken };
		}
		return row;
	}
	const listToken = randomBytes(24).toString('hex');
	await db.insert(sonarrConfig).values({
		id: 1,
		defaultMonitor: 'all',
		searchOnAdd: true,
		syncIntervalMinutes: 30,
		listToken,
		lastSyncStatus: 'idle'
	});
	return sonarrConfigRow();
}

export async function effectiveSonarrConnection(): Promise<SonarrConnection | null> {
	const row = await sonarrConfigRow();
	const url = (row.url?.trim() || envUrl()).replace(/\/+$/, '');
	const apiKey = row.apiKey?.trim() || envKey();
	if (!url || !apiKey) return null;
	return { url, apiKey, allowInsecureTls: effectiveAllowInsecureTls(row.allowInsecureTls) };
}

export async function sonarrAdminView() {
	const row = await sonarrConfigRow();
	const dbUrl = row.url?.trim() ?? '';
	const dbKey = row.apiKey?.trim() ?? '';
	const keySource: KeySource = dbKey ? 'db' : envKey() ? 'env' : 'none';
	const urlSource: KeySource = dbUrl ? 'db' : envUrl() ? 'env' : 'none';
	return {
		url: dbUrl || envUrl(),
		urlSource,
		keySet: keySource !== 'none',
		keySource,
		envConfigured: Boolean(envUrl() && envKey()),
		allowInsecureTls: effectiveAllowInsecureTls(row.allowInsecureTls),
		rootFolderPath: row.rootFolderPath ?? '',
		qualityProfileId: row.qualityProfileId,
		defaultMonitor: row.defaultMonitor,
		watchlistRemoveAction: row.watchlistRemoveAction,
		searchOnAdd: row.searchOnAdd,
		syncIntervalMinutes: row.syncIntervalMinutes,
		listToken: row.listToken ?? '',
		lastSyncAt: row.lastSyncAt,
		lastSyncStatus: row.lastSyncStatus,
		lastSyncSummary: row.lastSyncSummary,
		lastSyncError: row.lastSyncError,
		configured: Boolean((dbUrl || envUrl()) && (dbKey || envKey()))
	};
}

export async function saveSonarrSettings(input: {
	url: string;
	apiKey: string;
	clearKey: boolean;
	allowInsecureTls: boolean;
	rootFolderPath: string;
	qualityProfileId: number | null;
	defaultMonitor: SonarrMonitor;
	watchlistRemoveAction: ArrWatchlistRemoveAction;
	searchOnAdd: boolean;
	syncIntervalMinutes: number;
}) {
	const row = await sonarrConfigRow();
	const url = input.url.trim().replace(/\/+$/, '');
	await db
		.update(sonarrConfig)
		.set({
			url: url || null,
			apiKey: input.clearKey ? null : input.apiKey.trim() || row.apiKey,
			allowInsecureTls: input.allowInsecureTls,
			rootFolderPath: input.rootFolderPath.trim() || null,
			qualityProfileId: input.qualityProfileId,
			defaultMonitor: input.defaultMonitor,
			watchlistRemoveAction: input.watchlistRemoveAction,
			searchOnAdd: input.searchOnAdd,
			syncIntervalMinutes: input.syncIntervalMinutes
		})
		.where(eq(sonarrConfig.id, 1));
}

export async function regenerateSonarrListToken() {
	const listToken = randomBytes(24).toString('hex');
	await db.update(sonarrConfig).set({ listToken }).where(eq(sonarrConfig.id, 1));
	return listToken;
}
