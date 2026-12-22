import { auth } from '#lib/server/auth.js';
import { db } from '#lib/server/db/index.js';
import { user } from '#lib/server/db/schema.js';
import { registrationOpen, setRegistrationOpen } from '#lib/server/settings.js';
import {
	effectiveJellyfinConnection,
	jellyfinAdminView,
	regenerateWebhookSecret,
	saveJellyfinSettings,
	syncIntervals
} from '#lib/server/jellyfin-config.js';
import { getJellyfinUsers, jellyfinErrorMessage, testJellyfinConnection } from '#lib/server/jellyfin.js';
import { jellyfinSyncProgress, triggerJellyfinSyncInBackground } from '#lib/server/jellyfin-sync.js';
import { jellyfinConfig } from '#lib/server/db/schema.js';
import { eq } from 'drizzle-orm';
import { BETTER_AUTH_URL } from '$app/env/private';
import { isInputError, readAccount, readPassword } from '#lib/server/users.js';
import { error, fail, redirect } from '@sveltejs/kit';
import { APIError } from 'better-auth';
import type { Actions, PageServerLoad } from './$types';

function requireAdmin(locals: App.Locals) {
	if (!locals.user) redirect(303, '/login');
	if (locals.user.role !== 'admin') error(403, 'Nur Administratoren dürfen die Verwaltung öffnen.');
	return locals.user;
}

export const load: PageServerLoad = async ({ locals }) => {
	const current = requireAdmin(locals);
	const people = await db
		.select({
			id: user.id,
			name: user.name,
			email: user.email,
			role: user.role,
			jellyfinUserId: user.jellyfinUserId
		})
		.from(user);
	const jellyfin = await jellyfinAdminView();
	let jellyfinUsers: { id: string; name: string }[] = [];
	const connection = await effectiveJellyfinConnection();
	if (connection) {
		try {
			jellyfinUsers = await getJellyfinUsers({ ...connection, timeoutMs: 5000 });
		} catch {
			jellyfinUsers = [];
		}
	}
	return {
		people,
		selfId: current.id,
		openRegistration: await registrationOpen(),
		jellyfin,
		jellyfinUsers,
		sync: jellyfinSyncProgress(),
		webhookUrl: `${BETTER_AUTH_URL.replace(/\/+$/, '')}/api/webhooks/jellyfin`
	};
};

