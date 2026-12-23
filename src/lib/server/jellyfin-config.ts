import { randomBytes } from 'node:crypto';
import { JELLYFIN_ALLOW_INSECURE_TLS, JELLYFIN_API_KEY, JELLYFIN_URL } from '$app/env/private';
import { eq } from 'drizzle-orm';
import { db } from './db/index.js';
import { jellyfinConfig } from './db/schema.js';
import type { JellyfinConnection } from './jellyfin.js';

export const syncIntervals = [0, 5, 15, 30, 60] as const;

export type KeySource = 'env' | 'db' | 'none';

function envUrl() {
	return JELLYFIN_URL.trim().replace(/\/+$/, '');
}

function envKey() {
	return JELLYFIN_API_KEY.trim();
}

function envAllowsInsecureTls() {
	return /^(1|true|yes)$/i.test(JELLYFIN_ALLOW_INSECURE_TLS.trim());
}

function effectiveAllowInsecureTls(value: boolean | null | undefined) {
	if (value === true || value === false) return value;
	return envAllowsInsecureTls();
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
	const url = (row.url?.trim() || envUrl()).replace(/\/+$/, '');
	const apiKey = row.apiKey?.trim() || envKey();
	if (!url || !apiKey) return null;
	return { url, apiKey, allowInsecureTls: effectiveAllowInsecureTls(row.allowInsecureTls) };
}

export async function jellyfinAdminView() {
	const row = await jellyfinConfigRow();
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
		syncIntervalMinutes: row.syncIntervalMinutes,
		allowInsecureTls: effectiveAllowInsecureTls(row.allowInsecureTls),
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
	const url = input.url.trim().replace(/\/+$/, '');
	await db
		.update(jellyfinConfig)
		.set({
			url: url || null,
			apiKey: input.clearKey ? null : input.apiKey.trim() || row.apiKey,
			syncIntervalMinutes: input.syncIntervalMinutes,
			allowInsecureTls: input.allowInsecureTls
		})
		.where(eq(jellyfinConfig.id, 1));
}

export async function regenerateWebhookSecret() {
	const webhookSecret = randomBytes(24).toString('hex');
	await db.update(jellyfinConfig).set({ webhookSecret }).where(eq(jellyfinConfig.id, 1));
	return webhookSecret;
}
