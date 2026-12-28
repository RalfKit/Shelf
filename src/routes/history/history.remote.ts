import { query, getRequestEvent } from '$app/server';
import { isHistorySource, positiveId, type HistorySource } from '#lib/media.js';
import { listWatchHistoryPage, type HistoryCursor } from '#lib/server/catalog.js';
import { parseHistoryTab, type HistoryTab } from '#lib/server/history-page.js';
import { redirect } from '@sveltejs/kit';

type HistoryPageInput = {
	cursor?: HistoryCursor | null;
	query?: string;
	tab?: HistoryTab;
	source?: HistorySource | null;
};

function optionalHistoryNumber(value: unknown) {
	if (value == null) return null;
	if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) return undefined;
	return value;
}

const historyPageInput = {
	'~standard': {
		version: 1 as const,
		vendor: 'shelf',
		types: undefined as unknown as { input: HistoryPageInput; output: HistoryPageInput },
		validate(
			value: unknown
		): { value: HistoryPageInput; issues?: undefined } | { issues: { message: string }[] } {
			if (value == null) return { value: {} };
			if (typeof value !== 'object') return { issues: [{ message: 'Der Verlauf ist ungültig.' }] };
			const queryText =
				'query' in value && typeof value.query === 'string' ? value.query : undefined;
			const tab = parseHistoryTab(
				'tab' in value && typeof value.tab === 'string' ? value.tab : null
			);
			const sourceRaw = 'source' in value && typeof value.source === 'string' ? value.source : null;
			const source = sourceRaw && isHistorySource(sourceRaw) ? sourceRaw : null;
			if (!('cursor' in value) || value.cursor == null)
				return { value: { query: queryText, tab, source } };
			if (typeof value.cursor !== 'object')
				return { issues: [{ message: 'Der Verlauf ist ungültig.' }] };
			const id = positiveId('id' in value.cursor ? value.cursor.id : null);
			const watchedAt =
				'watchedAt' in value.cursor &&
				(typeof value.cursor.watchedAt === 'string' || value.cursor.watchedAt === null)
					? value.cursor.watchedAt
					: undefined;
			const seasonNumber = optionalHistoryNumber(
				'seasonNumber' in value.cursor ? value.cursor.seasonNumber : null
			);
			const episodeNumber = optionalHistoryNumber(
				'episodeNumber' in value.cursor ? value.cursor.episodeNumber : null
			);
			if (
				!id ||
				watchedAt === undefined ||
				seasonNumber === undefined ||
				episodeNumber === undefined
			)
				return { issues: [{ message: 'Der Verlauf ist ungültig.' }] };
			return {
				value: {
					cursor: { id, watchedAt, seasonNumber, episodeNumber },
					query: queryText,
					tab,
					source
				}
			};
		}
	}
};

export const loadMoreHistory = query(
	historyPageInput,
	async ({ cursor, query: search, tab, source }) => {
		const { locals } = getRequestEvent();
		if (!locals.user) redirect(303, '/login');
		return listWatchHistoryPage(locals.user.id, {
			cursor: cursor ?? null,
			query: search,
			tab,
			source
		});
	}
);
