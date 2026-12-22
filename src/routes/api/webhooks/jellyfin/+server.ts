import { timingSafeEqual } from 'node:crypto';
import { json } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db/index.js';
import { user } from '#lib/server/db/schema.js';
import { jellyfinConfigRow } from '#lib/server/jellyfin-config.js';
import { triggerJellyfinSyncInBackground } from '#lib/server/jellyfin-sync.js';
import type { RequestHandler } from './$types';

function secretsEqual(left: string, right: string) {
	const a = Buffer.from(left);
	const b = Buffer.from(right);
	if (a.length !== b.length) return false;
	return timingSafeEqual(a, b);
}

function providedSecret(request: Request, url: URL) {
	const query = url.searchParams.get('secret');
	if (query) return query;
	const header = request.headers.get('x-shelf-secret');
	if (header) return header;
	const authorization = request.headers.get('authorization');
	if (authorization?.toLowerCase().startsWith('bearer ')) return authorization.slice(7).trim();
	return '';
}

function shouldSync(payload: Record<string, unknown>) {
	const type = String(payload.NotificationType ?? payload.notificationType ?? payload.Event ?? '');
	if (!type || /test/i.test(type)) return true;
	if (type === 'PlaybackStart' || type === 'PlaybackProgress') return false;
	if (type === 'PlaybackStop') {
		return payload.PlayedToCompletion === true || payload.playedToCompletion === true;
	}
	return type === 'UserDataSaved' || type === 'MarkPlayed';
}

export const POST: RequestHandler = async ({ request, url }) => {
	const row = await jellyfinConfigRow();
	const secret = row.webhookSecret ?? '';
	if (!secret || !secretsEqual(providedSecret(request, url), secret)) {
		return json({ ok: false }, { status: 401 });
	}

	let payload: Record<string, unknown> = {};
	try {
		const body = await request.json();
		if (body && typeof body === 'object') payload = body as Record<string, unknown>;
	} catch {
		payload = {};
	}

	if (shouldSync(payload)) {
		const jellyfinUserId = String(payload.UserId ?? payload.userId ?? '');
		let userId: string | undefined;
		if (jellyfinUserId) {
			const [mapped] = await db
				.select({ id: user.id })
				.from(user)
				.where(eq(user.jellyfinUserId, jellyfinUserId))
				.limit(1);
			userId = mapped?.id;
		}
		triggerJellyfinSyncInBackground(userId ? { userId } : undefined);
	}

	return json({ ok: true });
};
