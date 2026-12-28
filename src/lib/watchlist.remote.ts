import { command, getRequestEvent } from '$app/server';
import { isMediaType, kindFor, positiveId, type MediaType } from '#lib/media.js';
import {
	metadataLanguageFor,
	saveWatchStatus,
	titleHasWatchHistory,
	titleState
} from '#lib/server/catalog.js';
import { autoAddPlannedTitle } from '#lib/server/arr-add.js';
import { removeWatchlistTitle } from '#lib/server/arr-remove.js';
import { getTitle, tmdbLanguage } from '#lib/server/tmdb.js';
import { error, redirect } from '@sveltejs/kit';

type ToggleInput = {
	mediaType: MediaType;
	tmdbId: number;
	deleteHistory?: boolean;
};

const toggleInput = {
	'~standard': {
		version: 1 as const,
		vendor: 'shelf',
		types: undefined as unknown as { input: ToggleInput; output: ToggleInput },
		validate(
			value: unknown
		): { value: ToggleInput; issues?: undefined } | { issues: { message: string }[] } {
			if (!value || typeof value !== 'object') {
				return { issues: [{ message: 'Der Titel ist ungültig.' }] };
			}
			const mediaType = 'mediaType' in value ? String(value.mediaType) : '';
			const tmdbId = positiveId('tmdbId' in value ? value.tmdbId : null);
			if (!isMediaType(mediaType) || !tmdbId) {
				return { issues: [{ message: 'Der Titel ist ungültig.' }] };
			}
			const deleteHistory = 'deleteHistory' in value && value.deleteHistory === true;
			return { value: { mediaType, tmdbId, deleteHistory } };
		}
	}
};

const historyInput = {
	'~standard': {
		version: 1 as const,
		vendor: 'shelf',
		types: undefined as unknown as {
			input: { mediaType: MediaType; tmdbId: number };
			output: { mediaType: MediaType; tmdbId: number };
		},
		validate(
			value: unknown
		):
			| { value: { mediaType: MediaType; tmdbId: number }; issues?: undefined }
			| { issues: { message: string }[] } {
			if (!value || typeof value !== 'object') {
				return { issues: [{ message: 'Der Titel ist ungültig.' }] };
			}
			const mediaType = 'mediaType' in value ? String(value.mediaType) : '';
			const tmdbId = positiveId('tmdbId' in value ? value.tmdbId : null);
			if (!isMediaType(mediaType) || !tmdbId) {
				return { issues: [{ message: 'Der Titel ist ungültig.' }] };
			}
			return { value: { mediaType, tmdbId } };
		}
	}
};

export const watchlistTitleHasHistory = command(historyInput, async ({ mediaType, tmdbId }) => {
	const { locals } = getRequestEvent();
	if (!locals.user) redirect(303, '/login');
	return { hasHistory: await titleHasWatchHistory(locals.user.id, kindFor(mediaType), tmdbId) };
});

export const toggleWatchlist = command(
	toggleInput,
	async ({ mediaType, tmdbId, deleteHistory }) => {
		const { locals } = getRequestEvent();
		if (!locals.user) redirect(303, '/login');

		const language = await metadataLanguageFor(locals.user.id);
		if (!language) error(401, 'Nicht angemeldet');

		const kind = kindFor(mediaType);
		const current = await titleState(locals.user.id, kind, tmdbId);
		if (current.listed) {
			const arr = await removeWatchlistTitle(locals.user.id, kind, tmdbId, {
				deleteHistory: deleteHistory === true
			});
			return { listed: false, notice: arr?.notice ?? null, noticeOk: arr?.noticeOk ?? true };
		}

		const remote = await getTitle(mediaType, tmdbId, tmdbLanguage(language));
		if (!remote.ok) {
			if (remote.reason === 'not-found') error(404, 'Der Titel wurde nicht gefunden.');
			if (remote.reason === 'missing-key')
				error(400, 'Die Filmdaten sind noch nicht eingerichtet.');
			error(503, 'Die Filmdaten sind gerade nicht erreichbar.');
		}

		await saveWatchStatus(locals.user.id, remote.title, language, 'planned');
		const arr = await autoAddPlannedTitle({
			userId: locals.user.id,
			mediaType,
			tmdbId,
			status: 'planned'
		});
		return { listed: true, notice: arr?.notice ?? null, noticeOk: arr?.noticeOk ?? true };
	}
);
