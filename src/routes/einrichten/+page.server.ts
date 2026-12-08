import { auth, shelfEmail } from '#lib/server/auth.js';
import { isInputError, readNewUser } from '#lib/server/users.js';
import { APIError } from 'better-auth';
import { fail, redirect } from '@sveltejs/kit';
import type { Actions } from './$types';

export const actions: Actions = {
	default: async ({ request }) => {
		const form = await request.formData();
		const parsed = readNewUser(form, false);
		if (isInputError(parsed)) return fail(400, { message: parsed.error, username: String(form.get('username') ?? ''), name: String(form.get('name') ?? '') });

		try {
			await auth.api.signUpEmail({
				body: {
					email: shelfEmail(parsed.username),
					name: parsed.name,
					password: parsed.password,
					username: parsed.username
				},
				headers: request.headers
			});
		} catch (error) {
			if (!(error instanceof APIError)) throw error;
			const taken = error.message.toLowerCase().includes('exist') || error.status === 422;
			return fail(400, {
				message: taken ? 'Der Benutzername ist schon vergeben.' : 'Der Admin konnte nicht angelegt werden.',
				username: parsed.username,
				name: parsed.name
			});
		}

		redirect(303, '/');
	}
};
