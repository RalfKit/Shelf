<script lang="ts">
	import {
		formatImportTimestamp,
		idleFileImportProgress,
		type FileImportProgress
	} from '#lib/file-import.js';
	import { formatNetflixCsv } from '#lib/netflix-activity.js';
	import { startSequentialPoll } from '#lib/poll-status.js';
	import { untrack } from 'svelte';

	let { initial }: { initial: FileImportProgress } = $props();

	let file = $state<File | null>(null);
	let dateOrder = $state<'auto' | 'dmy' | 'mdy'>('auto');
	let replaceUndated = $state(false);
	let fromDate = $state('');
	let importState = $state(untrack(() => ({ ...idleFileImportProgress, ...initial })));
	let lastImportLabel = $derived(formatImportTimestamp(importState.lastImportAt));
	let lastImportDay = $derived(isoDayFromTimestamp(importState.lastImportAt));

	function isoDayFromTimestamp(value: string | null) {
		if (!value) return '';
		const date = new Date(value);
		if (Number.isNaN(date.getTime()))
			return /^\d{4}-\d{2}-\d{2}/.test(value) ? value.slice(0, 10) : '';
		const year = date.getFullYear();
		const month = String(date.getMonth() + 1).padStart(2, '0');
		const day = String(date.getDate()).padStart(2, '0');
		return `${year}-${month}-${day}`;
	}

	async function refreshImportStatus() {
		const response = await fetch('/api/netflix/import-status');
		if (!response.ok) return;
		importState = { ...idleFileImportProgress, ...(await response.json()) };
	}

	function pollImportStatus() {
		return startSequentialPoll(refreshImportStatus);
	}

	async function startImport() {
		if (!file) {
			importState = { ...importState, error: 'Bitte eine Netflix-CSV-Datei auswählen.' };
			return;
		}
		const body = new FormData();
		body.set('file', file);
		body.set('dateOrder', dateOrder);
		body.set('replaceUndated', replaceUndated ? 'true' : 'false');
		if (fromDate) body.set('fromDate', fromDate);
		const response = await fetch('/api/netflix/import', { method: 'POST', body });
		const payload = await response.json().catch(() => ({}));
		if (!response.ok) {
			importState = {
				...idleFileImportProgress,
				lastImportAt: importState.lastImportAt,
				summary: importState.summary,
				error: payload.message ?? 'Der Netflix-Import konnte nicht gestartet werden.'
			};
			return;
		}
		importState = {
			...idleFileImportProgress,
			running: true,
			lastImportAt: importState.lastImportAt,
			summary: importState.summary
		};
		void refreshImportStatus();
	}

	function downloadUnmatched() {
		const blob = new Blob([formatNetflixCsv(importState.unmatchedRows)], {
			type: 'text/csv;charset=utf-8'
		});
		const url = URL.createObjectURL(blob);
		const link = document.createElement('a');
		link.href = url;
		link.download = 'netflix-nicht-zugeordnet.csv';
		link.click();
		URL.revokeObjectURL(url);
	}
</script>

