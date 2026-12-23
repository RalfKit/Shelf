import { auth } from '#lib/server/auth.js';
import { registrationOpen } from '#lib/server/settings.js';
import { APIError } from 'better-auth';
import { fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async () => {
	return { openRegistration: await registrationOpen() };
};

export const actions: Actions = {
	default: async ({ request }) => {
		const form = await request.formData();
		const email = String(form.get('email') ?? '')
			.trim()
			.toLowerCase();
		const password = String(form.get('password') ?? '');

		try {
			await auth.api.signInEmail({
				body: { email, password },
				headers: request.headers
			});
		} catch (cause) {
			if (!(cause instanceof APIError)) throw cause;
			return fail(400, { message: 'E-Mail oder Passwort ist falsch.', email });
		}

		redirect(303, '/');
	}
};
