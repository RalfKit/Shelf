import { db } from '#lib/server/db/index.js';
import { user } from '#lib/server/db/schema.js';
import { mediaFilter, searchTmdb, tmdbConfigured, tmdbLanguage, type SearchHit } from '#lib/server/tmdb.js';
import { error, redirect } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
	if (!locals.user) redirect(303, '/login');

	const q = (url.searchParams.get('q') ?? '').trim();
	const type = mediaFilter(url.searchParams.get('type'));
	const [row] = await db
		.select({ metadataLanguage: user.metadataLanguage })
		.from(user)
		.where(eq(user.id, locals.user.id))
		.limit(1);
	if (!row) error(401, 'Nicht angemeldet');

	if (!tmdbConfigured()) {
		return { q, type, configured: false, results: [] as SearchHit[], error: null };
	}
	if (!q) return { q, type, configured: true, results: [] as SearchHit[], error: null };

	const found = await searchTmdb(q, type, tmdbLanguage(row.metadataLanguage));
	if ('error' in found) {
		if (found.error === 'missing-key') {
			return { q, type, configured: false, results: [] as SearchHit[], error: null };
		}
		return { q, type, configured: true, results: [] as SearchHit[], error: found.error };
	}
	return { q, type, configured: true, results: found.results, error: null };
};
