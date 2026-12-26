import {
	isMediaType,
	isWatchStatus,
	kindFor,
	mediaTypeFor,
	positiveId,
	yearFrom
} from '#lib/media.js';
import { listWatchlist } from '#lib/server/catalog.js';
import { removeWatchlistItem, removeWatchlistTitle } from '#lib/server/arr-remove.js';
import { fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';

const emptyCounts = {
	all: 0,
	planned: 0,
	watching: 0,
	watched: 0,
	paused: 0,
	dropped: 0
};

export const load: PageServerLoad = async ({ locals, url }) => {
	if (!locals.user) redirect(303, '/login');

	const requested = url.searchParams.get('status');
	const status = requested && isWatchStatus(requested) ? requested : 'all';
	const rows = await listWatchlist(locals.user.id);
	const counts = { ...emptyCounts };
	const items = [];

	for (const row of rows) {
		if (!isWatchStatus(row.status)) continue;
		counts.all += 1;
		counts[row.status] += 1;
		if (status !== 'all' && row.status !== status) continue;
		const mediaType = mediaTypeFor(row.kind);
		items.push({
			titleId: row.titleId,
			tmdbId: row.tmdbId,
			mediaType,
			title: row.title,
			year: yearFrom(row.releaseDate),
			posterPath: row.posterPath,
			status: row.status
		});
	}

	return { status, counts, items };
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
