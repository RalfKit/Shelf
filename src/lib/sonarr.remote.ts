import { command, getRequestEvent } from '$app/server';
import { positiveId } from '#lib/media.js';
import { addSeriesToSonarrLibrary } from '#lib/server/arr-add.js';
import { sonarrTitleState } from '#lib/server/sonarr-sync.js';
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

	const result = await addSeriesToSonarrLibrary(tmdbId, locals.user.id);
	if (result.status === 'skipped' && result.reason === 'unconfigured') {
		error(400, 'Sonarr ist nicht eingerichtet.');
	}
	if (result.status === 'skipped') {
		error(400, 'Root-Ordner und Qualitätsprofil fehlen in den Sonarr-Einstellungen.');
	}
	if (result.status === 'pending') {
		error(409, result.message);
	}
	if (result.status === 'failed') {
		error(result.httpStatus ?? 400, result.message);
	}
	if (result.status === 'exists') return sonarrTitleState(tmdbId);
	return {
		...(await sonarrTitleState(tmdbId)),
		message: `${result.title} wurde zu Sonarr hinzugefügt.`
	};
});
