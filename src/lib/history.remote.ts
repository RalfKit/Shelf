import { command, getRequestEvent } from '$app/server';
import { isDateMode, positiveId, type DateChoice } from '#lib/media.js';
import {
	deleteWatchHistory,
	effectiveStatusForTitle,
	findTitle,
	findTitleById,
	listDatedAnchors,
	metadataLanguageFor,
	movieWatchSummary,
	recordMovieWatch,
	titleFromRow,
	titleState
} from '#lib/server/catalog.js';
import { getTitle, tmdbLanguage } from '#lib/server/tmdb.js';
import { error, redirect } from '@sveltejs/kit';

function schema<T>(validate: (value: unknown) => T | null, message: string) {
	return {
		'~standard': {
			version: 1 as const,
			vendor: 'shelf',
			types: undefined as unknown as { input: T; output: T },
			validate(
				value: unknown
			): { value: T; issues?: undefined } | { issues: { message: string }[] } {
				const parsed = validate(value);
				if (!parsed) return { issues: [{ message }] };
				return { value: parsed };
			}
		}
	};
}

function dateChoiceFrom(value: object): DateChoice | null {
	const mode = 'mode' in value && typeof value.mode === 'string' ? value.mode : 'now';
	if (!isDateMode(mode)) return null;
	const customAt =
		'customAt' in value && typeof value.customAt === 'string' ? value.customAt : undefined;
	const beforeId = 'beforeId' in value ? (positiveId(value.beforeId) ?? undefined) : undefined;
	const afterId = 'afterId' in value ? (positiveId(value.afterId) ?? undefined) : undefined;
	if (mode === 'custom' && !customAt) return null;
	if (mode === 'between' && !beforeId && !afterId) return null;
	return { mode, customAt, beforeId, afterId };
}

type MovieInput = { tmdbId: number } & Partial<DateChoice>;

const movieInput = schema((value): MovieInput | null => {
	if (!value || typeof value !== 'object' || !('tmdbId' in value)) return null;
	const tmdbId = positiveId(value.tmdbId);
	const choice = dateChoiceFrom(value);
	return tmdbId && choice ? { tmdbId, ...choice } : null;
}, 'Der Titel ist ungültig.');

const anchorsInput = schema((value) => {
	if (!value || typeof value !== 'object' || !('tmdbId' in value) || !('mediaType' in value))
		return null;
	const tmdbId = positiveId(value.tmdbId);
	const mediaType = String(value.mediaType);
	if (!tmdbId || (mediaType !== 'movie' && mediaType !== 'tv')) return null;
	return { tmdbId, mediaType: mediaType as 'movie' | 'tv' };
}, 'Der Verlauf ist ungültig.');

const historyInput = schema((value) => {
	if (!value || typeof value !== 'object' || !('id' in value)) return null;
	const id = positiveId(value.id);
	return id ? { id } : null;
}, 'Der Eintrag ist ungültig.');

async function requireUser() {
	const { locals } = getRequestEvent();
	if (!locals.user) redirect(303, '/login');
	return locals.user;
}

export const markMovieWatched = command(movieInput, async ({ tmdbId, ...choice }) => {
	const user = await requireUser();
	const language = await metadataLanguageFor(user.id);
	if (!language) error(401, 'Nicht angemeldet');

	const remote = await getTitle('movie', tmdbId, tmdbLanguage(language));
	const stored = remote.ok ? remote.title : null;
	const fallback = stored ? null : await findTitle('movie', tmdbId);
	const title = stored ?? (fallback ? titleFromRow(fallback) : null);
	if (!title) {
		if (!remote.ok && remote.reason === 'missing-key') {
			error(400, 'Die Filmdaten sind noch nicht eingerichtet.');
		}
		if (!remote.ok && remote.reason === 'not-found') error(404, 'Der Titel wurde nicht gefunden.');
		error(503, 'Die Filmdaten sind gerade nicht erreichbar.');
	}

	return recordMovieWatch(user.id, title, language, { mode: choice.mode ?? 'now', ...choice });
});

export const getMovieWatchState = command(
	schema((value) => {
		if (!value || typeof value !== 'object' || !('tmdbId' in value)) return null;
		const tmdbId = positiveId(value.tmdbId);
		return tmdbId ? { tmdbId } : null;
	}, 'Der Titel ist ungültig.'),
	async ({ tmdbId }) => {
		const user = await requireUser();
		const summary = await movieWatchSummary(user.id, tmdbId);
		const stored = await findTitle('movie', tmdbId);
		const status = stored
			? await effectiveStatusForTitle(user.id, stored.id)
			: { watchStatus: null, listed: false, manualStatus: null };
		return { ...summary, ...status };
	}
);

export const getDatedHistoryAnchors = command(anchorsInput, async ({ mediaType, tmdbId }) => {
	const user = await requireUser();
	const stored = await findTitle(mediaType === 'tv' ? 'series' : 'movie', tmdbId);
	return listDatedAnchors(user.id, stored?.id ?? null);
});

export const getTitleWatchState = command(anchorsInput, async ({ mediaType, tmdbId }) => {
	const user = await requireUser();
	const summary =
		mediaType === 'movie'
			? await movieWatchSummary(user.id, tmdbId)
			: { count: 0, lastWatchedAt: null as string | null };
	const status = await titleState(user.id, mediaType === 'tv' ? 'series' : 'movie', tmdbId);
	return {
		...summary,
		watchStatus: status.watchStatus,
		listed: status.listed,
		manualStatus: status.manualStatus
	};
});

export const deleteHistoryEntry = command(historyInput, async ({ id }) => {
	const user = await requireUser();
	const deleted = await deleteWatchHistory(user.id, id);
	if (!deleted) error(404, 'Der Eintrag wurde nicht gefunden.');
	const stored = await findTitleById(deleted.titleId);
	const summary =
		stored?.kind === 'movie'
			? await movieWatchSummary(user.id, stored.tmdbId)
			: { count: 0, lastWatchedAt: null as string | null };
	return {
		id,
		...summary,
		watchStatus: deleted.watchStatus,
		listed: deleted.listed,
		manualStatus: deleted.manualStatus
	};
});
