import { isMediaType, kindFor, positiveId, tmdbImage, type WatchStatus } from '#lib/media.js';
import {
	metadataLanguageFor,
	saveWatchStatus,
	storedTitleCards,
	watchStatusesFor
} from '#lib/server/catalog.js';
import { autoAddPlannedTitle } from '#lib/server/arr-add.js';
import { removeWatchlistTitle } from '#lib/server/arr-remove.js';
import {
	getTitle,
	mediaFilter,
	searchTmdbQuery,
	tmdbConfigured,
	tmdbLanguage,
	type SearchHit
} from '#lib/server/tmdb.js';
import { error, fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';

function searchLocation(url: URL) {
	const next = new URL(url);
	for (const key of [...next.searchParams.keys()]) {
		if (key.startsWith('/')) next.searchParams.delete(key);
	}
	return `${next.pathname}${next.search}`;
}

type ListedHit = SearchHit & { watchStatus: WatchStatus | null };

async function languageOf(userId: string) {
	const language = await metadataLanguageFor(userId);
	if (!language) error(401, 'Nicht angemeldet');
	return language;
}

export const load: PageServerLoad = async ({ locals, url }) => {
	if (!locals.user) redirect(303, '/login');

	const q = (url.searchParams.get('q') ?? '').trim();
	const type = mediaFilter(url.searchParams.get('type'));
	const language = await languageOf(locals.user.id);
	const empty = { q, type, configured: false, results: [] as ListedHit[], error: null };

	if (!tmdbConfigured()) return empty;
	if (!q) return { ...empty, configured: true };

	const found = await searchTmdbQuery(q, type, tmdbLanguage(language));
	if ('error' in found) {
		if (found.error === 'missing-key') return empty;
		return { q, type, configured: true, results: [] as ListedHit[], error: found.error };
	}

	const statuses = await watchStatusesFor(locals.user.id, found.results);
	const stored = await storedTitleCards(found.results);
	const results = found.results.map((result) => {
		const local = stored.get(`${result.mediaType}-${result.id}`);
		return {
			...result,
			title: local?.title ?? result.title,
			posterUrl: local?.posterPath ? tmdbImage(local.posterPath, 'w342') : result.posterUrl,
			watchStatus: statuses.get(`${result.mediaType}-${result.id}`) ?? null
		};
	});
	return { q, type, configured: true, results, error: null };
};

export const actions: Actions = {
	add: async ({ locals, request, url }) => {
		if (!locals.user) redirect(303, '/login');
		const language = await languageOf(locals.user.id);
		const form = await request.formData();
		const mediaType = String(form.get('mediaType') ?? '');
		const tmdbId = positiveId(form.get('tmdbId'));
		if (!isMediaType(mediaType) || !tmdbId)
			return fail(400, { message: 'Der Titel ist ungültig.' });

		const remote = await getTitle(mediaType, tmdbId, tmdbLanguage(language));
		if (!remote.ok) {
			if (remote.reason === 'not-found')
				return fail(404, { message: 'Der Titel wurde nicht gefunden.' });
			if (remote.reason === 'missing-key')
				return fail(400, { message: 'Die Filmdaten sind noch nicht eingerichtet.' });
			return fail(503, { message: 'Die Filmdaten sind gerade nicht erreichbar.' });
		}

		await saveWatchStatus(locals.user.id, remote.title, language, 'planned');
		const arr = await autoAddPlannedTitle({
			userId: locals.user.id,
			mediaType,
			tmdbId,
			status: 'planned'
		});
		if (arr) return { ok: true, noticeOk: arr.noticeOk, message: arr.notice };
		redirect(303, searchLocation(url));
	},
	remove: async ({ locals, request, url }) => {
		if (!locals.user) redirect(303, '/login');
		const form = await request.formData();
		const mediaType = String(form.get('mediaType') ?? '');
		const tmdbId = positiveId(form.get('tmdbId'));
		if (!isMediaType(mediaType) || !tmdbId)
			return fail(400, { message: 'Der Titel ist ungültig.' });
		const arr = await removeWatchlistTitle(locals.user.id, kindFor(mediaType), tmdbId);
		if (arr) return { ok: true, noticeOk: arr.noticeOk, message: arr.notice };
		redirect(303, searchLocation(url));
	}
};
