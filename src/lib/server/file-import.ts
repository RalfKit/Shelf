import { idleFileImportProgress, type FileImportProgress } from '#lib/file-import.js';

export type { FileImportProgress };

type ImportResult = {
	ok: boolean;
	summary: string;
	error?: string;
	unmatched?: string[];
	unmatchedRows?: {
		title: string;
		date: string;
		tmdbId?: string;
		type?: string;
		season?: string;
		episode?: string;
	}[];
	errors?: string[];
};

export function stamp() {
	return new Date().toISOString();
}

export function yieldLoop() {
	return new Promise<void>((resolve) => setImmediate(resolve));
}

export async function mapPool<T>(items: T[], limit: number, worker: (item: T) => Promise<void>) {
	let index = 0;
	async function run() {
		while (index < items.length) {
			const current = items[index];
			index += 1;
			await worker(current);
		}
	}
	await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => run()));
}

export function createImportJob(key: string) {
	const globalState = globalThis as typeof globalThis & {
		shelfFileImports?: Map<string, Promise<ImportResult>>;
		shelfFileImportProgress?: Map<string, FileImportProgress>;
	};

	function progressMap() {
		globalState.shelfFileImportProgress ??= new Map();
		return globalState.shelfFileImportProgress;
	}

	function importMap() {
		globalState.shelfFileImports ??= new Map();
		return globalState.shelfFileImports;
	}

	function progress(userId: string): FileImportProgress {
		return progressMap().get(`${key}:${userId}`) ?? idleFileImportProgress;
	}

	function setProgress(userId: string, patch: Partial<FileImportProgress>) {
		progressMap().set(`${key}:${userId}`, { ...progress(userId), ...patch });
	}

	function trigger(userId: string, run: () => Promise<ImportResult>) {
		const mapKey = `${key}:${userId}`;
		if (importMap().has(mapKey)) return false;
		setProgress(userId, {
			running: true,
			phase: 'Start',
			processed: 0,
			total: 0,
			startedAt: stamp(),
			summary: null,
			error: null,
			unmatched: [],
			unmatchedRows: [],
			errors: [],
			lastImportAt: progress(userId).lastImportAt
		});
		const pending = run()
			.then((result) => {
				setProgress(userId, {
					summary: result.summary || null,
					error: result.error ?? null,
					unmatched: result.unmatched ?? [],
					unmatchedRows: result.unmatchedRows ?? [],
					errors: result.errors ?? []
				});
				return result;
			})
			.catch((cause) => {
				const message = cause instanceof Error ? cause.message : 'Der Import ist fehlgeschlagen.';
				setProgress(userId, { error: message, summary: null });
				return { ok: false, summary: '', error: message };
			})
			.finally(() => {
				importMap().delete(mapKey);
				const current = progress(userId);
				setProgress(userId, {
					...idleFileImportProgress,
					summary: current.summary,
					error: current.error,
					unmatched: current.unmatched,
					unmatchedRows: current.unmatchedRows,
					errors: current.errors,
					lastImportAt: current.lastImportAt
				});
			});
		importMap().set(mapKey, pending);
		void pending;
		return true;
	}

	return { progress, setProgress, trigger };
}
