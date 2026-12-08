import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = ({ locals }) => {
	const current = locals.user;
	return {
		user: current ? { name: current.name, email: current.email, role: current.role } : null
	};
};
