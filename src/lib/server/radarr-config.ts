import { randomBytes } from 'node:crypto';
import { RADARR_ALLOW_INSECURE_TLS, RADARR_API_KEY, RADARR_URL } from '$app/env/private';
import { eq } from 'drizzle-orm';
import {
	effectiveAllowInsecureTls,
	effectiveConnection,
	envBadgeActive,
	envConnectionConfigured,
	envValueSet,
	fieldSource,
	nextAllowInsecureTls,
	normalizeUrl,
	parseEnvFlag,
	resetConnectionOverrides,
	tlsSource,
	type ConfigSource
} from './connection-env.js';
import { db } from './db/index.js';
import {
	arrWatchedActions,
	arrWatchlistRemoveActions,
	radarrAvailabilityModes,
	radarrConfig
} from './db/schema.js';
import type { RadarrAvailability, RadarrConnection } from './radarr.js';

export const radarrSyncIntervals = [0, 15, 30, 60] as const;
export type KeySource = ConfigSource;

function envUrl() {
	return normalizeUrl(RADARR_URL);
}

function envKey() {
	return RADARR_API_KEY.trim();
}

function envTlsConfigured() {
	return envValueSet(RADARR_ALLOW_INSECURE_TLS);
}

function envAllowsInsecureTls() {
	return parseEnvFlag(RADARR_ALLOW_INSECURE_TLS);
}

export function isRadarrAvailability(value: string): value is RadarrAvailability {
	return (radarrAvailabilityModes as readonly string[]).includes(value);
}

export type ArrWatchlistRemoveAction = (typeof arrWatchlistRemoveActions)[number];

export function isArrWatchlistRemoveAction(value: string): value is ArrWatchlistRemoveAction {
	return (arrWatchlistRemoveActions as readonly string[]).includes(value);
}

export type ArrWatchedAction = (typeof arrWatchedActions)[number];

export function isArrWatchedAction(value: string): value is ArrWatchedAction {
	return (arrWatchedActions as readonly string[]).includes(value);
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
	return effectiveConnection({
		dbUrl: row.url,
		dbApiKey: row.apiKey,
		dbAllowInsecureTls: row.allowInsecureTls,
		envUrl: envUrl(),
		envApiKey: envKey(),
		envAllowInsecureTls: envAllowsInsecureTls()
	});
}

export async function radarrAdminView() {
	const row = await radarrConfigRow();
	const dbUrl = normalizeUrl(row.url);
	const dbKey = row.apiKey?.trim() ?? '';
	const keySource = fieldSource(dbKey, envKey());
	const urlSource = fieldSource(dbUrl, envUrl());
	const tls = tlsSource(row.allowInsecureTls, envTlsConfigured());
	const envConfigured = envConnectionConfigured({
		url: envUrl(),
		apiKey: envKey(),
		tls: RADARR_ALLOW_INSECURE_TLS
	});
	return {
		url: dbUrl,
		envUrl: envUrl(),
		urlSource,
		keySet: keySource !== 'none',
		keySource,
		tlsSource: tls,
		envConfigured,
		envActive: envBadgeActive({ envConfigured, urlSource, keySource }),
		allowInsecureTls: effectiveAllowInsecureTls(row.allowInsecureTls, envAllowsInsecureTls()),
		rootFolderPath: row.rootFolderPath ?? '',
		qualityProfileId: row.qualityProfileId,
		minimumAvailability: row.minimumAvailability,
		watchlistRemoveAction: row.watchlistRemoveAction,
		watchedAction: row.watchedAction,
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
	watchedAction: ArrWatchedAction;
	searchOnAdd: boolean;
	syncIntervalMinutes: number;
}) {
	const row = await radarrConfigRow();
	const preserved = {
		rootFolderPath: input.rootFolderPath.trim() || null,
		qualityProfileId: input.qualityProfileId,
		minimumAvailability: input.minimumAvailability,
		watchlistRemoveAction: input.watchlistRemoveAction,
		watchedAction: input.watchedAction,
		searchOnAdd: input.searchOnAdd,
		syncIntervalMinutes: input.syncIntervalMinutes
	};
	if (input.clearKey) {
		const reset = resetConnectionOverrides({
			dbUrl: row.url,
			dbApiKey: row.apiKey,
			dbAllowInsecureTls: row.allowInsecureTls,
			envUrl: envUrl(),
			envApiKey: envKey(),
			envTlsConfigured: envTlsConfigured()
		});
		await db
			.update(radarrConfig)
			.set({ ...reset, ...preserved })
			.where(eq(radarrConfig.id, 1));
		return;
	}
	await db
		.update(radarrConfig)
		.set({
			url: normalizeUrl(input.url) || null,
			apiKey: input.apiKey.trim() || row.apiKey,
			allowInsecureTls: nextAllowInsecureTls({
				submitted: input.allowInsecureTls,
				current: row.allowInsecureTls,
				envValue: envAllowsInsecureTls(),
				envConfigured: envTlsConfigured()
			}),
			...preserved
		})
		.where(eq(radarrConfig.id, 1));
}

export async function regenerateRadarrListToken() {
	const listToken = randomBytes(24).toString('hex');
	await db.update(radarrConfig).set({ listToken }).where(eq(radarrConfig.id, 1));
	return listToken;
}
