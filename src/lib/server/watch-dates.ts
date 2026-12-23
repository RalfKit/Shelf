import type { DateChoice } from '#lib/media.js';
import { and, eq } from 'drizzle-orm';
import { db } from './db/index.js';
import { watchHistory } from './db/schema.js';

function parseInstant(value: string) {
	const date = new Date(value);
	return Number.isNaN(date.getTime()) ? null : date;
}

function releaseInstant(value: string | null | undefined) {
	if (!value) return null;
	const date = new Date(`${value.slice(0, 10)}T12:00:00`);
	return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function runtimeMs(minutes: number) {
	return Math.max(1, minutes) * 60_000;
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

function iso(ms: number) {
	return new Date(ms).toISOString();
}

function beforeUpper(runtimes: number[], tUpper: number) {
	const stamps = new Array<number>(runtimes.length);
	let cursor = tUpper;
	for (let index = runtimes.length - 1; index >= 0; index -= 1) {
		cursor -= runtimeMs(runtimes[index] ?? 45);
		if (index === runtimes.length - 1) cursor = Math.min(cursor, tUpper - 60_000);
		stamps[index] = cursor;
	}
	return stamps.map(iso);
}

function afterLower(runtimes: number[], tLower: number, now: number) {
	const stamps: number[] = [];
	let cursor = tLower;
	for (const runtime of runtimes) {
		cursor += runtimeMs(runtime);
		stamps.push(cursor);
	}
	if (stamps.length === 0) return [];
	if (stamps[stamps.length - 1] <= now && stamps[0] > tLower) return stamps.map(iso);
	return fitBetween(runtimes, tLower, Math.max(now, tLower + 60_000));
}

function fitBetween(runtimes: number[], tLower: number, tUpper: number) {
	if (runtimes.length === 1) return [iso(Math.round((tLower + tUpper) / 2))];

	const span = runtimes.reduce((sum, runtime) => sum + runtimeMs(runtime), 0);
	const margin = 60_000;
	if (tUpper - tLower >= span + margin * 2) {
		const slack = tUpper - tLower - span - margin * 2;
		let cursor = tLower + margin + slack / 2;
		return runtimes.map((runtime) => {
			cursor += runtimeMs(runtime);
			return iso(cursor);
		});
	}

	const step = (tUpper - tLower) / (runtimes.length + 1);
	return runtimes.map((_, index) => iso(tLower + step * (index + 1)));
}

export function reverseRuntimeTimestamps(runtimes: number[], end: Date): string[] {
	const stamps = new Array<string>(runtimes.length);
	let cursor = end.getTime();
	for (let index = runtimes.length - 1; index >= 0; index -= 1) {
		stamps[index] = iso(cursor);
		cursor -= runtimeMs(runtimes[index] ?? 45);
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
		const lower = choice.beforeId
			? parseInstant((await anchorTime(userId, choice.beforeId)) ?? '')
			: null;
		const upper = choice.afterId
			? parseInstant((await anchorTime(userId, choice.afterId)) ?? '')
			: null;
		const runtimes =
			options.runtimes.length === options.count
				? options.runtimes
				: Array.from({ length: options.count }, () => 45);
		if (lower && upper) return fitBetween(runtimes, lower.getTime(), upper.getTime());
		if (upper) return beforeUpper(runtimes, upper.getTime());
		if (lower) return afterLower(runtimes, lower.getTime(), Date.now());
		return Array.from({ length: options.count }, () => null);
	}

	const end =
		choice.mode === 'custom' && choice.customAt
			? (parseInstant(choice.customAt) ?? new Date())
			: new Date();

	if (options.count === 1) return [end.toISOString()];
	return reverseRuntimeTimestamps(options.runtimes, end);
}
