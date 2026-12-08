import { eq } from 'drizzle-orm';
import { db } from './db/index.js';
import { settings } from './db/schema';

export async function registrationOpen() {
	const [row] = await db
		.select({ openRegistration: settings.openRegistration })
		.from(settings)
		.where(eq(settings.id, 1))
		.limit(1);
	return row?.openRegistration === true;
}

export async function setRegistrationOpen(open: boolean) {
	await db.update(settings).set({ openRegistration: open }).where(eq(settings.id, 1));
}
