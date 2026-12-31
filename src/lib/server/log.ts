import { AsyncLocalStorage } from 'node:async_hooks';
import { isExpectedRequestError, shortRequestFailure } from './http-error.js';

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

export type LogContext = {
	action?: string;
	title?: string;
	tmdbId?: number;
	mediaType?: 'movie' | 'tv' | 'series';
	user?: string;
	quietRequests?: boolean;
	waitedOn?: string;
};

const ranks: Record<LogLevel, number> = {
	debug: 10,
	info: 20,
	warn: 30,
	error: 40
};

const storage = new AsyncLocalStorage<LogContext>();

const actionLabels: Record<string, string> = {
	'mark-watched': 'Als gesehen markieren',
	'jellyfin-sync': 'Jellyfin-Sync',
	'sofa-import': 'Sofa-Import',
	'netflix-import': 'Netflix-Import',
	'trakt-import': 'Trakt-Import',
	'watchlist-add': 'Watchlist',
	'delete-history': 'Verlauf löschen',
	'status-change': 'Status ändern'
};

export function actionLabel(action: string) {
	return actionLabels[action] ?? action;
}

export function currentLogLevel(): LogLevel {
	const raw = process.env.LOG_LEVEL?.trim().toLowerCase();
	if (raw === 'debug' || raw === 'info' || raw === 'warn' || raw === 'error') return raw;
	return 'info';
}

function enabled(level: LogLevel) {
	return ranks[level] >= ranks[currentLogLevel()];
}

export function redactSecrets(text: string) {
	return text
		.replace(/([?&](?:api[_-]?key|apikey|access_token|refresh_token|token)=)[^&\s]+/gi, '$1***')
		.replace(/(Bearer\s+)\S+/gi, '$1***')
		.replace(/(X-Api-Key:\s*)\S+/gi, '$1***');
}

