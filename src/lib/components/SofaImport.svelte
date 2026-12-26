<script lang="ts">
	import {
		formatImportTimestamp,
		idleFileImportProgress,
		type FileImportProgress
	} from '#lib/file-import.js';
	import { untrack } from 'svelte';

	let { initial }: { initial: FileImportProgress } = $props();

	let file = $state<File | null>(null);
	let replaceUndated = $state(false);
	let importState = $state(untrack(() => ({ ...idleFileImportProgress, ...initial })));
	let lastImportLabel = $derived(formatImportTimestamp(importState.lastImportAt));

	async function refreshImportStatus() {
		const response = await fetch('/api/sofa/import-status');
		if (!response.ok) return;
		importState = { ...idleFileImportProgress, ...(await response.json()) };
	}

	function pollImportStatus() {
		void refreshImportStatus();
		const timer = setInterval(() => {
			void refreshImportStatus();
		}, 2000);
		return () => clearInterval(timer);
	}

	async function startImport() {
		if (!file) {
			importState = { ...importState, error: 'Bitte eine Sofa-JSON-Datei auswählen.' };
			return;
		}
		const body = new FormData();
		body.set('file', file);
		body.set('replaceUndated', replaceUndated ? 'true' : 'false');
		const response = await fetch('/api/sofa/import', { method: 'POST', body });
		const payload = await response.json().catch(() => ({}));
		if (!response.ok) {
			importState = {
				...idleFileImportProgress,
				lastImportAt: importState.lastImportAt,
				summary: importState.summary,
				error: payload.message ?? 'Der Sofa-Import konnte nicht gestartet werden.'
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
</script>

<section class="card bg-base-100 shadow-md">
	<div class="card-body gap-4">
		<div>
			<h2 class="text-xl font-semibold">Sofa</h2>
			<p class="mt-1 text-sm opacity-70">
				JSON-Export aus Sofa importieren. Unterstützt wird nur Export-Version 1.
			</p>
		</div>
		<label class="grid gap-1">
			<span class="text-sm font-medium">Sofa-Export</span>
			<input
				class="file-input w-full"
				type="file"
				accept="application/json,.json"
				onchange={(event) => {
					file = event.currentTarget.files?.[0] ?? null;
				}}
			/>
		</label>
		<label class="flex cursor-pointer items-center gap-2">
			<input class="checkbox checkbox-sm" type="checkbox" bind:checked={replaceUndated} />
			<span class="text-sm">Einträge ohne Datum mit Import-Datum aktualisieren</span>
		</label>
		<p class="text-sm opacity-70">
			Watchlist, Filme, Folgen und Bewertungen werden übernommen. Vorhandene bessere Status und
			Bewertungen bleiben erhalten. Zeitnahe Dubletten folgen dem Admin-Fenster.
		</p>
		<button
			class="btn w-fit btn-primary btn-sm"
			type="button"
			disabled={importState.running}
			onclick={() => startImport()}
		>
			Sofa importieren
		</button>
		{#if importState.running}
			<div class="grid gap-2" role="status" {@attach pollImportStatus}>
				<p class="flex items-center gap-2 text-sm">
					<span class="loading loading-sm loading-spinner"></span>
					Sofa wird im Hintergrund importiert…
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
		{#if importState.errors.length > 0}
			<ul class="list-disc pl-5 text-sm opacity-80">
				{#each importState.errors as message, index (`${message}-${index}`)}
					<li>{message}</li>
				{/each}
			</ul>
		{/if}
	</div>
</section>
