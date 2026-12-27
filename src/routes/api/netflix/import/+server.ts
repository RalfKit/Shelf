import { error, json } from '@sveltejs/kit';
import {
	parseNetflixCsv,
	parseNetflixFromDate,
	resolveDateOrder,
	type DateOrderChoice
} from '#lib/netflix-activity.js';
import { triggerNetflixImportInBackground } from '#lib/server/netflix-import.js';
import { readImportUpload } from '#lib/server/upload.js';
import type { RequestHandler } from './$types';

function dateOrderChoice(value: FormDataEntryValue | null): DateOrderChoice {
	return value === 'dmy' || value === 'mdy' ? value : 'auto';
}

export const POST: RequestHandler = async ({ locals, request }) => {
	if (!locals.user) error(401, 'Anmeldung erforderlich.');
	const upload = await readImportUpload(request);
	if (!upload.ok) return json({ message: upload.error }, { status: 400 });
	const parsed = parseNetflixCsv(upload.text);
	if (!parsed.ok) return json({ message: parsed.error }, { status: 400 });
	const order = resolveDateOrder(
		parsed.rows.map((row) => row.date),
		dateOrderChoice(upload.form.get('dateOrder'))
	);
	if (!order.ok) return json({ message: order.error }, { status: 400 });
	const replaceUndated =
		upload.form.get('replaceUndated') === 'true' || upload.form.get('replaceUndated') === 'on';
	const fromDateValue = upload.form.get('fromDate');
	const fromDate = parseNetflixFromDate(typeof fromDateValue === 'string' ? fromDateValue : '');
	if (!fromDate.ok) return json({ message: fromDate.error }, { status: 400 });
	const started = triggerNetflixImportInBackground(
		locals.user.id,
		parsed.rows,
		order.order,
		replaceUndated,
		fromDate.fromDate
	);
	return json({
		started,
		message: started ? 'Netflix-Import im Hintergrund gestartet.' : 'Netflix-Import läuft bereits.'
	});
};
