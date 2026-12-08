import { auth } from '#lib/server/auth.js';
import { APIError } from 'better-auth';
import { fail, redirect } from '@sveltejs/kit';
import type { Actions } from './$types';

export const actions: Actions = {
	default: async ({ request }) => {
		const form = await request.formData();
		const username = String(form.get('username') ?? '').trim();
		const password = String(form.get('password') ?? '');

		try {
			await auth.api.signInUsername({
				body: { username, password },
				headers: request.headers
			});
		} catch (cause) {
			if (!(cause instanceof APIError)) throw cause;
			return fail(400, { message: 'Benutzername oder Passwort ist falsch.', username });
		}

		redirect(303, '/');
	}
};
