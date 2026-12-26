import { error, json } from '@sveltejs/kit';
import { parseSofaExport } from '#lib/sofa-export.js';
import { triggerSofaImportInBackground } from '#lib/server/sofa-import.js';
import { readImportUpload } from '#lib/server/upload.js';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ locals, request }) => {
	if (!locals.user) error(401, 'Anmeldung erforderlich.');
	const upload = await readImportUpload(request);
	if (!upload.ok) return json({ message: upload.error }, { status: 400 });
	const parsed = parseSofaExport(upload.text);
	if (!parsed.ok) return json({ message: parsed.error }, { status: 400 });
	const replaceUndated =
		upload.form.get('replaceUndated') === 'true' || upload.form.get('replaceUndated') === 'on';
	const started = triggerSofaImportInBackground(locals.user.id, parsed.data, replaceUndated);
	return json({
		started,
		message: started ? 'Sofa-Import im Hintergrund gestartet.' : 'Sofa-Import läuft bereits.'
	});
};
