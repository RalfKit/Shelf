export function requestTimeoutMs(timeoutMs: number | undefined, fallback: number) {
	return timeoutMs && timeoutMs > 0 ? timeoutMs : fallback;
}

export function formatTimeout(timeoutMs: number) {
	return timeoutMs % 1000 === 0 ? `${timeoutMs / 1000}s` : `${timeoutMs}ms`;
}

export function timeoutError(timeoutMs: number) {
	const error = new Error(`Timeout nach ${formatTimeout(timeoutMs)}`) as Error & {
		timeoutMs: number;
	};
	error.name = 'TimeoutError';
	error.timeoutMs = timeoutMs;
	return error;
}

export function normalizeRequestError(error: unknown, timeoutMs: number) {
	if (
		error instanceof Error &&
		(error.name === 'TimeoutError' ||
			error.name === 'AbortError' ||
			/aborted due to timeout/i.test(error.message))
	) {
		return timeoutError(timeoutMs);
	}
	return error;
}

export function causeChain(error: unknown) {
	const parts: string[] = [];
	const seen = new Set<unknown>();
	let current: unknown = error;
	while (current && typeof current === 'object' && !seen.has(current)) {
		seen.add(current);
		const entry = current as {
			name?: string;
			code?: string;
			message?: string;
			errno?: number;
			hostname?: string;
			port?: number;
			status?: number;
			timeoutMs?: number;
			cause?: unknown;
		};
		const bits = [
			entry.name,
			entry.code,
			entry.message,
			entry.errno,
			entry.hostname,
			entry.port,
			entry.status
		]
			.filter((value) => value !== undefined && value !== '')
			.map(String);
		if (bits.length > 0) parts.push(bits.join(' '));
		current = entry.cause;
	}
	return parts;
}

function timeoutMsOf(error: unknown) {
	let current: unknown = error;
	const seen = new Set<unknown>();
	while (current && typeof current === 'object' && !seen.has(current)) {
		seen.add(current);
		const entry = current as { timeoutMs?: number; cause?: unknown };
		if (typeof entry.timeoutMs === 'number' && entry.timeoutMs > 0) return entry.timeoutMs;
		current = entry.cause;
	}
	return undefined;
}

function statusOf(error: unknown) {
	let current: unknown = error;
	const seen = new Set<unknown>();
	while (current && typeof current === 'object' && !seen.has(current)) {
		seen.add(current);
		const entry = current as { status?: number; message?: string; cause?: unknown };
		if (typeof entry.status === 'number' && entry.status > 0) return entry.status;
		const match = entry.message?.match(/antwortete mit (\d{3})/i);
		if (match) return Number(match[1]);
		current = entry.cause;
	}
	return undefined;
}

export function isTimeoutError(error: unknown) {
	const text = causeChain(error).join(' ');
	return /TimeoutError|AbortError|Timeout nach|Zeitüberschreitung|aborted due to timeout|UND_ERR_CONNECT_TIMEOUT|ETIMEDOUT/i.test(
		text
	);
}

export function isExpectedRequestError(error: unknown) {
	if (statusOf(error)) return true;
	const text = causeChain(error).join(' ');
	if (!text) return false;
	return (
		isTimeoutError(error) ||
		/ECONNREFUSED|ENOTFOUND|ECONNRESET|EAI_AGAIN|EHOSTUNREACH|ENETUNREACH|fetch failed|CERT|TLS|SSL|UNABLE_TO_VERIFY|SELF_SIGNED|ALTNAME|nicht erreichbar|Verbindung abgelehnt/i.test(
			text
		)
	);
}

export function tlsFailure(error: unknown) {
	return /CERT|TLS|SSL|UNABLE_TO_VERIFY|SELF_SIGNED|ALTNAME/i.test(causeChain(error).join(' '));
}

export function shortRequestFailure(error: unknown, timeoutMs?: number) {
	const status = statusOf(error);
	if (status) return `HTTP ${status}`;
	if (isTimeoutError(error)) {
		const ms = timeoutMsOf(error) ?? timeoutMs;
		return ms ? `Timeout nach ${formatTimeout(ms)}` : 'Timeout';
	}
	const text = causeChain(error).join(' ');
	if (/ECONNREFUSED/i.test(text)) return 'Verbindung abgelehnt';
	if (/ENOTFOUND|EAI_AGAIN/i.test(text)) return 'Host nicht gefunden';
	if (/ECONNRESET/i.test(text)) return 'Verbindung abgebrochen';
	if (/EHOSTUNREACH|ENETUNREACH/i.test(text)) return 'nicht erreichbar';
	if (tlsFailure(error)) return 'TLS-Zertifikat ungültig';
	if (/fetch failed/i.test(text)) return 'nicht erreichbar';
	const detail =
		causeChain(error).find((part) => !/^Error |fetch failed/i.test(part)) ??
		(error instanceof Error ? error.message : '');
	return detail.replace(/\.$/, '') || 'Unbekannter Fehler';
}

export function serviceErrorMessage(prefix: string, error: unknown, timeoutMs?: number) {
	if (error instanceof Error && error.message.startsWith(`${prefix}-Anfrage fehlgeschlagen:`)) {
		return error.message;
	}
	const detail = shortRequestFailure(error, timeoutMs);
	const hint = tlsFailure(error)
		? ' Lokale/selbstsignierte Zertifikate erlauben, oder NODE_OPTIONS=--use-system-ca bzw. NODE_EXTRA_CA_CERTS setzen.'
		: '';
	return `${prefix}-Anfrage fehlgeschlagen: ${detail}.${hint}`;
}
