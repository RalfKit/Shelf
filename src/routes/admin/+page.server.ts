import { auth, shelfEmail } from '#lib/server/auth.js';
import { db } from '#lib/server/db/index.js';
import { user } from '#lib/server/db/schema.js';
import { isInputError, readNewUser } from '#lib/server/users.js';
import { error, fail, redirect } from '@sveltejs/kit';
import { APIError } from 'better-auth';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	if (!locals.user) redirect(303, '/anmelden');
	if (locals.user.role !== 'admin') error(403, 'Nur Administratoren dürfen den Haushalt verwalten.');

	const people = await db
		.select({
			id: user.id,
			name: user.name,
			username: user.username,
			role: user.role
		})
		.from(user);

	return { people };
};

export const actions: Actions = {
	default: async ({ request, locals }) => {
		if (!locals.user) redirect(303, '/anmelden');
		if (locals.user.role !== 'admin') error(403, 'Nur Administratoren dürfen Personen anlegen.');

		const form = await request.formData();
		const parsed = readNewUser(form, true);
		if (isInputError(parsed)) {
			return fail(400, {
				message: parsed.error,
				username: String(form.get('username') ?? ''),
				name: String(form.get('name') ?? ''),
				role: String(form.get('role') ?? 'user')
			});
		}

		try {
			await auth.api.createUser({
				body: {
					email: shelfEmail(parsed.username),
					name: parsed.name,
					password: parsed.password,
					role: parsed.role,
					data: { username: parsed.username }
				},
				headers: request.headers
			});
		} catch (cause) {
			if (!(cause instanceof APIError)) throw cause;
			return fail(400, {
				message: 'Die Person konnte nicht angelegt werden. Der Benutzername ist vielleicht schon vergeben.',
				username: parsed.username,
				name: parsed.name,
				role: parsed.role
			});
		}

		redirect(303, '/admin');
	}
};
