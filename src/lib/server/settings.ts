import { eq } from 'drizzle-orm';
import { db, dedupeWatchHistory } from './db/index.js';
import { settings } from './db/schema';
import {
	clampWatchDuplicateWindowMinutes,
	defaultWatchDuplicateWindowMinutes,
	maxWatchDuplicateWindowMinutes
} from './watch-insert.js';

export async function registrationOpen() {
	const [row] = await db
		.select({ openRegistration: settings.openRegistration })
		.from(settings)
		.where(eq(settings.id, 1))
		.limit(1);
	return row?.openRegistration === true;
}

export async function setRegistrationOpen(open: boolean) {
	await db.update(settings).set({ openRegistration: open }).where(eq(settings.id, 1));
}

export async function watchDuplicateWindowMinutes() {
	const [row] = await db
		.select({ watchDuplicateWindowMinutes: settings.watchDuplicateWindowMinutes })
		.from(settings)
		.where(eq(settings.id, 1))
		.limit(1);
	return clampWatchDuplicateWindowMinutes(
		row?.watchDuplicateWindowMinutes ?? defaultWatchDuplicateWindowMinutes
	);
}

export function parseWatchDuplicateWindowMinutes(value: unknown) {
	const minutes = typeof value === 'number' ? value : Number(String(value ?? '').trim());
	if (!Number.isInteger(minutes) || minutes < 0 || minutes > maxWatchDuplicateWindowMinutes) {
		return null;
	}
	return minutes;
}

export async function setWatchDuplicateWindowMinutes(minutes: number) {
	await db.update(settings).set({ watchDuplicateWindowMinutes: minutes }).where(eq(settings.id, 1));
	dedupeWatchHistory();
}

export const defaultTmdbRefreshActiveDays = 14;
export const defaultTmdbRefreshEndedDays = 90;
export const defaultTmdbRefreshOtherDays = 45;
export const maxTmdbRefreshDays = 3650;

export type TmdbRefreshIntervals = {
	activeDays: number;
	endedDays: number;
	otherDays: number;
};

function clampRefreshDays(value: number | null | undefined, fallback: number) {
	if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) return fallback;
	return Math.min(value, maxTmdbRefreshDays);
}

export async function tmdbRefreshIntervals(): Promise<TmdbRefreshIntervals> {
	const [row] = await db
		.select({
			activeDays: settings.tmdbRefreshActiveDays,
			endedDays: settings.tmdbRefreshEndedDays,
			otherDays: settings.tmdbRefreshOtherDays
		})
		.from(settings)
		.where(eq(settings.id, 1))
		.limit(1);
	return {
		activeDays: clampRefreshDays(row?.activeDays, defaultTmdbRefreshActiveDays),
		endedDays: clampRefreshDays(row?.endedDays, defaultTmdbRefreshEndedDays),
		otherDays: clampRefreshDays(row?.otherDays, defaultTmdbRefreshOtherDays)
	};
}

export function parseTmdbRefreshDays(value: unknown) {
	const days = typeof value === 'number' ? value : Number(String(value ?? '').trim());
	if (!Number.isInteger(days) || days < 0 || days > maxTmdbRefreshDays) return null;
	return days;
}

export async function setTmdbRefreshIntervals(intervals: TmdbRefreshIntervals) {
	await db
		.update(settings)
		.set({
			tmdbRefreshActiveDays: intervals.activeDays,
			tmdbRefreshEndedDays: intervals.endedDays,
			tmdbRefreshOtherDays: intervals.otherDays
		})
		.where(eq(settings.id, 1));
}
