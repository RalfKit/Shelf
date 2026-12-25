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
