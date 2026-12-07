import { building } from '$app/env';
import { defineEnvVars } from '@sveltejs/kit/env';

export const variables = defineEnvVars({
	DATABASE_URL: {
		description: 'Pfad zur SQLite-Datei',
		schema: (value) => {
			if (value) return value;
			if (building) return '';
			throw new Error('DATABASE_URL ist nicht gesetzt');
		}
	}
});
