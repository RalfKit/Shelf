import { randomBytes } from 'node:crypto';
import { RADARR_ALLOW_INSECURE_TLS, RADARR_API_KEY, RADARR_URL } from '$app/env/private';
import { eq } from 'drizzle-orm';
import { db } from './db/index.js';
import { arrWatchlistRemoveActions, radarrAvailabilityModes, radarrConfig } from './db/schema.js';
import type { RadarrAvailability, RadarrConnection } from './radarr.js';

export const radarrSyncIntervals = [0, 15, 30, 60] as const;
export type KeySource = 'env' | 'db' | 'none';

function envUrl() {
	return RADARR_URL.trim().replace(/\/+$/, '');
}

function envKey() {
	return RADARR_API_KEY.trim();
}

function envAllowsInsecureTls() {
	return /^(1|true|yes)$/i.test(RADARR_ALLOW_INSECURE_TLS.trim());
}

function effectiveAllowInsecureTls(value: boolean | null | undefined) {
	if (value === true || value === false) return value;
	return envAllowsInsecureTls();
}

export function isRadarrAvailability(value: string): value is RadarrAvailability {
	return (radarrAvailabilityModes as readonly string[]).includes(value);
}

export type ArrWatchlistRemoveAction = (typeof arrWatchlistRemoveActions)[number];

export function isArrWatchlistRemoveAction(value: string): value is ArrWatchlistRemoveAction {
	return (arrWatchlistRemoveActions as readonly string[]).includes(value);
}

export async function radarrConfigRow() {
	const [row] = await db.select().from(radarrConfig).where(eq(radarrConfig.id, 1)).limit(1);
	if (row) {
		if (!row.listToken) {
			const listToken = randomBytes(24).toString('hex');
			await db.update(radarrConfig).set({ listToken }).where(eq(radarrConfig.id, 1));
			return { ...row, listToken };
		}
		return row;
	}
	const listToken = randomBytes(24).toString('hex');
	await db.insert(radarrConfig).values({
		id: 1,
		minimumAvailability: 'released',
		searchOnAdd: true,
		syncIntervalMinutes: 30,
		listToken,
		lastSyncStatus: 'idle'
	});
	return radarrConfigRow();
}

export async function effectiveRadarrConnection(): Promise<RadarrConnection | null> {
	const row = await radarrConfigRow();
	const url = (row.url?.trim() || envUrl()).replace(/\/+$/, '');
	const apiKey = row.apiKey?.trim() || envKey();
	if (!url || !apiKey) return null;
	return { url, apiKey, allowInsecureTls: effectiveAllowInsecureTls(row.allowInsecureTls) };
}

export async function radarrAdminView() {
	const row = await radarrConfigRow();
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
		minimumAvailability: row.minimumAvailability,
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

export async function saveRadarrSettings(input: {
	url: string;
	apiKey: string;
	clearKey: boolean;
	allowInsecureTls: boolean;
	rootFolderPath: string;
	qualityProfileId: number | null;
	minimumAvailability: RadarrAvailability;
	watchlistRemoveAction: ArrWatchlistRemoveAction;
	searchOnAdd: boolean;
	syncIntervalMinutes: number;
}) {
	const row = await radarrConfigRow();
	const url = input.url.trim().replace(/\/+$/, '');
	await db
		.update(radarrConfig)
		.set({
			url: url || null,
			apiKey: input.clearKey ? null : input.apiKey.trim() || row.apiKey,
			allowInsecureTls: input.allowInsecureTls,
			rootFolderPath: input.rootFolderPath.trim() || null,
			qualityProfileId: input.qualityProfileId,
			minimumAvailability: input.minimumAvailability,
			watchlistRemoveAction: input.watchlistRemoveAction,
			searchOnAdd: input.searchOnAdd,
			syncIntervalMinutes: input.syncIntervalMinutes
		})
		.where(eq(radarrConfig.id, 1));
}

export async function regenerateRadarrListToken() {
	const listToken = randomBytes(24).toString('hex');
	await db.update(radarrConfig).set({ listToken }).where(eq(radarrConfig.id, 1));
	return listToken;
}
