import { randomBytes } from 'node:crypto';
import { JELLYFIN_ALLOW_INSECURE_TLS, JELLYFIN_API_KEY, JELLYFIN_URL } from '$app/env/private';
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
import { jellyfinConfig } from './db/schema.js';
import type { JellyfinConnection } from './jellyfin.js';

export const syncIntervals = [0, 5, 15, 30, 60] as const;

export type KeySource = ConfigSource;

function envUrl() {
	return normalizeUrl(JELLYFIN_URL);
}

function envKey() {
	return JELLYFIN_API_KEY.trim();
}

function envTlsConfigured() {
	return envValueSet(JELLYFIN_ALLOW_INSECURE_TLS);
}

function envAllowsInsecureTls() {
	return parseEnvFlag(JELLYFIN_ALLOW_INSECURE_TLS);
}

export async function jellyfinConfigRow() {
	const [row] = await db.select().from(jellyfinConfig).where(eq(jellyfinConfig.id, 1)).limit(1);
	if (row) {
		if (!row.webhookSecret) {
			const webhookSecret = randomBytes(24).toString('hex');
			await db.update(jellyfinConfig).set({ webhookSecret }).where(eq(jellyfinConfig.id, 1));
			return { ...row, webhookSecret };
		}
		return row;
	}
	const webhookSecret = randomBytes(24).toString('hex');
	await db
		.insert(jellyfinConfig)
		.values({ id: 1, syncIntervalMinutes: 15, webhookSecret, lastSyncStatus: 'idle' });
	return jellyfinConfigRow();
}

export async function effectiveJellyfinConnection(): Promise<JellyfinConnection | null> {
	const row = await jellyfinConfigRow();
	return effectiveConnection({
		dbUrl: row.url,
		dbApiKey: row.apiKey,
		dbAllowInsecureTls: row.allowInsecureTls,
		envUrl: envUrl(),
		envApiKey: envKey(),
		envAllowInsecureTls: envAllowsInsecureTls()
	});
}

export async function jellyfinAdminView() {
	const row = await jellyfinConfigRow();
	const dbUrl = normalizeUrl(row.url);
	const dbKey = row.apiKey?.trim() ?? '';
	const keySource = fieldSource(dbKey, envKey());
	const urlSource = fieldSource(dbUrl, envUrl());
	const tls = tlsSource(row.allowInsecureTls, envTlsConfigured());
	const envConfigured = envConnectionConfigured({
		url: envUrl(),
		apiKey: envKey(),
		tls: JELLYFIN_ALLOW_INSECURE_TLS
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
		syncIntervalMinutes: row.syncIntervalMinutes,
		allowInsecureTls: effectiveAllowInsecureTls(row.allowInsecureTls, envAllowsInsecureTls()),
		webhookSecret: row.webhookSecret ?? '',
		serverId: row.serverId,
		serverName: row.serverName,
		lastSyncAt: row.lastSyncAt,
		lastSyncStatus: row.lastSyncStatus,
		lastSyncSummary: row.lastSyncSummary,
		lastSyncError: row.lastSyncError,
		configured: Boolean((dbUrl || envUrl()) && (dbKey || envKey()))
	};
}

export async function saveJellyfinSettings(input: {
	url: string;
	apiKey: string;
	syncIntervalMinutes: number;
	clearKey: boolean;
	allowInsecureTls: boolean;
}) {
	const row = await jellyfinConfigRow();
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
			.update(jellyfinConfig)
			.set({
				...reset,
				syncIntervalMinutes: input.syncIntervalMinutes
			})
			.where(eq(jellyfinConfig.id, 1));
		return;
	}
	await db
		.update(jellyfinConfig)
		.set({
			url: normalizeUrl(input.url) || null,
			apiKey: input.apiKey.trim() || row.apiKey,
			syncIntervalMinutes: input.syncIntervalMinutes,
			allowInsecureTls: nextAllowInsecureTls({
				submitted: input.allowInsecureTls,
				current: row.allowInsecureTls,
				envValue: envAllowsInsecureTls(),
				envConfigured: envTlsConfigured()
			})
		})
		.where(eq(jellyfinConfig.id, 1));
}

export async function regenerateWebhookSecret() {
	const webhookSecret = randomBytes(24).toString('hex');
	await db.update(jellyfinConfig).set({ webhookSecret }).where(eq(jellyfinConfig.id, 1));
	return webhookSecret;
}
