import { randomBytes } from 'node:crypto';
import { SONARR_ALLOW_INSECURE_TLS, SONARR_API_KEY, SONARR_URL } from '$app/env/private';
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
	sonarrConfig,
	sonarrMonitorModes
} from './db/schema.js';
import type { ArrWatchedAction, ArrWatchlistRemoveAction } from './radarr-config.js';
import type { SonarrConnection } from './sonarr.js';

export const sonarrSyncIntervals = [0, 15, 30, 60] as const;
export type SonarrMonitor = (typeof sonarrMonitorModes)[number];
export type KeySource = ConfigSource;

function envUrl() {
	return normalizeUrl(SONARR_URL);
}

function envKey() {
	return SONARR_API_KEY.trim();
}

function envTlsConfigured() {
	return envValueSet(SONARR_ALLOW_INSECURE_TLS);
}

function envAllowsInsecureTls() {
	return parseEnvFlag(SONARR_ALLOW_INSECURE_TLS);
}

export function isSonarrMonitor(value: string): value is SonarrMonitor {
	return (sonarrMonitorModes as readonly string[]).includes(value);
}

export function isArrWatchlistRemoveAction(value: string): value is ArrWatchlistRemoveAction {
	return (arrWatchlistRemoveActions as readonly string[]).includes(value);
}

export function isArrWatchedAction(value: string): value is ArrWatchedAction {
	return (arrWatchedActions as readonly string[]).includes(value);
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
	return effectiveConnection({
		dbUrl: row.url,
		dbApiKey: row.apiKey,
		dbAllowInsecureTls: row.allowInsecureTls,
		envUrl: envUrl(),
		envApiKey: envKey(),
		envAllowInsecureTls: envAllowsInsecureTls()
	});
}

export async function sonarrAdminView() {
	const row = await sonarrConfigRow();
	const dbUrl = normalizeUrl(row.url);
	const dbKey = row.apiKey?.trim() ?? '';
	const keySource = fieldSource(dbKey, envKey());
	const urlSource = fieldSource(dbUrl, envUrl());
	const tls = tlsSource(row.allowInsecureTls, envTlsConfigured());
	const envConfigured = envConnectionConfigured({
		url: envUrl(),
		apiKey: envKey(),
		tls: SONARR_ALLOW_INSECURE_TLS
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
		defaultMonitor: row.defaultMonitor,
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

export async function saveSonarrSettings(input: {
	url: string;
	apiKey: string;
	clearKey: boolean;
	allowInsecureTls: boolean;
	rootFolderPath: string;
	qualityProfileId: number | null;
	defaultMonitor: SonarrMonitor;
	watchlistRemoveAction: ArrWatchlistRemoveAction;
	watchedAction: ArrWatchedAction;
	searchOnAdd: boolean;
	syncIntervalMinutes: number;
}) {
	const row = await sonarrConfigRow();
	const preserved = {
		rootFolderPath: input.rootFolderPath.trim() || null,
		qualityProfileId: input.qualityProfileId,
		defaultMonitor: input.defaultMonitor,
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
			.update(sonarrConfig)
			.set({ ...reset, ...preserved })
			.where(eq(sonarrConfig.id, 1));
		return;
	}
	await db
		.update(sonarrConfig)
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
		.where(eq(sonarrConfig.id, 1));
}

export async function regenerateSonarrListToken() {
	const listToken = randomBytes(24).toString('hex');
	await db.update(sonarrConfig).set({ listToken }).where(eq(sonarrConfig.id, 1));
	return listToken;
}
