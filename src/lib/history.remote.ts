import { command, getRequestEvent } from '$app/server';
import { positiveId } from '#lib/media.js';
import {
	deleteWatchHistory,
	findTitle,
	metadataLanguageFor,
	recordMovieWatch,
	titleFromRow
} from '#lib/server/catalog.js';
import { getTitle, tmdbLanguage } from '#lib/server/tmdb.js';
import { error, redirect } from '@sveltejs/kit';

function schema<T>(validate: (value: unknown) => T | null, message: string) {
	return {
		'~standard': {
			version: 1 as const,
			vendor: 'shelf',
			types: undefined as unknown as { input: T; output: T },
			validate(value: unknown): { value: T; issues?: undefined } | { issues: { message: string }[] } {
				const parsed = validate(value);
				if (!parsed) return { issues: [{ message }] };
				return { value: parsed };
			}
		}
	};
}

const movieInput = schema((value) => {
	if (!value || typeof value !== 'object' || !('tmdbId' in value)) return null;
	const tmdbId = positiveId(value.tmdbId);
	return tmdbId ? { tmdbId } : null;
}, 'Der Titel ist ungültig.');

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

export const markMovieWatched = command(movieInput, async ({ tmdbId }) => {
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

	return recordMovieWatch(user.id, title, language);
});

export const deleteHistoryEntry = command(historyInput, async ({ id }) => {
	const user = await requireUser();
	const deleted = await deleteWatchHistory(user.id, id);
	if (!deleted) error(404, 'Der Eintrag wurde nicht gefunden.');
	return { id };
});
