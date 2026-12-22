import { building } from '$app/env';
import { defineEnvVars } from '@sveltejs/kit/env';

function required(name: string) {
	return (value: string | undefined) => {
		if (value) return value;
		if (building) return '';
		throw new Error(`${name} ist nicht gesetzt`);
	};
}

function optional(value: string | undefined) {
	return value?.trim() ?? '';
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
	},
	TMDB_API_KEY: {
		description: 'Optionaler TMDB-Schlüssel für die Suche: v3-API-Schlüssel oder v4 Read Access Token',
		schema: optional
	},
	JELLYFIN_URL: {
		description: 'Optionale Jellyfin-Adresse, zum Beispiel http://localhost:8096',
		schema: optional
	},
	JELLYFIN_API_KEY: {
		description: 'Optionaler Jellyfin-API-Schlüssel für den lesenden Abgleich',
		schema: optional
	},
	JELLYFIN_ALLOW_INSECURE_TLS: {
		description: 'Optional true, um lokale oder selbstsignierte Jellyfin-HTTPS-Zertifikate zu erlauben',
		schema: optional
	},
	SONARR_URL: {
		description: 'Optionale Sonarr-Adresse, zum Beispiel http://localhost:8989',
		schema: optional
	},
	SONARR_API_KEY: {
		description: 'Optionaler Sonarr-API-Schlüssel',
		schema: optional
	},
	SONARR_ALLOW_INSECURE_TLS: {
		description: 'Optional true, um lokale oder selbstsignierte Sonarr-HTTPS-Zertifikate zu erlauben',
		schema: optional
	},
	RADARR_URL: {
		description: 'Optionale Radarr-Adresse, zum Beispiel http://localhost:7878',
		schema: optional
	},
	RADARR_API_KEY: {
		description: 'Optionaler Radarr-API-Schlüssel',
		schema: optional
	},
	RADARR_ALLOW_INSECURE_TLS: {
		description: 'Optional true, um lokale oder selbstsignierte Radarr-HTTPS-Zertifikate zu erlauben',
		schema: optional
	},
	TRAKT_CLIENT_ID: {
		description: 'Optionale Trakt.tv Client-ID für den Import',
		schema: optional
	},
	TRAKT_CLIENT_SECRET: {
		description: 'Optionales Trakt.tv Client-Secret für den Import',
		schema: optional
	}
});
