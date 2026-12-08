import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = ({ locals }) => {
	const current = locals.user;
	return {
		user: current ? { role: current.role } : null
	};
};
