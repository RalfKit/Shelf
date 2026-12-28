import {
	isMediaType,
	isWatchStatus,
	kindFor,
	mediaTypeFor,
	positiveId,
	tmdbImage,
	yearFrom,
	type MediaType,
	type TitleKind,
	type WatchStatus
} from '#lib/media.js';
import {
	hideTrackedRecommendationsFor,
	listHighRatings,
	listRecentlyWatchedTitles,
	listWatchlist,
	metadataLanguageFor,
	saveWatchStatus,
	trackedTitleKeys,
	watchStatusesFor
} from '#lib/server/catalog.js';
import {
	cardKey,
	pickRecommendationSeeds,
	recentlyAddedPlanned,
	type HomeSeedTitle
} from '#lib/server/home.js';
import { autoAddPlannedTitle } from '#lib/server/arr-add.js';
import { removeWatchlistTitle } from '#lib/server/arr-remove.js';
import {
	getTitle,
	titleRecommendations,
	tmdbConfigured,
	tmdbLanguage,
	weeklyTrending,
	type SearchHit
} from '#lib/server/tmdb.js';
import { error, fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';

type HomeCard = {
	mediaType: MediaType;
	tmdbId: number;
	title: string;
	year: string | null;
	posterUrl: string | null;
	watchStatus: WatchStatus | null;
};

async function languageOf(userId: string) {
	const language = await metadataLanguageFor(userId);
	if (!language) error(401, 'Nicht angemeldet');
	return language;
}

function localCard(row: {
	kind: TitleKind;
	tmdbId: number;
	title: string;
	releaseDate: string | null;
	posterPath: string | null;
	status: string;
}): HomeCard {
	return {
		mediaType: mediaTypeFor(row.kind),
		tmdbId: row.tmdbId,
		title: row.title,
		year: yearFrom(row.releaseDate),
		posterUrl: tmdbImage(row.posterPath, 'w342'),
		watchStatus: isWatchStatus(row.status) ? row.status : null
	};
}

function interleave(lists: SearchHit[][], listed: Set<string>, limit: number) {
	const picked: SearchHit[] = [];
	const seen = new Set<string>();
	let index = 0;

	while (picked.length < limit) {
		let advanced = false;
		for (const list of lists) {
			const item = list[index];
			if (!item) continue;
			advanced = true;
			const key = cardKey(item.mediaType, item.id);
			if (seen.has(key) || listed.has(key)) continue;
			seen.add(key);
			picked.push(item);
			if (picked.length === limit) break;
		}
		if (!advanced) break;
		index += 1;
	}

	return picked;
}

async function recommendationsFor(
	userId: string,
	seeds: HomeSeedTitle[],
	language: string,
	hidden: Set<string>
) {
	if (seeds.length === 0) return [] as HomeCard[];
	const lists = await Promise.all(
		seeds.map((seed) => titleRecommendations(seed.mediaType, seed.tmdbId, language))
	);
	return withStatus(userId, interleave(lists, hidden, 16));
}

async function withStatus(userId: string, hits: SearchHit[]): Promise<HomeCard[]> {
	const statuses = await watchStatusesFor(
		userId,
		hits.map((hit) => ({ mediaType: hit.mediaType, id: hit.id }))
	);
	return hits.map((hit) => ({
		mediaType: hit.mediaType,
		tmdbId: hit.id,
		title: hit.title,
		year: hit.year,
		posterUrl: hit.posterUrl,
		watchStatus: statuses.get(cardKey(hit.mediaType, hit.id)) ?? null
	}));
}

export const load: PageServerLoad = async ({ locals }) => {
	if (!locals.user) redirect(303, '/login');

	const language = await languageOf(locals.user.id);
	const [watchRows, rated, recentlyWatched] = await Promise.all([
		listWatchlist(locals.user.id),
		listHighRatings(locals.user.id),
		listRecentlyWatchedTitles(locals.user.id)
	]);

	const watchingRows = watchRows.filter((row) => row.status === 'watching');
	const watching = watchingRows.map(localCard);
	const plannedRows = watchRows.filter((row) => row.status === 'planned');
	const watchlist = recentlyAddedPlanned(watchRows).map(localCard);
	const hideTracked = await hideTrackedRecommendationsFor(locals.user.id);
	const hidden = hideTracked ? await trackedTitleKeys(locals.user.id) : new Set<string>();

	const ratedSeeds = pickRecommendationSeeds(rated);
	const watchingSeeds = pickRecommendationSeeds(recentlyWatched, { exclude: ratedSeeds });
	const configured = tmdbConfigured();
	let ratedRecommendations: HomeCard[] = [];
	let watchingRecommendations: HomeCard[] = [];
	let trending: HomeCard[] = [];
	let trendingNotice: string | null = null;

	if (!configured) {
		trendingNotice = 'Die Filmdaten sind noch nicht eingerichtet.';
	} else {
		const tmdbLang = tmdbLanguage(language);
		const [ratedCards, trend] = await Promise.all([
			recommendationsFor(locals.user.id, ratedSeeds, tmdbLang, hidden),
			weeklyTrending(tmdbLang)
		]);

		ratedRecommendations = ratedCards;
		const watchingHidden = new Set(hidden);
		for (const card of ratedCards) watchingHidden.add(cardKey(card.mediaType, card.tmdbId));
		watchingRecommendations = await recommendationsFor(
			locals.user.id,
			watchingSeeds,
			tmdbLang,
			watchingHidden
		);

		if ('error' in trend) {
			trendingNotice =
				trend.error === 'missing-key'
					? 'Die Filmdaten sind noch nicht eingerichtet.'
					: 'Die Trends sind gerade nicht erreichbar.';
		} else {
			trending = await withStatus(locals.user.id, trend.results);
		}
	}

	return {
		watching,
		watchlist,
		watchlistCount: watchRows.length,
		plannedCount: plannedRows.length,
		ratedRecommendations,
		ratedSeedTitles: ratedRecommendations.length > 0 ? ratedSeeds.map((seed) => seed.title) : [],
		watchingRecommendations,
		watchingSeedTitles:
			watchingRecommendations.length > 0 ? watchingSeeds.map((seed) => seed.title) : [],
		trending,
		trendingNotice
	};
};

export const actions: Actions = {
	add: async ({ locals, request }) => {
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
			if (remote.reason === 'missing-key') {
				return fail(400, { message: 'Die Filmdaten sind noch nicht eingerichtet.' });
			}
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
		redirect(303, '/');
	},
	remove: async ({ locals, request }) => {
		if (!locals.user) redirect(303, '/login');
		const form = await request.formData();
		const mediaType = String(form.get('mediaType') ?? '');
		const tmdbId = positiveId(form.get('tmdbId'));
		if (!isMediaType(mediaType) || !tmdbId)
			return fail(400, { message: 'Der Titel ist ungültig.' });
		const arr = await removeWatchlistTitle(locals.user.id, kindFor(mediaType), tmdbId);
		if (arr) return { ok: true, noticeOk: arr.noticeOk, message: arr.notice };
		redirect(303, '/');
	}
};