export const actions: Actions = {
	registrierung: async ({ request, locals }) => {
		requireAdmin(locals);
		const form = await request.formData();
		await setRegistrationOpen(form.get('open') === 'on');
		redirect(303, '/admin');
	},
	anlegen: async ({ request, locals }) => {
		requireAdmin(locals);
		const form = await request.formData();
		const parsed = readAccount(form, true);
		if (isInputError(parsed)) {
			return fail(400, { message: parsed.error, email: parsed.error ? String(form.get('email') ?? '') : '' });
		}
		try {
			await auth.api.createUser({
				body: {
					email: parsed.email,
					name: parsed.name,
					password: parsed.password,
					role: parsed.role
				},
				headers: request.headers
			});
		} catch (cause) {
			if (!(cause instanceof APIError)) throw cause;
			return fail(400, { message: 'Die Person konnte nicht angelegt werden. Die E-Mail ist vielleicht schon vergeben.', email: parsed.email });
		}
		redirect(303, '/admin');
	},
	rolle: async ({ request, locals }) => {
		const current = requireAdmin(locals);
		const form = await request.formData();
		const userId = String(form.get('userId') ?? '');
		const role = String(form.get('role') ?? '');
		if (userId === current.id) return fail(400, { message: 'Die eigene Rolle lässt sich hier nicht ändern.' });
		if (role !== 'admin' && role !== 'user') return fail(400, { message: 'Die Rolle ist ungültig.' });
		try {
			await auth.api.setRole({ body: { userId, role }, headers: request.headers });
		} catch (cause) {
			if (!(cause instanceof APIError)) throw cause;
			return fail(400, { message: 'Die Rolle konnte nicht geändert werden.' });
		}
		redirect(303, '/admin');
	},
	jellyfin: async ({ request, locals }) => {
		requireAdmin(locals);
		const form = await request.formData();
		const intent = String(form.get('intent') ?? 'save');
		if (intent === 'secret') {
			await regenerateWebhookSecret();
			return { saved: 'Webhook-Geheimnis erneuert.' };
		}
		if (intent === 'test') {
			const connection = await effectiveJellyfinConnection();
			if (!connection) return fail(400, { message: 'Jellyfin ist nicht eingerichtet.' });
			try {
				const info = await testJellyfinConnection(connection);
				await db
					.update(jellyfinConfig)
					.set({ serverId: info.id, serverName: info.name })
					.where(eq(jellyfinConfig.id, 1));
				return { saved: `Verbunden mit ${info.name}${info.version ? ` (${info.version})` : ''}.` };
			} catch (cause) {
				return fail(400, { message: jellyfinErrorMessage(cause) });
			}
		}
		if (intent === 'sync') {
			const connection = await effectiveJellyfinConnection();
			if (!connection) return fail(400, { message: 'Jellyfin ist nicht eingerichtet.' });
			const started = triggerJellyfinSyncInBackground();
			return { saved: started ? 'Synchronisierung im Hintergrund gestartet.' : 'Synchronisierung läuft bereits.' };
		}
		const interval = Number(String(form.get('syncIntervalMinutes') ?? ''));
		if (!syncIntervals.includes(interval as (typeof syncIntervals)[number])) {
			return fail(400, { message: 'Das Sync-Intervall ist ungültig.' });
		}
		await saveJellyfinSettings({
			url: String(form.get('url') ?? ''),
			apiKey: String(form.get('apiKey') ?? ''),
			syncIntervalMinutes: interval,
			clearKey: form.get('clearKey') === 'on',
			allowInsecureTls: form.get('allowInsecureTls') === 'on'
		});
		return { saved: 'Jellyfin gespeichert.' };
	},
	jellyfinUser: async ({ request, locals }) => {
		requireAdmin(locals);
		const form = await request.formData();
		const userId = String(form.get('userId') ?? '');
		const jellyfinUserId = String(form.get('jellyfinUserId') ?? '').trim();
		if (!userId) return fail(400, { message: 'Die Person ist ungültig.' });
		let jellyfinUserName: string | null = null;
		if (jellyfinUserId) {
			const connection = await effectiveJellyfinConnection();
			if (connection) {
				try {
					jellyfinUserName = (await getJellyfinUsers(connection)).find((entry) => entry.id === jellyfinUserId)?.name ?? null;
				} catch {
					jellyfinUserName = null;
				}
			}
			const taken = await db
				.select({ id: user.id })
				.from(user)
				.where(eq(user.jellyfinUserId, jellyfinUserId));
			if (taken.some((row) => row.id !== userId)) {
				return fail(400, { message: 'Dieser Jellyfin-Benutzer ist schon verknüpft.' });
			}
		}
		await db
			.update(user)
			.set({
				jellyfinUserId: jellyfinUserId || null,
				jellyfinUserName
			})
			.where(eq(user.id, userId));
		return { saved: 'Zuordnung gespeichert.' };
	},
	passwort: async ({ request, locals }) => {
		const current = requireAdmin(locals);
		const form = await request.formData();
		const userId = String(form.get('userId') ?? '');
		if (userId === current.id) return fail(400, { message: 'Das eigene Passwort änderst du im Konto.' });
		const parsed = readPassword(form);
		if (isInputError(parsed)) return fail(400, { message: parsed.error });
		try {
			await auth.api.setUserPassword({
				body: { userId, newPassword: parsed.password },
				headers: request.headers
			});
		} catch (cause) {
			if (!(cause instanceof APIError)) throw cause;
			return fail(400, { message: 'Das Passwort konnte nicht gesetzt werden.' });
		}
		redirect(303, '/admin');
	}
};