<section class="card bg-base-100 shadow-md">
	<div class="card-body gap-4">
		<div>
			<h2 class="text-xl font-semibold">Netflix</h2>
			<p class="mt-1 text-sm opacity-70">
				Viewing Activity als CSV importieren. Netflix liefert nur den Kalendertag.
			</p>
		</div>
		<label class="grid gap-1">
			<span class="text-sm font-medium">Netflix-CSV</span>
			<input
				class="file-input w-full"
				type="file"
				accept=".csv,text/csv"
				onchange={(event) => {
					file = event.currentTarget.files?.[0] ?? null;
				}}
			/>
		</label>
		<label class="grid gap-1">
			<span class="text-sm font-medium">Datumsformat</span>
			<select class="select w-full" bind:value={dateOrder}>
				<option value="auto">Automatisch erkennen</option>
				<option value="dmy">Tag/Monat/Jahr</option>
				<option value="mdy">Monat/Tag/Jahr</option>
			</select>
		</label>
		<label class="flex cursor-pointer items-center gap-2">
			<input class="checkbox checkbox-sm" type="checkbox" bind:checked={replaceUndated} />
			<span class="text-sm">Einträge ohne Datum mit Import-Datum aktualisieren</span>
		</label>
		<label class="grid gap-1">
			<span class="text-sm font-medium">Nur Einträge ab Datum (optional)</span>
			<div class="flex flex-wrap items-center gap-2">
				<input class="input w-40" type="date" bind:value={fromDate} />
				{#if lastImportDay}
					<button
						class="btn btn-outline btn-sm"
						type="button"
						onclick={() => {
							fromDate = lastImportDay;
						}}
					>
						Letzten Import übernehmen
					</button>
				{/if}
			</div>
		</label>
		<p class="text-sm opacity-70">
			Titel werden über TMDB zugeordnet. Derselbe Film oder dieselbe Folge am selben Tag wird
			übersprungen, ebenso zeitnahe Dubletten aus dem Admin-Fenster.
		</p>
		<p class="text-sm opacity-70">
			In der CSV für nicht zugeordnete Einträge kannst du optional TMDB_ID (oder eine TMDB-URL),
			Type, Season und Episode ergänzen und die Datei danach direkt wieder importieren. Episode kann
			auch kombinierte Folgen wie 1+2 enthalten.
		</p>
		<button
			class="btn w-fit btn-primary btn-sm"
			type="button"
			disabled={importState.running}
			onclick={() => startImport()}
		>
			Netflix importieren
		</button>
		{#if importState.running}
			<div class="grid gap-2" role="status" {@attach pollImportStatus}>
				<p class="flex items-center gap-2 text-sm">
					<span class="loading loading-sm loading-spinner"></span>
					Netflix wird im Hintergrund importiert…
					{#if importState.total > 0}
						({importState.processed} / {importState.total})
					{:else if importState.phase}
						({importState.phase})
					{/if}
				</p>
				{#if importState.total > 0}
					<progress
						class="progress w-full progress-primary"
						value={importState.processed}
						max={importState.total}
					></progress>
				{:else}
					<progress class="progress w-full progress-primary"></progress>
				{/if}
			</div>
		{:else}
			{#if importState.error}
				<p class="alert alert-error" role="alert">{importState.error}</p>
			{/if}
			{#if lastImportLabel || importState.summary}
				<p class="text-sm opacity-70">
					Letzter Import:
					{#if lastImportLabel}
						{lastImportLabel}
					{/if}
					{#if importState.summary}
						{#if lastImportLabel}
							·
						{/if}
						{importState.summary}
					{/if}
				</p>
			{/if}
		{/if}
		{#if importState.unmatched.length > 0}
			<div class="grid gap-1">
				<p class="text-sm font-medium">Nicht zugeordnet</p>
				<ul class="max-h-48 list-disc overflow-auto pl-5 text-sm opacity-80">
					{#each importState.unmatched as title, index (`${title}-${index}`)}
						<li>{title}</li>
					{/each}
				</ul>
				{#if !importState.running && importState.unmatchedRows.length > 0}
					<button
						class="btn w-fit btn-outline btn-sm"
						type="button"
						onclick={() => downloadUnmatched()}
					>
						Nicht zugeordnete als CSV herunterladen
					</button>
					<p class="text-sm opacity-70">
						Die Datei enthält die Spalten TMDB_ID, Type, Season und Episode. Trag dort die TMDB-ID
						oder TMDB-URL ein, bei Bedarf Type sowie Staffel und Folge, und importiere die CSV
						erneut. Für zusammengelegte Folgen kannst du in Episode z. B. 1+2 eintragen.
					</p>
				{/if}
			</div>
		{/if}
		{#if importState.errors.length > 0}
			<ul class="list-disc pl-5 text-sm opacity-80">
				{#each importState.errors as message, index (`${message}-${index}`)}
					<li>{message}</li>
				{/each}
			</ul>
		{/if}
	</div>
</section>
