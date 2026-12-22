import type { DateChoice } from '#lib/media.js';
import { and, eq, isNotNull } from 'drizzle-orm';
import { db } from './db/index.js';
import { watchHistory } from './db/schema.js';

export type DatedAnchor = {
	id: number;
	titleId: number;
	watchedAt: string;
};

function parseInstant(value: string) {
	const date = new Date(value);
	return Number.isNaN(date.getTime()) ? null : date;
}

function releaseInstant(value: string | null | undefined) {
	if (!value) return null;
	const date = new Date(`${value.slice(0, 10)}T12:00:00`);
	return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export async function datedHistoryFor(userId: string) {
	return db
		.select({
			id: watchHistory.id,
			titleId: watchHistory.titleId,
			watchedAt: watchHistory.watchedAt
		})
		.from(watchHistory)
		.where(and(eq(watchHistory.userId, userId), isNotNull(watchHistory.watchedAt)))
		.orderBy(watchHistory.watchedAt, watchHistory.id);
}

async function anchorTime(userId: string, id: number | undefined) {
	if (!id) return null;
	const [row] = await db
		.select({ watchedAt: watchHistory.watchedAt })
		.from(watchHistory)
		.where(and(eq(watchHistory.userId, userId), eq(watchHistory.id, id)))
		.limit(1);
	return row?.watchedAt ?? null;
}

export async function resolveBetweenRange(userId: string, choice: DateChoice) {
	const start = (await anchorTime(userId, choice.beforeId)) ?? null;
	const end = (await anchorTime(userId, choice.afterId)) ?? null;
	const startMs = start ? parseInstant(start)?.getTime() : null;
	const endMs = end ? parseInstant(end)?.getTime() : Date.now();
	if (startMs === null && endMs === null) return null;
	const from = startMs ?? (endMs ?? Date.now()) - 24 * 60 * 60 * 1000;
	const to = endMs ?? Date.now();
	if (to <= from) return { start: from, end: from + 60_000 };
	return { start: from, end: to };
}

export function spacedTimestamps(count: number, start: number, end: number) {
	if (count <= 0) return [];
	const step = (end - start) / (count + 1);
	return Array.from({ length: count }, (_, index) => new Date(start + step * (index + 1)).toISOString());
}

export function reverseRuntimeTimestamps(
	runtimes: number[],
	end: Date
): string[] {
	const stamps = new Array<string>(runtimes.length);
	let cursor = end.getTime();
	for (let index = runtimes.length - 1; index >= 0; index -= 1) {
		stamps[index] = new Date(cursor).toISOString();
		cursor -= runtimes[index] * 60_000;
	}
	return stamps;
}

export async function timestampsForChoice(
	userId: string,
	choice: DateChoice,
	options: {
		count: number;
		runtimes: number[];
		releaseDates: (string | null)[];
	}
): Promise<(string | null)[]> {
	if (options.count <= 0) return [];

	if (choice.mode === 'unknown') return Array.from({ length: options.count }, () => null);

	if (choice.mode === 'release') {
		return options.releaseDates.map((value) => releaseInstant(value));
	}

	if (choice.mode === 'between') {
		const range = await resolveBetweenRange(userId, choice);
		if (!range) return Array.from({ length: options.count }, () => null);
		return spacedTimestamps(options.count, range.start, range.end);
	}

	const end =
		choice.mode === 'custom' && choice.customAt ? parseInstant(choice.customAt) ?? new Date() : new Date();

	if (options.count === 1) return [end.toISOString()];
	return reverseRuntimeTimestamps(options.runtimes, end);
}