export function formatLogTimestamp(date = new Date()) {
	const pad = (value: number) => String(value).padStart(2, '0');
	return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

function write(level: LogLevel, prefix: string, message: string, error?: unknown) {
	if (!enabled(level)) return;
	const line = redactSecrets(`${formatLogTimestamp()} [${prefix}] ${message}`);
	if (level === 'debug') console.debug(line);
	else if (level === 'info') console.log(line);
	else if (level === 'warn') console.warn(line);
	else if (error !== undefined && !isExpectedRequestError(error)) console.error(line, error);
	else console.error(line);
}

export function logDebug(prefix: string, message: string) {
	write('debug', prefix, message);
}

export function logInfo(prefix: string, message: string) {
	write('info', prefix, message);
}

export function logWarn(prefix: string, message: string) {
	write('warn', prefix, message);
}

export function logError(prefix: string, message: string, error?: unknown) {
	write('error', prefix, message, error);
}

export function logContext() {
	return storage.getStore() ?? {};
}

export function noteWaitedOn(reason: string) {
	const current = storage.getStore();
	if (current) current.waitedOn = reason;
}

function mergeAction(current: string | undefined, next: string | undefined) {
	if (!next) return current;
	if (!current || current === next || current.endsWith(`: ${next}`)) return current ?? next;
	return `${current}: ${next}`;
}

export function withLogContext<T>(patch: LogContext, fn: () => Promise<T>): Promise<T> {
	const current = storage.getStore() ?? {};
	return storage.run(
		{
			...current,
			...patch,
			action: mergeAction(current.action, patch.action),
			quietRequests: patch.quietRequests ?? current.quietRequests
		},
		fn
	);
}

export function tmdbKindLabel(mediaType: 'movie' | 'tv' | 'series' | null | undefined) {
	if (mediaType === 'movie') return 'Film';
	if (mediaType === 'tv' || mediaType === 'series') return 'Serie';
	return null;
}

export function tmdbSubject(
	mediaType: 'movie' | 'tv' | 'series',
	tmdbId: number,
	title?: string | null
) {
	const kind = tmdbKindLabel(mediaType) ?? 'Titel';
	const name = title?.trim();
	return name ? `${kind} „${name}“ (TMDB ${tmdbId})` : `${kind} (TMDB ${tmdbId})`;
}

export function tmdbLoadFailure(
	mediaType: 'movie' | 'tv' | 'series',
	tmdbId: number,
	title: string | null | undefined,
	detail: string
) {
	return `${tmdbSubject(mediaType, tmdbId, title)} laden fehlgeschlagen: ${detail}`;
}

export function formatSubject(context: LogContext = logContext()) {
	const parts: string[] = [];
	if (context.tmdbId && context.mediaType) {
		parts.push(tmdbSubject(context.mediaType, context.tmdbId, context.title));
	} else {
		const kind = tmdbKindLabel(context.mediaType);
		if (kind && context.title) parts.push(`${kind} „${context.title}“`);
		else if (context.title) parts.push(`„${context.title}“`);
		else if (kind) parts.push(kind);
		if (context.tmdbId) parts.push(`TMDB ${context.tmdbId}`);
	}
	if (context.user) parts.push(`Benutzer ${context.user}`);
	return parts.join(', ');
}

export function createRunLogger(service: string, name: string) {
	const started = Date.now();
	let lastProgressAt = started;
	let announced = false;
	let totalCount = 0;
	return {
		start(total: number) {
			totalCount = total;
			logDebug(service, `${name} gestartet (${total})`);
		},
		progress(processed: number, total: number, phase?: string) {
			const now = Date.now();
			if (now - started < 60_000) return;
			if (now - lastProgressAt < 60_000 && announced) return;
			lastProgressAt = now;
			if (!announced) {
				announced = true;
				logInfo(service, `${name} gestartet (${totalCount || total})`);
			}
			logInfo(
				service,
				`${name}: ${processed}/${total}${phase ? ` (${phase})` : ''} (${formatDuration(now - started)})`
			);
		},
		done(summary: string, changed = true) {
			const elapsed = Date.now() - started;
			if (elapsed >= 60_000 && !announced) {
				announced = true;
				logInfo(service, `${name} gestartet (${totalCount})`);
			}
			if (!changed) {
				logDebug(service, `${name}: ${summary} (${formatDuration(elapsed)})`);
				return;
			}
			logInfo(service, `${name}: ${summary} (${formatDuration(elapsed)})`);
		}
	};
}

export const slowRequestMs = 3000;

export function logSlowRequest(route: string, durationMs: number, waitedOn?: string) {
	if (durationMs < slowRequestMs) return;
	const wait = waitedOn?.trim();
	const seconds = `${(durationMs / 1000).toFixed(1)}s`;
	logInfo(
		'http',
		wait
			? `Langsame Anfrage ${route} (${seconds}, wartete auf ${wait})`
			: `Langsame Anfrage ${route} (${seconds})`
	);
}

export function formatDuration(ms: number) {
	if (ms < 1000) return `${Math.max(0, Math.round(ms))}ms`;
	return `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)}s`;
}

export function logRequestFailure(
	service: string,
	error: unknown,
	options?: { timeoutMs?: number; fallbackAction?: string }
) {
	const context = logContext();
	if (context.quietRequests) return;
	const action = context.action ?? options?.fallbackAction ?? 'Anfrage';
	const subject = formatSubject(context);
	const reason = shortRequestFailure(error, options?.timeoutMs);
	const message = subject
		? `${action} fehlgeschlagen (${subject}): ${reason}`
		: `${action} fehlgeschlagen: ${reason}`;
	if (isExpectedRequestError(error)) logError(service, message);
	else logError(service, message, error);
}

export function logFailureBatch(
	service: string,
	action: string,
	failures: string[],
	exampleLimit = 3
) {
	if (failures.length === 0) return;
	if (failures.length === 1) {
		logWarn(service, `${action}: ${failures[0]}`);
		return;
	}
	const examples = failures.slice(0, exampleLimit).join('; ');
	logWarn(service, `${action}: ${failures.length} fehlgeschlagen, z. B. ${examples}`);
}
