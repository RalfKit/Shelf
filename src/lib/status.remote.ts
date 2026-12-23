import { command, getRequestEvent } from '$app/server';
import {
	isManualStatus,
	isMediaType,
	kindFor,
	positiveId,
	type ManualStatus,
	type MediaType
} from '#lib/media.js';
import {
	findTitle,
	metadataLanguageFor,
	setManualStatus,
	titleFromRow
} from '#lib/server/catalog.js';
import { getTitle, tmdbLanguage } from '#lib/server/tmdb.js';
import { error, redirect } from '@sveltejs/kit';

type OverrideInput = {
	mediaType: MediaType;
	tmdbId: number;
	manualStatus: ManualStatus | null;
};

const overrideInput = {
	'~standard': {
		version: 1 as const,
		vendor: 'shelf',
		types: undefined as unknown as { input: OverrideInput; output: OverrideInput },
		validate(
			value: unknown
		): { value: OverrideInput; issues?: undefined } | { issues: { message: string }[] } {
			if (!value || typeof value !== 'object') {
				return { issues: [{ message: 'Der Status ist ungültig.' }] };
			}
			const mediaType = 'mediaType' in value ? String(value.mediaType) : '';
			const tmdbId = positiveId('tmdbId' in value ? value.tmdbId : null);
			const raw = 'manualStatus' in value ? value.manualStatus : undefined;
			const manualStatus =
				raw === null ? null : typeof raw === 'string' && isManualStatus(raw) ? raw : undefined;
			if (!isMediaType(mediaType) || !tmdbId || manualStatus === undefined) {
				return { issues: [{ message: 'Der Status ist ungültig.' }] };
			}
			return { value: { mediaType, tmdbId, manualStatus } };
		}
	}
};

export const setWatchOverride = command(
	overrideInput,
	async ({ mediaType, tmdbId, manualStatus }) => {
		const { locals } = getRequestEvent();
		if (!locals.user) redirect(303, '/login');
		const language = await metadataLanguageFor(locals.user.id);
		if (!language) error(401, 'Nicht angemeldet');

		const remote = await getTitle(mediaType, tmdbId, tmdbLanguage(language));
		const stored = remote.ok ? remote.title : null;
		const fallback = stored ? null : await findTitle(kindFor(mediaType), tmdbId);
		const title = stored ?? (fallback ? titleFromRow(fallback) : null);
		if (!title) {
			if (!remote.ok && remote.reason === 'missing-key')
				error(400, 'Die Filmdaten sind noch nicht eingerichtet.');
			if (!remote.ok && remote.reason === 'not-found')
				error(404, 'Der Titel wurde nicht gefunden.');
			error(503, 'Die Filmdaten sind gerade nicht erreichbar.');
		}

		return setManualStatus(locals.user.id, title, language, manualStatus);
	}
);
