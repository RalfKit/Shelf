import { and, eq } from 'drizzle-orm';
import type { NodeSQLiteDatabase } from 'drizzle-orm/node-sqlite';
import { fileImportSources, fileImportStatus, type FileImportSource } from './db/schema.js';

export type { FileImportSource };

export const fileImportStatuses = ['idle', 'ok', 'error'] as const;
export type FileImportStatusValue = (typeof fileImportStatuses)[number];

export type FileImportStatusView = {
	lastImportAt: string | null;
	lastImportStatus: FileImportStatusValue;
	lastImportSummary: string | null;
	lastImportError: string | null;
};

const idleStatus: FileImportStatusView = {
	lastImportAt: null,
	lastImportStatus: 'idle',
	lastImportSummary: null,
	lastImportError: null
};

type Database = NodeSQLiteDatabase;

export function isFileImportSource(value: string): value is FileImportSource {
	return (fileImportSources as readonly string[]).includes(value);
}

export async function fileImportStatusView(
	userId: string,
	source: FileImportSource,
	database: Database
): Promise<FileImportStatusView> {
	const [row] = await database
		.select({
			lastImportAt: fileImportStatus.lastImportAt,
			lastImportStatus: fileImportStatus.lastImportStatus,
			lastImportSummary: fileImportStatus.lastImportSummary,
			lastImportError: fileImportStatus.lastImportError
		})
		.from(fileImportStatus)
		.where(and(eq(fileImportStatus.userId, userId), eq(fileImportStatus.source, source)))
		.limit(1);
	if (!row) return idleStatus;
	return {
		lastImportAt: row.lastImportAt,
		lastImportStatus:
			row.lastImportStatus === 'ok' || row.lastImportStatus === 'error'
				? row.lastImportStatus
				: 'idle',
		lastImportSummary: row.lastImportSummary,
		lastImportError: row.lastImportError
	};
}

export async function saveFileImportStatus(
	userId: string,
	source: FileImportSource,
	input: {
		status: Exclude<FileImportStatusValue, 'idle'>;
		summary: string | null;
		error: string | null;
		at?: string;
	},
	database: Database
) {
	const lastImportAt = input.at ?? new Date().toISOString();
	await database
		.insert(fileImportStatus)
		.values({
			userId,
			source,
			lastImportAt,
			lastImportStatus: input.status,
			lastImportSummary: input.summary,
			lastImportError: input.error
		})
		.onConflictDoUpdate({
			target: [fileImportStatus.userId, fileImportStatus.source],
			set: {
				lastImportAt,
				lastImportStatus: input.status,
				lastImportSummary: input.summary,
				lastImportError: input.error
			}
		});
	return lastImportAt;
}
