import { building } from '$app/env';
import { redirect } from '@sveltejs/kit';
import type { Handle } from '@sveltejs/kit/hooks';
import { auth } from '#lib/server/auth.js';
import { svelteKitHandler } from 'better-auth/svelte-kit';
import { db } from '#lib/server/db/index.js';
import { user } from '#lib/server/db/schema.js';
import { registrationOpen } from '#lib/server/settings.js';

async function hasUsers() {
	const existing = await db.select({ id: user.id }).from(user).limit(1);
	return existing.length > 0;
}

function isAsset(pathname: string) {
	return pathname.startsWith('/_app/') || pathname === '/robots.txt' || pathname === '/favicon.ico';
}

export const handle: Handle = async ({ event, resolve }) => {
	if (building) return svelteKitHandler({ event, resolve, auth, building });

	let pathname = event.url.pathname;
	try {
		pathname = decodeURIComponent(pathname);
	} catch {
		// keep the raw path
	}

	if (isAsset(pathname)) return svelteKitHandler({ event, resolve, auth, building });

	if (pathname.startsWith('/api/auth/sign-up') && !(await registrationOpen())) {
		return new Response('Registrierung ist geschlossen.', { status: 403 });
	}

	const session = await auth.api.getSession({ headers: event.request.headers });
	event.locals.user = session?.user ?? null;
	event.locals.session = session?.session ?? null;

	if (!pathname.startsWith('/api/auth')) {
		const setup = !(await hasUsers());
		const open = setup ? false : await registrationOpen();
		const routeId = event.route.id;
		const isSetup = routeId === '/einrichten';
		const isLogin = routeId === '/anmelden';
		const isRegister = routeId === '/registrieren';

		if (event.locals.user && (isLogin || isSetup || isRegister)) redirect(303, '/');
		if (setup && !isSetup) redirect(303, '/einrichten');
		if (!setup && isSetup) redirect(303, '/anmelden');
		if (!setup && isRegister && !open) redirect(303, '/anmelden');
		if (!setup && !event.locals.user && !isLogin && !(isRegister && open)) redirect(303, '/anmelden');
	}

	return svelteKitHandler({ event, resolve, auth, building });
};
