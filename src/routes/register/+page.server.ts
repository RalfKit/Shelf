import { auth } from '#lib/server/auth.js';
import { isInputError, readAccount } from '#lib/server/users.js';
import { APIError } from 'better-auth';
import { fail, redirect } from '@sveltejs/kit';
import type { Actions } from './$types';

export const actions: Actions = {
	default: async ({ request }) => {
		const form = await request.formData();
		const parsed = readAccount(form, false);
		if (isInputError(parsed)) {
			return fail(400, {
				message: parsed.error,
				email: String(form.get('email') ?? ''),
				name: String(form.get('name') ?? '')
			});
		}

		try {
			await auth.api.signUpEmail({
				body: { email: parsed.email, name: parsed.name, password: parsed.password },
				headers: request.headers
			});
		} catch (cause) {
			if (!(cause instanceof APIError)) throw cause;
			const taken = cause.message.toLowerCase().includes('exist') || String(cause.status) === '422';
			return fail(400, {
				message: taken
					? 'Diese E-Mail-Adresse ist schon vergeben.'
					: 'Das Konto konnte nicht angelegt werden.',
				email: parsed.email,
				name: String(form.get('name') ?? '')
			});
		}

		redirect(303, '/');
	}
};
