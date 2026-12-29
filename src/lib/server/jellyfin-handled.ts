import { and, eq, isNull } from 'drizzle-orm';
import { db } from './db/index.js';
import { jellyfinHandledPlays } from './db/schema.js';
import { shouldAdvanceJellyfinHandledPlay } from './watch-insert.js';

export type JellyfinHandledPlay = {
	titleId: number;
	seasonNumber: number | null;
	episodeNumber: number | null;
	lastPlayedAt: string | null;
};

export function jellyfinHandledPlayKey(
	titleId: number,
	seasonNumber: number | null,
	episodeNumber: number | null
) {
	return `${titleId}:${seasonNumber ?? ''}:${episodeNumber ?? ''}`;
}

function sameEpisode(seasonNumber: number | null, episodeNumber: number | null) {
	return and(
		seasonNumber == null
			? isNull(jellyfinHandledPlays.seasonNumber)
			: eq(jellyfinHandledPlays.seasonNumber, seasonNumber),
		episodeNumber == null
			? isNull(jellyfinHandledPlays.episodeNumber)
			: eq(jellyfinHandledPlays.episodeNumber, episodeNumber)
	);
}

export async function loadJellyfinHandledPlays(userId: string) {
	const rows = await db
		.select({
			titleId: jellyfinHandledPlays.titleId,
			seasonNumber: jellyfinHandledPlays.seasonNumber,
			episodeNumber: jellyfinHandledPlays.episodeNumber,
			lastPlayedAt: jellyfinHandledPlays.lastPlayedAt
		})
		.from(jellyfinHandledPlays)
		.where(eq(jellyfinHandledPlays.userId, userId));
	const handled = new Map<string, JellyfinHandledPlay>();
	for (const row of rows) {
		handled.set(jellyfinHandledPlayKey(row.titleId, row.seasonNumber, row.episodeNumber), row);
	}
	return handled;
}

export async function rememberJellyfinHandledPlay(
	userId: string,
	play: JellyfinHandledPlay,
	handledAt = new Date().toISOString()
) {
	const [existing] = await db
		.select({
			lastPlayedAt: jellyfinHandledPlays.lastPlayedAt
		})
		.from(jellyfinHandledPlays)
		.where(
			and(
				eq(jellyfinHandledPlays.userId, userId),
				eq(jellyfinHandledPlays.titleId, play.titleId),
				sameEpisode(play.seasonNumber, play.episodeNumber)
			)
		)
		.limit(1);

	if (!existing) {
		await db.insert(jellyfinHandledPlays).values({
			userId,
			titleId: play.titleId,
			seasonNumber: play.seasonNumber,
			episodeNumber: play.episodeNumber,
			lastPlayedAt: play.lastPlayedAt,
			handledAt
		});
		return;
	}

	if (!shouldAdvanceJellyfinHandledPlay(existing.lastPlayedAt, play.lastPlayedAt)) return;

	await db
		.update(jellyfinHandledPlays)
		.set({ lastPlayedAt: play.lastPlayedAt, handledAt })
		.where(
			and(
				eq(jellyfinHandledPlays.userId, userId),
				eq(jellyfinHandledPlays.titleId, play.titleId),
				sameEpisode(play.seasonNumber, play.episodeNumber)
			)
		);
}
