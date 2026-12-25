export const defaultWatchDuplicateWindowMinutes = 30;
export const maxWatchDuplicateWindowMinutes = 24 * 60;

export type WatchHistoryMatch = {
	id?: number;
	watchedAt: string | null;
	source?: string;
};

export function clampWatchDuplicateWindowMinutes(value: unknown) {
	const minutes = typeof value === 'number' ? value : Number(value);
	if (!Number.isInteger(minutes) || minutes < 0 || minutes > maxWatchDuplicateWindowMinutes) {
		return defaultWatchDuplicateWindowMinutes;
	}
	return minutes;
}

export function watchTimestampsWithinWindow(
	left: string | null,
	right: string | null,
	windowMinutes: number
) {
	if (!left || !right) return false;
	if (left === right) return true;
	const start = new Date(left).getTime();
	const end = new Date(right).getTime();
	if (Number.isNaN(start) || Number.isNaN(end)) return false;
	return Math.abs(start - end) <= windowMinutes * 60_000;
}

export function shouldSkipWatchInsert(
	existing: { watchedAt: string | null }[],
	watchedAt: string | null
) {
	if (watchedAt == null) return existing.some((row) => row.watchedAt == null);
	return existing.some((row) => row.watchedAt === watchedAt);
}

export function hasNearbyWatch(
	existing: { watchedAt: string | null }[],
	watchedAt: string | null,
	windowMinutes: number
) {
	if (shouldSkipWatchInsert(existing, watchedAt)) return true;
	if (!watchedAt) return false;
	return existing.some((row) =>
		watchTimestampsWithinWindow(row.watchedAt, watchedAt, windowMinutes)
	);
}

export function alreadyImportedWatch(
	rows: { watchedAt: string | null }[],
	lastPlayedAt: string | null,
	windowMinutes: number
) {
	if (!lastPlayedAt) return rows.length > 0;
	if (hasNearbyWatch(rows, lastPlayedAt, windowMinutes)) return true;
	const played = new Date(lastPlayedAt).getTime();
	if (Number.isNaN(played)) return rows.length > 0;
	return false;
}

export function nearbyJellyfinWatch(
	rows: WatchHistoryMatch[],
	lastPlayedAt: string,
	windowMinutes: number
) {
	let match: WatchHistoryMatch | null = null;
	for (const row of rows) {
		if (row.source !== 'jellyfin' || !row.watchedAt) continue;
		if (!watchTimestampsWithinWindow(row.watchedAt, lastPlayedAt, windowMinutes)) continue;
		if (!match?.watchedAt) {
			match = row;
			continue;
		}
		const current = new Date(row.watchedAt).getTime();
		const best = new Date(match.watchedAt).getTime();
		if (current > best || (current === best && (row.id ?? 0) < (match.id ?? 0))) match = row;
	}
	return match;
}
