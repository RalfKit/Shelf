import { auth } from '#lib/server/auth.js';
import { db } from '#lib/server/db/index.js';
import { user } from '#lib/server/db/schema.js';
import { isInputError, readPassword } from '#lib/server/users.js';
import { error, fail, redirect } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { APIError } from 'better-auth';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	if (!locals.user) redirect(303, '/anmelden');
	const [row] = await db
		.select({
			email: user.email,
			name: user.name,
			metadataLanguage: user.metadataLanguage,
			role: user.role
		})
		.from(user)
		.where(eq(user.id, locals.user.id))
		.limit(1);
	if (!row) error(401, 'Nicht angemeldet');
	return {
		email: row.email,
		name: row.name,
		metadataLanguage: row.metadataLanguage === 'en' ? 'en' : 'de',
		admin: row.role === 'admin'
	};
};

export const actions: Actions = {
	sprache: async ({ request, locals }) => {
		if (!locals.user) redirect(303, '/anmelden');
		const form = await request.formData();
		const language = String(form.get('language') ?? '');
		if (language !== 'de' && language !== 'en') return fail(400, { message: 'Die Sprache ist ungültig.' });
		await db.update(user).set({ metadataLanguage: language, updatedAt: new Date() }).where(eq(user.id, locals.user.id));
		return { saved: 'Sprache gespeichert.' };
	},
	passwort: async ({ request, locals }) => {
		if (!locals.user) redirect(303, '/anmelden');
		const form = await request.formData();
		const parsed = readPassword(form);
		if (isInputError(parsed)) return fail(400, { message: parsed.error });
		const currentPassword = String(form.get('currentPassword') ?? '');
		try {
			await auth.api.changePassword({
				body: { currentPassword, newPassword: parsed.password, revokeOtherSessions: false },
				headers: request.headers
			});
		} catch (cause) {
			if (!(cause instanceof APIError)) throw cause;
			return fail(400, { message: 'Das aktuelle Passwort ist falsch.' });
		}
		return { saved: 'Passwort geändert.' };
	}
};
