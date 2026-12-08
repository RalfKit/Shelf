import { building } from '$app/env';
import { defineEnvVars } from '@sveltejs/kit/env';

function required(name: string) {
	return (value: string | undefined) => {
		if (value) return value;
		if (building) return '';
		throw new Error(`${name} ist nicht gesetzt`);
	};
}

export const variables = defineEnvVars({
	DATABASE_URL: {
		description: 'Pfad zur SQLite-Datei',
		schema: required('DATABASE_URL')
	},
	BETTER_AUTH_SECRET: {
		description: 'Geheimnis für die Sitzungen',
		schema: required('BETTER_AUTH_SECRET')
	},
	BETTER_AUTH_URL: {
		description: 'Öffentliche Herkunft der App, zum Beispiel http://localhost:5173',
		schema: required('BETTER_AUTH_URL')
	}
});
