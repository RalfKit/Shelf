import { TRAKT_CLIENT_ID, TRAKT_CLIENT_SECRET } from '$app/env/private';
import { eq } from 'drizzle-orm';
import { db } from './db/index.js';
import { traktConfig, traktDevicePending, traktUserAuth } from './db/schema.js';

export type KeySource = 'env' | 'db' | 'none';

function envClientId() {
	return TRAKT_CLIENT_ID.trim();
}

function envClientSecret() {
	return TRAKT_CLIENT_SECRET.trim();
}

export async function traktConfigRow() {
	const [row] = await db.select().from(traktConfig).where(eq(traktConfig.id, 1)).limit(1);
	if (row) return row;
	await db.insert(traktConfig).values({ id: 1 });
	return traktConfigRow();
}

export async function effectiveTraktApp() {
	const row = await traktConfigRow();
	const clientId = row.clientId?.trim() || envClientId();
	const clientSecret = row.clientSecret?.trim() || envClientSecret();
	if (!clientId || !clientSecret) return null;
	return { clientId, clientSecret };
}

export async function traktAdminView() {
	const row = await traktConfigRow();
	const dbId = row.clientId?.trim() ?? '';
	const dbSecret = row.clientSecret?.trim() ?? '';
	const idSource: KeySource = dbId ? 'db' : envClientId() ? 'env' : 'none';
	const secretSource: KeySource = dbSecret ? 'db' : envClientSecret() ? 'env' : 'none';
	return {
		clientId: dbId || envClientId(),
		idSource,
		secretSet: secretSource !== 'none',
		secretSource,
		envConfigured: Boolean(envClientId() && envClientSecret()),
		configured: Boolean((dbId || envClientId()) && (dbSecret || envClientSecret()))
	};
}

export async function saveTraktSettings(input: {
	clientId: string;
	clientSecret: string;
	clearSecret: boolean;
}) {
	const row = await traktConfigRow();
	await db
		.update(traktConfig)
		.set({
			clientId: input.clientId.trim() || null,
			clientSecret: input.clearSecret ? null : input.clientSecret.trim() || row.clientSecret
		})
		.where(eq(traktConfig.id, 1));
}

export async function traktUserAuthRow(userId: string) {
	const [row] = await db.select().from(traktUserAuth).where(eq(traktUserAuth.userId, userId)).limit(1);
	return row ?? null;
}

export async function traktSettingsView(userId: string) {
	const app = await effectiveTraktApp();
	const auth = await traktUserAuthRow(userId);
	return {
		configured: Boolean(app),
		connected: Boolean(auth),
		username: auth?.traktUsername ?? null,
		connectedAt: auth?.connectedAt ?? null,
		lastImportAt: auth?.lastImportAt ?? null,
		lastImportStatus: auth?.lastImportStatus ?? 'idle',
		lastImportSummary: auth?.lastImportSummary ?? null,
		lastImportError: auth?.lastImportError ?? null
	};
}

export async function saveTraktUserAuth(input: {
	userId: string;
	accessToken: string;
	refreshToken: string;
	expiresAt: string;
	traktUsername: string | null;
}) {
	const existing = await traktUserAuthRow(input.userId);
	const connectedAt = existing?.connectedAt ?? new Date().toISOString();
	await db
		.insert(traktUserAuth)
		.values({
			userId: input.userId,
			accessToken: input.accessToken,
			refreshToken: input.refreshToken,
			expiresAt: input.expiresAt,
			traktUsername: input.traktUsername,
			connectedAt,
			lastImportStatus: existing?.lastImportStatus ?? 'idle',
			lastImportAt: existing?.lastImportAt,
			lastImportSummary: existing?.lastImportSummary,
			lastImportError: existing?.lastImportError
		})
		.onConflictDoUpdate({
			target: traktUserAuth.userId,
			set: {
				accessToken: input.accessToken,
				refreshToken: input.refreshToken,
				expiresAt: input.expiresAt,
				traktUsername: input.traktUsername
			}
		});
}

export async function disconnectTraktUser(userId: string) {
	await db.delete(traktDevicePending).where(eq(traktDevicePending.userId, userId));
	await db.delete(traktUserAuth).where(eq(traktUserAuth.userId, userId));
}

export async function saveTraktDevicePending(input: {
	userId: string;
	deviceCode: string;
	expiresAt: string;
	intervalSeconds: number;
}) {
	await db
		.insert(traktDevicePending)
		.values(input)
		.onConflictDoUpdate({
			target: traktDevicePending.userId,
			set: {
				deviceCode: input.deviceCode,
				expiresAt: input.expiresAt,
				intervalSeconds: input.intervalSeconds
			}
		});
}

export async function traktDevicePendingRow(userId: string) {
	const [row] = await db
		.select()
		.from(traktDevicePending)
		.where(eq(traktDevicePending.userId, userId))
		.limit(1);
	return row ?? null;
}

export async function clearTraktDevicePending(userId: string) {
	await db.delete(traktDevicePending).where(eq(traktDevicePending.userId, userId));
}
