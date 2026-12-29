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

export function jellyfinPlayAlreadyHandled(
	handled: { lastPlayedAt: string | null } | null | undefined,
	lastPlayedAt: string | null,
	windowMinutes: number
) {
	if (!handled) return false;
	if (!lastPlayedAt) return true;
	if (!handled.lastPlayedAt) return false;
	if (handled.lastPlayedAt === lastPlayedAt) return true;
	if (watchTimestampsWithinWindow(handled.lastPlayedAt, lastPlayedAt, windowMinutes)) return true;
	const incoming = new Date(lastPlayedAt).getTime();
	const previous = new Date(handled.lastPlayedAt).getTime();
	if (Number.isNaN(incoming) || Number.isNaN(previous)) return true;
	return incoming <= previous;
}

export function shouldAdvanceJellyfinHandledPlay(current: string | null, incoming: string | null) {
	if (incoming == null) return current == null;
	if (current == null) return true;
	if (current === incoming) return false;
	const next = new Date(incoming).getTime();
	const previous = new Date(current).getTime();
	if (Number.isNaN(next) || Number.isNaN(previous)) return incoming !== current;
	return next > previous;
}

export function watchedOnCalendarDay(watchedAt: string | null, day: string) {
	if (!watchedAt) return false;
	if (watchedAt.slice(0, 10) === day) return true;
	const date = new Date(watchedAt);
	if (Number.isNaN(date.getTime())) return false;
	if (date.toISOString().slice(0, 10) === day) return true;
	const local = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
	return local === day;
}

export function shouldSkipNetflixWatch(
	existing: { watchedAt: string | null }[],
	day: string,
	watchedAt: string,
	windowMinutes: number
) {
	if (existing.some((row) => watchedOnCalendarDay(row.watchedAt, day))) return true;
	return hasNearbyWatch(existing, watchedAt, windowMinutes);
}

export type ExistingImportedWatch = {
	id: number;
	watchedAt: string | null;
};

export type ImportedWatchDecision =
	{ action: 'skip' } | { action: 'insert' } | { action: 'update'; id: number };

export function decideImportedWatch(input: {
	existing: ExistingImportedWatch[];
	watchedAt: string | null;
	replaceUndated: boolean;
	duplicate: boolean;
}): ImportedWatchDecision {
	if (input.duplicate) return { action: 'skip' };
	if (input.watchedAt && input.existing.some((row) => row.watchedAt === input.watchedAt)) {
		return { action: 'skip' };
	}
	if (!input.replaceUndated || !input.watchedAt) return { action: 'insert' };
	const undated = input.existing.find((row) => row.watchedAt == null);
	if (!undated) return { action: 'insert' };
	return { action: 'update', id: undated.id };
}

export function importSummaryWithUndatedUpdates(summary: string, updated: number) {
	if (updated <= 0) return summary;
	return `${summary}, ${updated} ohne Datum aktualisiert`;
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
