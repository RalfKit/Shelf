import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = ({ locals }) => {
	const current = locals.user;
	return {
		user: current
			? { name: current.name, username: current.username, role: current.role }
			: null
	};
};
