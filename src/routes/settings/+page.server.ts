import { isThemePreference, themePreference } from '#lib/theme.js';
import { appVersion } from '#lib/server/app-version.js';
import { auth } from '#lib/server/auth.js';
import { db } from '#lib/server/db/index.js';
import { user } from '#lib/server/db/schema.js';
import { isInputError, readPassword } from '#lib/server/users.js';
import { disconnectTraktUser, traktSettingsView } from '#lib/server/trakt-config.js';
import { traktImportProgress } from '#lib/server/trakt-import.js';
import { sofaImportProgress } from '#lib/server/sofa-import.js';
import { netflixImportProgress } from '#lib/server/netflix-import.js';
import { error, fail, redirect } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { APIError } from 'better-auth';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
	if (!locals.user) redirect(303, '/login');
	const [row] = await db
		.select({
			email: user.email,
			name: user.name,
			metadataLanguage: user.metadataLanguage,
			theme: user.theme,
			pauseAfterDays: user.pauseAfterDays,
			hideTrackedRecommendations: user.hideTrackedRecommendations
		})
		.from(user)
		.where(eq(user.id, locals.user.id))
		.limit(1);
	if (!row) error(401, 'Nicht angemeldet');
	return {
		email: row.email,
		name: row.name,
		metadataLanguage: row.metadataLanguage === 'en' ? 'en' : 'de',
		theme: themePreference(row.theme),
		pauseAfterDays: row.pauseAfterDays ?? 14,
		hideTrackedRecommendations: row.hideTrackedRecommendations ?? true,
		isAdmin: locals.user.role === 'admin',
		trakt: await traktSettingsView(locals.user.id),
		traktImport: traktImportProgress(locals.user.id),
		sofaImport: sofaImportProgress(locals.user.id),
		netflixImport: netflixImportProgress(locals.user.id),
		traktResult: url.searchParams.get('trakt'),
		traktReason: url.searchParams.get('reason'),
		appVersion: appVersion()
	};
};

export const actions: Actions = {
	name: async ({ request, locals }) => {
		if (!locals.user) redirect(303, '/login');
		const form = await request.formData();
		const name = String(form.get('name') ?? '').trim();
		if (name.length < 1 || name.length > 80)
			return fail(400, { message: 'Der Name fehlt oder ist zu lang.' });
		try {
			await auth.api.updateUser({ body: { name }, headers: request.headers });
		} catch (cause) {
			if (!(cause instanceof APIError)) throw cause;
			return fail(400, { message: 'Der Name konnte nicht gespeichert werden.' });
		}
		return { saved: 'Name gespeichert.' };
	},
	sprache: async ({ request, locals }) => {
		if (!locals.user) redirect(303, '/login');
		const form = await request.formData();
		const language = String(form.get('language') ?? '');
		if (language !== 'de' && language !== 'en')
			return fail(400, { message: 'Die Sprache ist ungültig.' });
		await db
			.update(user)
			.set({ metadataLanguage: language, updatedAt: new Date() })
			.where(eq(user.id, locals.user.id));
		return { saved: 'Sprache gespeichert.' };
	},
	pause: async ({ request, locals }) => {
		if (!locals.user) redirect(303, '/login');
		const form = await request.formData();
		const days = Number(String(form.get('pauseAfterDays') ?? ''));
		if (!Number.isInteger(days) || days < 0 || days > 3650) {
			return fail(400, { message: 'Die Anzahl der Tage ist ungültig.' });
		}
		await db
			.update(user)
			.set({ pauseAfterDays: days, updatedAt: new Date() })
			.where(eq(user.id, locals.user.id));
		return { saved: 'Automatisches Pausieren gespeichert.' };
	},
	vorschlaege: async ({ request, locals }) => {
		if (!locals.user) redirect(303, '/login');
		const form = await request.formData();
		const hideTrackedRecommendations = form.get('hideTrackedRecommendations') === 'on';
		await db
			.update(user)
			.set({ hideTrackedRecommendations, updatedAt: new Date() })
			.where(eq(user.id, locals.user.id));
		return { saved: 'Vorschläge gespeichert.' };
	},
	design: async ({ request, locals }) => {
		if (!locals.user) redirect(303, '/login');
		const form = await request.formData();
		const theme = String(form.get('theme') ?? '');
		if (!isThemePreference(theme)) return fail(400, { message: 'Das Design ist ungültig.' });
		await db.update(user).set({ theme, updatedAt: new Date() }).where(eq(user.id, locals.user.id));
		locals.theme = theme;
		return { saved: 'Design gespeichert.' };
	},
	passwort: async ({ request, locals }) => {
		if (!locals.user) redirect(303, '/login');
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
	},
	traktDisconnect: async ({ locals }) => {
		if (!locals.user) redirect(303, '/login');
		await disconnectTraktUser(locals.user.id);
		return { saved: 'Trakt getrennt.' };
	}
};
