import { and, eq } from 'drizzle-orm';
import { db } from './db/index.js';
import { sonarrPendingAdds, titles, watchlist } from './db/schema.js';

export async function rememberSonarrPendingAdd(tmdbId: number, userId: string) {
	await db
		.insert(sonarrPendingAdds)
		.values({ tmdbId, userId, createdAt: new Date().toISOString() })
		.onConflictDoNothing();
}

export async function clearSonarrPendingAdd(tmdbId: number) {
	await db.delete(sonarrPendingAdds).where(eq(sonarrPendingAdds.tmdbId, tmdbId));
}

export async function listSonarrPendingAdds() {
	return db.select().from(sonarrPendingAdds);
}

export async function sonarrPendingAdd(tmdbId: number) {
	const [row] = await db
		.select()
		.from(sonarrPendingAdds)
		.where(eq(sonarrPendingAdds.tmdbId, tmdbId))
		.limit(1);
	return row ?? null;
}

export async function watchlistUserForPendingSeries(tmdbId: number, preferredUserId: string) {
	const [title] = await db
		.select({ id: titles.id })
		.from(titles)
		.where(and(eq(titles.kind, 'series'), eq(titles.tmdbId, tmdbId)))
		.limit(1);
	if (!title) return null;
	const listed = await db
		.select({ userId: watchlist.userId })
		.from(watchlist)
		.where(eq(watchlist.titleId, title.id));
	if (listed.length === 0) return null;
	return listed.some((row) => row.userId === preferredUserId) ? preferredUserId : listed[0].userId;
}
