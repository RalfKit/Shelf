import { command, getRequestEvent } from '$app/server';
import { positiveId } from '#lib/media.js';
import { findTitle, metadataLanguageFor, upsertTitle } from '#lib/server/catalog.js';
import { effectiveRadarrConnection, radarrConfigRow } from '#lib/server/radarr-config.js';
import {
	addRadarrMovie,
	lookupRadarrMovieByTmdb,
	radarrErrorMessage
} from '#lib/server/radarr.js';
import { radarrMatchForTitle, radarrTitleState, upsertRadarrMovie } from '#lib/server/radarr-sync.js';
import { getTitle, tmdbLanguage } from '#lib/server/tmdb.js';
import { error, redirect } from '@sveltejs/kit';

const addInput = {
	'~standard': {
		version: 1 as const,
		vendor: 'shelf',
		types: undefined as unknown as { input: { tmdbId: number }; output: { tmdbId: number } },
		validate(value: unknown):
			| { value: { tmdbId: number }; issues?: undefined }
			| { issues: { message: string }[] } {
			if (!value || typeof value !== 'object' || !('tmdbId' in value)) {
				return { issues: [{ message: 'Der Film ist ungültig.' }] };
			}
			const tmdbId = positiveId(value.tmdbId);
			return tmdbId ? { value: { tmdbId } } : { issues: [{ message: 'Der Film ist ungültig.' }] };
		}
	}
};

export const addMovieToRadarr = command(addInput, async ({ tmdbId }) => {
	const { locals } = getRequestEvent();
	if (!locals.user) redirect(303, '/login');
	const connection = await effectiveRadarrConnection();
	const row = await radarrConfigRow();
	if (!connection) error(400, 'Radarr ist nicht eingerichtet.');
	if (!row.rootFolderPath || !row.qualityProfileId) {
		error(400, 'Root-Ordner und Qualitätsprofil fehlen in den Radarr-Einstellungen.');
	}

	const existing = await radarrMatchForTitle(tmdbId);
	if (existing) return radarrTitleState(tmdbId);

	let stored = await findTitle('movie', tmdbId);
	if (!stored) {
		const language = (await metadataLanguageFor(locals.user.id)) ?? 'de';
		const remote = await getTitle('movie', tmdbId, tmdbLanguage(language));
		if (remote.ok) {
			await upsertTitle(remote.title, language);
			stored = await findTitle('movie', tmdbId);
		} else if (remote.reason !== 'missing-key') {
			error(503, 'Die Filmdaten sind gerade nicht erreichbar.');
		}
	}

	try {
		const lookup = await lookupRadarrMovieByTmdb(connection, tmdbId);
		if (!lookup) error(404, 'Radarr hat den Film nicht gefunden.');
		const created = await addRadarrMovie(connection, lookup, {
			rootFolderPath: row.rootFolderPath,
			qualityProfileId: row.qualityProfileId,
			minimumAvailability: row.minimumAvailability,
			searchForMovie: row.searchOnAdd
		});
		await upsertRadarrMovie(created);
		return {
			...(await radarrTitleState(tmdbId)),
			message: `${created.title} wurde zu Radarr hinzugefügt.`
		};
	} catch (cause) {
		if (cause && typeof cause === 'object' && 'status' in cause) throw cause;
		error(400, radarrErrorMessage(cause));
	}
});
