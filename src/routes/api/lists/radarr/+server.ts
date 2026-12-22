import { timingSafeEqual } from 'node:crypto';
import { json } from '@sveltejs/kit';
import { radarrConfigRow } from '#lib/server/radarr-config.js';
import { plannedRadarrList } from '#lib/server/radarr-sync.js';
import type { RequestHandler } from './$types';

function secretsEqual(left: string, right: string) {
	const a = Buffer.from(left);
	const b = Buffer.from(right);
	if (a.length !== b.length) return false;
	return timingSafeEqual(a, b);
}

function providedToken(request: Request, url: URL) {
	const query = url.searchParams.get('token');
	if (query) return query;
	const authorization = request.headers.get('authorization');
	if (authorization?.toLowerCase().startsWith('bearer ')) return authorization.slice(7).trim();
	return '';
}

export const GET: RequestHandler = async ({ request, url }) => {
	const row = await radarrConfigRow();
	const token = row.listToken ?? '';
	if (!token || !secretsEqual(providedToken(request, url), token)) {
		return json({ ok: false }, { status: 401 });
	}
	return json(await plannedRadarrList());
};
