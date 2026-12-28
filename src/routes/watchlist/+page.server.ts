import {
	isMediaType,
	isWatchStatus,
	kindFor,
	mediaTypeFor,
	positiveId,
	yearFrom,
	type WatchStatus
} from '#lib/media.js';
import { listWatchlistPage } from '#lib/server/catalog.js';
import { removeWatchlistItem, removeWatchlistTitle } from '#lib/server/arr-remove.js';
import { fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
	if (!locals.user) redirect(303, '/login');

	const requested = url.searchParams.get('status');
	const status: WatchStatus | 'all' = requested && isWatchStatus(requested) ? requested : 'all';
	const page = await listWatchlistPage(locals.user.id, { status });
	return {
		status,
		counts: page.counts,
		hasMore: page.hasMore,
		total: page.total,
		items: page.items.map((row) => ({
			titleId: row.titleId,
			tmdbId: row.tmdbId,
			mediaType: mediaTypeFor(row.kind),
			title: row.title,
			year: yearFrom(row.releaseDate),
			posterPath: row.posterPath,
			status: row.status
		}))
	};
};

export const actions: Actions = {
	status: async ({ locals, request }) => {
		if (!locals.user) redirect(303, '/login');
		const form = await request.formData();
		if (String(form.get('intent') ?? '') !== 'remove') {
			return fail(400, { message: 'Die Aktion ist ungültig.' });
		}

		const mediaType = String(form.get('mediaType') ?? '');
		const tmdbId = positiveId(form.get('tmdbId'));
		if (isMediaType(mediaType) && tmdbId) {
			const arr = await removeWatchlistTitle(locals.user.id, kindFor(mediaType), tmdbId);
			return { ok: true, noticeOk: arr?.noticeOk ?? true, message: arr?.notice ?? null };
		}

		const titleId = positiveId(form.get('titleId'));
		if (!titleId) return fail(400, { message: 'Der Titel ist ungültig.' });
		const arr = await removeWatchlistItem(locals.user.id, titleId);
		return { ok: true, noticeOk: arr?.noticeOk ?? true, message: arr?.notice ?? null };
	}
};
