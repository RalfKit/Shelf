import {
	isMediaType,
	isWatchStatus,
	kindFor,
	positiveId,
	type MediaType,
	type TitleInfo,
	type WatchStatus
} from '#lib/media.js';
import { error, fail, redirect } from '@sveltejs/kit';
import {
	clearRating,
	metadataLanguageFor,
	saveRating,
	saveWatchStatus,
	titleFromRow,
	titleState,
	episodeWatchCounts,
	findTitle,
	hideTrackedRecommendationsFor,
	movieWatchSummary,
	trackedTitleKeys,
	upsertTitle,
	watchStatusesFor
} from './catalog.js';
import {
	airedEpisodeCountsBySeason,
	cacheIsFresh,
	refreshSeriesEpisodesInBackground
} from './series-episodes.js';
import { autoAddPlannedTitle } from './arr-add.js';
import { removeWatchlistTitle } from './arr-remove.js';
import { jellyfinLibraryLink } from './jellyfin-sync.js';
import { sonarrTitleState } from './sonarr-sync.js';
import { radarrTitleState } from './radarr-sync.js';
import { noteWaitedOn } from './log.js';
import { getTitle, tmdbLanguage } from './tmdb.js';

type PageEvent = {
	locals: App.Locals;
	params: { id?: string };
	request: Request;
};

function requireUser(locals: App.Locals) {
	if (!locals.user) redirect(303, '/login');
	return locals.user;
}

function idFrom(params: { id?: string }) {
	const id = positiveId(params.id);
	if (!id) error(404, 'Titel nicht gefunden.');
	return id;
}

async function languageFor(userId: string) {
	const language = await metadataLanguageFor(userId);
	if (!language) error(401, 'Nicht angemeldet');
	return language;
}

async function resolveTitle(mediaType: MediaType, tmdbId: number, language: 'de' | 'en') {
	noteWaitedOn('TMDB');
	const remote = await getTitle(mediaType, tmdbId, tmdbLanguage(language), true);
	if (remote.ok) return { ok: true as const, title: remote.title };
	const stored = await findTitle(kindFor(mediaType), tmdbId);
	if (stored) return { ok: true as const, title: titleFromRow(stored) };
	return { ok: false as const, reason: remote.reason };
}

export async function loadTitlePage(event: Omit<PageEvent, 'request'>, mediaType: MediaType) {
	const current = requireUser(event.locals);
	const tmdbId = idFrom(event.params);
	const language = await languageFor(current.id);
	const resolved = await resolveTitle(mediaType, tmdbId, language);
	const empty = {
		watchStatus: null,
		rating: null,
		title: null as TitleInfo | null,
		listed: {} as Record<string, WatchStatus>,
		watchCount: 0,
		lastWatchedAt: null as string | null,
		seasonWatched: {} as Record<number, number>,
		episodeWatched: {} as Record<string, number>,
		listedOnWatchlist: false,
		manualStatus: null as 'paused' | 'dropped' | null,
		jellyfinHref: null as string | null,
		sonarr: null as Awaited<ReturnType<typeof sonarrTitleState>> | null,
		radarr: null as Awaited<ReturnType<typeof radarrTitleState>> | null
	};

	if (!resolved.ok) {
		if (resolved.reason === 'missing-key')
			return { configured: false, unavailable: null, ...empty };
		if (resolved.reason === 'not-found') error(404, 'Titel nicht gefunden.');
		return {
			configured: true,
			unavailable: 'Die Filmdaten sind gerade nicht erreichbar.',
			...empty
		};
	}

	if (resolved.title.episodeCount !== null || mediaType === 'movie') {
		await upsertTitle(resolved.title, language);
	}
	const storedSeries = mediaType === 'tv' ? await findTitle('series', tmdbId) : null;
	if (storedSeries && !cacheIsFresh(storedSeries)) {
		refreshSeriesEpisodesInBackground(storedSeries.id, language);
	}
	const hits = [
		...(resolved.title.collection?.parts ?? []).map((part) => ({
			mediaType: part.mediaType,
			id: part.tmdbId
		})),
		...resolved.title.similar.map((item) => ({ mediaType: item.mediaType, id: item.tmdbId }))
	];
	const [
		state,
		history,
		statuses,
		hideTracked,
		tracked,
		jellyfinHref,
		sonarr,
		radarr,
		watchRows,
		airedBySeason
	] = await Promise.all([
		titleState(current.id, kindFor(mediaType), tmdbId),
		mediaType === 'movie'
			? movieWatchSummary(current.id, tmdbId)
			: Promise.resolve({ count: 0, lastWatchedAt: null }),
		watchStatusesFor(current.id, hits),
		hideTrackedRecommendationsFor(current.id),
		trackedTitleKeys(current.id),
		jellyfinLibraryLink(mediaType, tmdbId),
		mediaType === 'tv' ? sonarrTitleState(tmdbId) : Promise.resolve(null),
		mediaType === 'movie' ? radarrTitleState(tmdbId) : Promise.resolve(null),
		storedSeries ? episodeWatchCounts(current.id, storedSeries.id) : Promise.resolve([]),
		storedSeries
			? airedEpisodeCountsBySeason(storedSeries.id)
			: Promise.resolve({} as Record<number, number>)
	]);
	const similar = hideTracked
		? resolved.title.similar.filter((item) => !tracked.has(`${item.mediaType}-${item.tmdbId}`))
		: resolved.title.similar;
	const seasonWatched: Record<number, number> = {};
	const episodeWatched: Record<string, number> = {};
	let seasons = resolved.title.seasons;
	if (storedSeries) {
		const seen = new Set<string>();
		for (const row of watchRows) {
			if (row.seasonNumber === null || row.episodeNumber === null) continue;
			const key = `${row.seasonNumber}-${row.episodeNumber}`;
			episodeWatched[key] = (episodeWatched[key] ?? 0) + 1;
			if (seen.has(key)) continue;
			seen.add(key);
			seasonWatched[row.seasonNumber] = (seasonWatched[row.seasonNumber] ?? 0) + 1;
		}
		if (Object.keys(airedBySeason).length > 0) {
			seasons = resolved.title.seasons.map((season) => ({
				...season,
				airedEpisodeCount: airedBySeason[season.seasonNumber] ?? 0
			}));
		}
	}
	return {
		configured: true,
		unavailable: null,
		title: { ...resolved.title, similar, seasons },
		listed: Object.fromEntries(statuses),
		watchCount: history.count,
		lastWatchedAt: history.lastWatchedAt,
		seasonWatched,
		episodeWatched,
		listedOnWatchlist: state.listed,
		manualStatus: state.manualStatus,
		watchStatus: state.watchStatus,
		rating: state.rating,
		jellyfinHref,
		sonarr,
		radarr
	};
}

