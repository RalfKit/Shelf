export type FileImportProgress = {
	running: boolean;
	phase: string;
	processed: number;
	total: number;
	startedAt: string | null;
	summary: string | null;
	error: string | null;
	unmatched: string[];
	unmatchedRows: { title: string; date: string }[];
	errors: string[];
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
	errors: []
};

export const maxImportUploadBytes = 8 * 1024 * 1024;
