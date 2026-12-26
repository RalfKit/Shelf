import { TRAKT_CLIENT_ID } from '$app/env/private';
import { eq } from 'drizzle-orm';
import {
	envBadgeActive,
	envConnectionConfigured,
	fieldSource,
	resetClientId,
	type ConfigSource
} from './connection-env.js';
import { db } from './db/index.js';
import { traktConfig, traktUserAuth } from './db/schema.js';

export type KeySource = ConfigSource;

function envClientId() {
	return TRAKT_CLIENT_ID.trim();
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
	if (!clientId) return null;
	return { clientId };
}

export async function traktAdminView() {
	const row = await traktConfigRow();
	const dbId = row.clientId?.trim() ?? '';
	const idSource = fieldSource(dbId, envClientId());
	const envConfigured = envConnectionConfigured({ clientId: envClientId() });
	return {
		clientId: dbId,
		envClientId: envClientId(),
		idSource,
		envConfigured,
		envActive: envBadgeActive({ envConfigured, idSource }),
		configured: Boolean(dbId || envClientId())
	};
}

export async function saveTraktSettings(input: { clientId: string; clearKey?: boolean }) {
	const row = await traktConfigRow();
	const clientId = input.clearKey
		? resetClientId(row.clientId, envClientId())
		: input.clientId.trim() || null;
	await db.update(traktConfig).set({ clientId }).where(eq(traktConfig.id, 1));
}

export async function traktUserAuthRow(userId: string) {
	const [row] = await db
		.select()
		.from(traktUserAuth)
		.where(eq(traktUserAuth.userId, userId))
		.limit(1);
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
	redirectUri: string;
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
			redirectUri: input.redirectUri,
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
				traktUsername: input.traktUsername,
				redirectUri: input.redirectUri
			}
		});
}

export async function disconnectTraktUser(userId: string) {
	await db.delete(traktUserAuth).where(eq(traktUserAuth.userId, userId));
}
