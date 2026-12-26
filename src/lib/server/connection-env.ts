export type ConfigSource = 'env' | 'db' | 'none';

export function envValueSet(value: string | null | undefined) {
	return Boolean(value?.trim());
}

export function parseEnvFlag(value: string) {
	return /^(1|true|yes)$/i.test(value.trim());
}

export function normalizeUrl(value: string | null | undefined) {
	return (value ?? '').trim().replace(/\/+$/, '');
}

export function fieldSource(dbValue: string, envValue: string): ConfigSource {
	if (dbValue.trim()) return 'db';
	if (envValue.trim()) return 'env';
	return 'none';
}

export function tlsSource(
	dbValue: boolean | null | undefined,
	envConfigured: boolean
): ConfigSource {
	if (dbValue === true || dbValue === false) return 'db';
	if (envConfigured) return 'env';
	return 'none';
}

export function envConnectionConfigured(values: {
	url?: string;
	apiKey?: string;
	tls?: string;
	clientId?: string;
}) {
	return Boolean(
		values.url?.trim() || values.apiKey?.trim() || values.tls?.trim() || values.clientId?.trim()
	);
}

export function envBadgeActive(input: {
	envConfigured: boolean;
	urlSource?: ConfigSource;
	keySource?: ConfigSource;
	idSource?: ConfigSource;
}) {
	if (!input.envConfigured) return false;
	return input.urlSource === 'env' || input.keySource === 'env' || input.idSource === 'env';
}

export function resetConnectionOverrides(input: {
	dbUrl: string | null | undefined;
	dbApiKey: string | null | undefined;
	dbAllowInsecureTls: boolean | null | undefined;
	envUrl: string;
	envApiKey: string;
	envTlsConfigured: boolean;
}) {
	return {
		url: envValueSet(input.envUrl) ? null : normalizeUrl(input.dbUrl) || null,
		apiKey: envValueSet(input.envApiKey) ? null : input.dbApiKey?.trim() || null,
		allowInsecureTls: input.envTlsConfigured
			? null
			: input.dbAllowInsecureTls === true || input.dbAllowInsecureTls === false
				? input.dbAllowInsecureTls
				: null
	};
}

export function resetClientId(dbClientId: string | null | undefined, envClientId: string) {
	if (envValueSet(envClientId)) return null;
	return dbClientId?.trim() || null;
}

export function nextAllowInsecureTls(input: {
	submitted: boolean;
	current: boolean | null | undefined;
	envValue: boolean;
	envConfigured: boolean;
}) {
	if (input.current === true || input.current === false) return input.submitted;
	const fallback = input.envConfigured ? input.envValue : false;
	if (input.submitted === fallback) return null;
	return input.submitted;
}

export function effectiveAllowInsecureTls(dbValue: boolean | null | undefined, envValue: boolean) {
	if (dbValue === true || dbValue === false) return dbValue;
	return envValue;
}

export function effectiveConnection(input: {
	dbUrl: string | null | undefined;
	dbApiKey: string | null | undefined;
	dbAllowInsecureTls: boolean | null | undefined;
	envUrl: string;
	envApiKey: string;
	envAllowInsecureTls: boolean;
}) {
	const url = normalizeUrl(input.dbUrl) || normalizeUrl(input.envUrl);
	const apiKey = input.dbApiKey?.trim() || input.envApiKey.trim();
	if (!url || !apiKey) return null;
	return {
		url,
		apiKey,
		allowInsecureTls: effectiveAllowInsecureTls(input.dbAllowInsecureTls, input.envAllowInsecureTls)
	};
}
