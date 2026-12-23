import { command, getRequestEvent } from '$app/server';
import { positiveId } from '#lib/media.js';
import { findTitle, metadataLanguageFor, upsertTitle } from '#lib/server/catalog.js';
import { effectiveSonarrConnection, sonarrConfigRow } from '#lib/server/sonarr-config.js';
import {
	addSonarrSeries,
	lookupSonarrSeriesByTvdb,
	sonarrErrorMessage
} from '#lib/server/sonarr.js';
import {
	resolveTvdbId,
	sonarrMatchForTitle,
	sonarrTitleState,
	upsertSonarrSeries
} from '#lib/server/sonarr-sync.js';
import { getTitle, tmdbLanguage } from '#lib/server/tmdb.js';
import { error, redirect } from '@sveltejs/kit';

const addInput = {
	'~standard': {
		version: 1 as const,
		vendor: 'shelf',
		types: undefined as unknown as { input: { tmdbId: number }; output: { tmdbId: number } },
		validate(
			value: unknown
		): { value: { tmdbId: number }; issues?: undefined } | { issues: { message: string }[] } {
			if (!value || typeof value !== 'object' || !('tmdbId' in value)) {
				return { issues: [{ message: 'Die Serie ist ungültig.' }] };
			}
			const tmdbId = positiveId(value.tmdbId);
			return tmdbId ? { value: { tmdbId } } : { issues: [{ message: 'Die Serie ist ungültig.' }] };
		}
	}
};

export const addSeriesToSonarr = command(addInput, async ({ tmdbId }) => {
	const { locals } = getRequestEvent();
	if (!locals.user) redirect(303, '/login');
	const connection = await effectiveSonarrConnection();
	const row = await sonarrConfigRow();
	if (!connection) error(400, 'Sonarr ist nicht eingerichtet.');
	if (!row.rootFolderPath || !row.qualityProfileId) {
		error(400, 'Root-Ordner und Qualitätsprofil fehlen in den Sonarr-Einstellungen.');
	}

	const existing = await sonarrMatchForTitle(tmdbId);
	if (existing) return sonarrTitleState(tmdbId);

	let stored = await findTitle('series', tmdbId);
	if (!stored) {
		const language = (await metadataLanguageFor(locals.user.id)) ?? 'de';
		const remote = await getTitle('tv', tmdbId, tmdbLanguage(language));
		if (remote.ok) {
			await upsertTitle(remote.title, language);
			stored = await findTitle('series', tmdbId);
		} else if (remote.reason !== 'missing-key') {
			error(503, 'Die Seriendaten sind gerade nicht erreichbar.');
		}
	}

	const tvdbId = stored?.tvdbId ?? (await resolveTvdbId(tmdbId));
	if (!tvdbId) error(400, 'Für diese Serie wurde keine TVDB-ID gefunden.');

	try {
		const lookup = await lookupSonarrSeriesByTvdb(connection, tvdbId);
		if (!lookup) error(404, 'Sonarr hat die Serie nicht gefunden.');
		const created = await addSonarrSeries(connection, lookup, {
			rootFolderPath: row.rootFolderPath,
			qualityProfileId: row.qualityProfileId,
			monitor: row.defaultMonitor,
			searchForMissingEpisodes: row.searchOnAdd
		});
		await upsertSonarrSeries(created, tmdbId);
		return {
			...(await sonarrTitleState(tmdbId)),
			message: `${created.title} wurde zu Sonarr hinzugefügt.`
		};
	} catch (cause) {
		if (cause && typeof cause === 'object' && 'status' in cause) throw cause;
		error(400, sonarrErrorMessage(cause));
	}
});
