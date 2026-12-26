import { and, eq, isNull } from 'drizzle-orm';
import type { NodeSQLiteDatabase } from 'drizzle-orm/node-sqlite';
import { watchHistory } from './db/schema.js';
import { yieldLoop } from './file-import.js';
import {
	decideImportedWatch,
	type ExistingImportedWatch,
	type ImportedWatchDecision
} from './watch-insert.js';

type Database = NodeSQLiteDatabase;

export type ImportedWatchRow = ExistingImportedWatch;

export type HistoryInsert = {
	userId: string;
	titleId: number;
	seasonNumber: number | null;
	episodeNumber: number | null;
	watchedAt: string | null;
	source: 'trakt' | 'sofa' | 'netflix';
	createdAt: string;
};

export type HistoryUpdate = {
	id: number;
	watchedAt: string;
	source: 'trakt' | 'sofa' | 'netflix';
};

export function historyKey(
	titleId: number,
	seasonNumber: number | null,
	episodeNumber: number | null
) {
	return `${titleId}:${seasonNumber ?? ''}:${episodeNumber ?? ''}`;
}

export function queueImportedWatch(input: {
	existing: ImportedWatchRow[];
	watchedAt: string | null;
	replaceUndated: boolean;
	duplicate: boolean;
}): ImportedWatchDecision {
	return decideImportedWatch(input);
}

export function rememberImportedWatch(
	existing: ImportedWatchRow[],
	decision: ImportedWatchDecision,
	watchedAt: string | null
) {
	if (decision.action === 'update') {
		const row = existing.find((entry) => entry.id === decision.id);
		if (row) row.watchedAt = watchedAt;
		return;
	}
	if (decision.action === 'insert') {
		existing.push({ id: 0, watchedAt });
	}
}

function isUniqueConstraintError(cause: unknown) {
	let current: unknown = cause;
	for (let depth = 0; depth < 5 && current && typeof current === 'object'; depth += 1) {
		const code = 'code' in current ? String(current.code) : '';
		const errcode = 'errcode' in current ? Number(current.errcode) : Number.NaN;
		const errstr = 'errstr' in current ? String(current.errstr) : '';
		const message = current instanceof Error ? current.message : String(current);
		if (
			code.includes('CONSTRAINT') ||
			errcode === 2067 ||
			errcode === 1555 ||
			errstr.includes('constraint failed') ||
			message.includes('UNIQUE constraint failed') ||
			message.includes('constraint failed')
		) {
			return true;
		}
		current = 'cause' in current ? current.cause : null;
	}
	return false;
}

function sameEpisode(seasonNumber: number | null, episodeNumber: number | null) {
	return and(
		seasonNumber == null
			? isNull(watchHistory.seasonNumber)
			: eq(watchHistory.seasonNumber, seasonNumber),
		episodeNumber == null
			? isNull(watchHistory.episodeNumber)
			: eq(watchHistory.episodeNumber, episodeNumber)
	);
}

export async function persistImportedWatchUpdates(updates: HistoryUpdate[], database: Database) {
	let updated = 0;
	for (const row of updates) {
		const [current] = await database
			.select({
				id: watchHistory.id,
				userId: watchHistory.userId,
				titleId: watchHistory.titleId,
				seasonNumber: watchHistory.seasonNumber,
				episodeNumber: watchHistory.episodeNumber,
				watchedAt: watchHistory.watchedAt
			})
			.from(watchHistory)
			.where(eq(watchHistory.id, row.id))
			.limit(1);
		if (!current || current.watchedAt != null) continue;

		const [conflict] = await database
			.select({ id: watchHistory.id })
			.from(watchHistory)
			.where(
				and(
					eq(watchHistory.userId, current.userId),
					eq(watchHistory.titleId, current.titleId),
					sameEpisode(current.seasonNumber, current.episodeNumber),
					eq(watchHistory.watchedAt, row.watchedAt)
				)
			)
			.limit(1);
		if (conflict) continue;

		try {
			const result = await database
				.update(watchHistory)
				.set({ watchedAt: row.watchedAt, source: row.source })
				.where(and(eq(watchHistory.id, row.id), isNull(watchHistory.watchedAt)));
			if (Number(result.changes ?? 0) > 0) updated += 1;
		} catch (cause) {
			if (!isUniqueConstraintError(cause)) throw cause;
		}
	}
	return updated;
}

export async function persistImportedWatchInserts(inserts: HistoryInsert[], database: Database) {
	for (let index = 0; index < inserts.length; index += 50) {
		await database
			.insert(watchHistory)
			.values(inserts.slice(index, index + 50))
			.onConflictDoNothing();
		await yieldLoop();
	}
}
