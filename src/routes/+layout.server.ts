import { themeFor } from '#lib/server/catalog.js';
import { themePreference } from '#lib/theme.js';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = async ({ locals }) => {
	const current = locals.user;
	const theme = current ? themePreference(await themeFor(current.id)) : 'system';
	locals.theme = theme;
	return {
		user: current ? { role: current.role } : null,
		theme
	};
};
