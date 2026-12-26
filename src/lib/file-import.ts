export type FileImportProgress = {
	running: boolean;
	phase: string;
	processed: number;
	total: number;
	startedAt: string | null;
	summary: string | null;
	error: string | null;
	unmatched: string[];
	unmatchedRows: {
		title: string;
		date: string;
		tmdbId?: string;
		type?: string;
		season?: string;
		episode?: string;
	}[];
	errors: string[];
	lastImportAt: string | null;
};

export const idleFileImportProgress: FileImportProgress = {
	running: false,
	phase: '',
	processed: 0,
	total: 0,
	startedAt: null,
	summary: null,
	error: null,
	unmatched: [],
	unmatchedRows: [],
	errors: [],
	lastImportAt: null
};

export function formatImportTimestamp(value: string | null) {
	if (!value) return null;
	const date = new Date(value);
	if (Number.isNaN(date.getTime())) return null;
	return new Intl.DateTimeFormat('de-DE', { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

export const maxImportUploadBytes = 8 * 1024 * 1024;
