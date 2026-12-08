import { auth } from '#lib/server/auth.js';
import { db } from '#lib/server/db/index.js';
import { user } from '#lib/server/db/schema.js';
import { registrationOpen, setRegistrationOpen } from '#lib/server/settings.js';
import { isInputError, readAccount, readPassword } from '#lib/server/users.js';
import { error, fail, redirect } from '@sveltejs/kit';
import { APIError } from 'better-auth';
import type { Actions, PageServerLoad } from './$types';

function requireAdmin(locals: App.Locals) {
	if (!locals.user) redirect(303, '/anmelden');
	if (locals.user.role !== 'admin') error(403, 'Nur Administratoren dürfen die Verwaltung öffnen.');
	return locals.user;
}

export const load: PageServerLoad = async ({ locals }) => {
	const current = requireAdmin(locals);
	const people = await db
		.select({ id: user.id, name: user.name, email: user.email, role: user.role })
		.from(user);
	return { people, selfId: current.id, openRegistration: await registrationOpen() };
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