async function storedTitle(mediaType: MediaType, tmdbId: number, language: 'de' | 'en') {
	const resolved = await resolveTitle(mediaType, tmdbId, language);
	if (!resolved.ok) {
		if (resolved.reason === 'not-found')
			return fail(404, { message: 'Der Titel wurde nicht gefunden.' });
		if (resolved.reason === 'missing-key') {
			return fail(400, { message: 'Die Filmdaten sind noch nicht eingerichtet.' });
		}
		return fail(503, { message: 'Die Filmdaten sind gerade nicht erreichbar.' });
	}
	return resolved.title;
}

export function titleActions(mediaType: MediaType) {
	return {
		status: async ({ locals, params, request }: PageEvent) => {
			const current = requireUser(locals);
			const tmdbId = idFrom(params);
			const language = await languageFor(current.id);
			const form = await request.formData();
			const status = String(form.get('status') ?? '');
			const kind = kindFor(mediaType);

			if (status === '') {
				const arr = await removeWatchlistTitle(current.id, kind, tmdbId);
				return {
					ok: true,
					noticeOk: arr?.noticeOk ?? true,
					message: arr?.notice ?? 'Von der Watchlist entfernt.'
				};
			}
			if (!isWatchStatus(status)) return fail(400, { message: 'Der Status ist ungültig.' });

			const title = await storedTitle(mediaType, tmdbId, language);
			if (!('mediaType' in title)) return title;
			await saveWatchStatus(current.id, title, language, status);
			const arr = await autoAddPlannedTitle({
				userId: current.id,
				mediaType,
				tmdbId,
				status
			});
			return {
				ok: true,
				noticeOk: arr?.noticeOk ?? true,
				message: arr?.notice ?? 'Watchlist aktualisiert.'
			};
		},
		rating: async ({ locals, params, request }: PageEvent) => {
			const current = requireUser(locals);
			const tmdbId = idFrom(params);
			const language = await languageFor(current.id);
			const form = await request.formData();
			const raw = String(form.get('score') ?? '');
			const kind = kindFor(mediaType);

			if (raw === '') {
				await clearRating(current.id, kind, tmdbId);
				return { ok: true, message: 'Bewertung entfernt.' };
			}

			const score = Number(raw);
			if (!Number.isInteger(score) || score < 1 || score > 10) {
				return fail(400, { message: 'Die Bewertung ist ungültig.' });
			}

			const title = await storedTitle(mediaType, tmdbId, language);
			if (!('mediaType' in title)) return title;
			await saveRating(current.id, title, language, score);
			return { ok: true, message: 'Bewertung gespeichert.' };
		},
		add: async ({ locals, request }: PageEvent) => {
			const current = requireUser(locals);
			const language = await languageFor(current.id);
			const form = await request.formData();
			const relatedType = String(form.get('mediaType') ?? '');
			const relatedId = positiveId(form.get('tmdbId'));
			if (!isMediaType(relatedType) || !relatedId)
				return fail(400, { message: 'Der Titel ist ungültig.' });

			const remote = await getTitle(relatedType, relatedId, tmdbLanguage(language));
			if (!remote.ok) {
				if (remote.reason === 'not-found')
					return fail(404, { message: 'Der Titel wurde nicht gefunden.' });
				if (remote.reason === 'missing-key') {
					return fail(400, { message: 'Die Filmdaten sind noch nicht eingerichtet.' });
				}
				return fail(503, { message: 'Die Filmdaten sind gerade nicht erreichbar.' });
			}

			await saveWatchStatus(current.id, remote.title, language, 'planned');
			const arr = await autoAddPlannedTitle({
				userId: current.id,
				mediaType: relatedType,
				tmdbId: relatedId,
				status: 'planned'
			});
			return { ok: true, noticeOk: arr?.noticeOk ?? true, message: arr?.notice ?? null };
		},
		remove: async ({ locals, request }: PageEvent) => {
			const current = requireUser(locals);
			const form = await request.formData();
			const relatedType = String(form.get('mediaType') ?? '');
			const relatedId = positiveId(form.get('tmdbId'));
			if (!isMediaType(relatedType) || !relatedId)
				return fail(400, { message: 'Der Titel ist ungültig.' });
			const arr = await removeWatchlistTitle(current.id, kindFor(relatedType), relatedId);
			return { ok: true, noticeOk: arr?.noticeOk ?? true, message: arr?.notice ?? null };
		}
	};
}
