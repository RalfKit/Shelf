<script lang="ts">
	import { getDatedHistoryAnchors } from '#lib/history.remote.js';
	import type { DateChoice, DateMode, MediaType } from '#lib/media.js';

	let {
		mediaType,
		tmdbId,
		choice = $bindable({ mode: 'now' } as DateChoice)
	}: {
		mediaType: MediaType;
		tmdbId: number;
		choice?: DateChoice;
	} = $props();

	let anchors = $state<{
		sameTitle: Anchor[];
		others: Anchor[];
	} | null>(null);
	let loading = $state(false);
	let selectedId = $state<number | null>(null);

	type Anchor = {
		id: number;
		title: string;
		seasonNumber: number | null;
		episodeNumber: number | null;
		watchedAt: string | null;
	};

	const modes: { id: DateMode; label: string }[] = [
		{ id: 'now', label: 'Jetzt' },
		{ id: 'custom', label: 'Eigenes Datum & Uhrzeit' },
		{ id: 'release', label: 'Veröffentlichungsdatum' },
		{ id: 'unknown', label: 'Unbekanntes Datum' },
		{ id: 'between', label: 'Zwischen zwei Einträgen einordnen' }
	];

	function formatWatchedAt(value: string | null) {
		if (!value) return 'Datum unbekannt';
		const date = new Date(value);
		if (Number.isNaN(date.getTime())) return 'Datum unbekannt';
		return new Intl.DateTimeFormat('de-DE', { dateStyle: 'medium', timeStyle: 'short' }).format(date);
	}

	function anchorLabel(entry: Anchor) {
		const episode =
			entry.seasonNumber !== null && entry.episodeNumber !== null
				? ` · S${String(entry.seasonNumber).padStart(2, '0')}E${String(entry.episodeNumber).padStart(2, '0')}`
				: '';
		return `${entry.title}${episode} · ${formatWatchedAt(entry.watchedAt)}`;
	}

	async function setMode(mode: DateMode) {
		choice = { ...choice, mode };
		if (mode !== 'between' || anchors || loading) return;
		loading = true;
		try {
			anchors = await getDatedHistoryAnchors({ mediaType, tmdbId });
		} finally {
			loading = false;
		}
	}

	function pickPair(beforeId?: number, afterId?: number) {
		choice = { mode: 'between', beforeId, afterId };
	}

	function neighbors(entry: Anchor, side: 'before' | 'after') {
		const all = [...(anchors?.sameTitle ?? []), ...(anchors?.others ?? [])].filter(
			(item) => item.watchedAt
		);
		const ordered = [...all].sort((a, b) => String(a.watchedAt).localeCompare(String(b.watchedAt)));
		const index = ordered.findIndex((item) => item.id === entry.id);
		if (side === 'after') {
			pickPair(entry.id, ordered[index + 1]?.id);
		} else {
			pickPair(ordered[index - 1]?.id, entry.id);
		}
		selectedId = entry.id;
	}
</script>

<div class="grid min-w-0 max-w-full gap-3 overflow-x-hidden">
	<div class="grid min-w-0 gap-1">
		{#each modes as mode (mode.id)}
			<label class="flex min-w-0 cursor-pointer items-start gap-2">
				<input
					class="radio radio-sm mt-0.5 shrink-0"
					type="radio"
					name="date-mode"
					checked={choice.mode === mode.id}
					onchange={() => setMode(mode.id)}
				/>
				<span class="min-w-0 wrap-break-word text-sm">{mode.label}</span>
			</label>
		{/each}
	</div>

	{#if choice.mode === 'custom'}
		<label class="grid min-w-0 gap-1">
			<span class="text-sm font-medium">Datum und Uhrzeit</span>
			<input
				class="input w-full max-w-full min-w-0"
				type="datetime-local"
				value={choice.customAt ?? ''}
				oninput={(event) => (choice = { mode: 'custom', customAt: event.currentTarget.value })}
			/>
		</label>
	{/if}

	{#if choice.mode === 'between'}
		{#if loading}
			<div class="grid place-items-center py-4">
				<span class="loading loading-spinner loading-sm"></span>
			</div>
		{:else}
			<p class="text-sm opacity-70 wrap-break-word">Wähle einen Eintrag und ordne davor oder danach ein.</p>
			{#if (anchors?.sameTitle.length ?? 0) > 0}
				<p class="text-xs font-medium opacity-70">Dieser Titel</p>
				<ul class="grid max-h-40 min-w-0 max-w-full gap-1 overflow-x-hidden overflow-y-auto">
					{#each anchors?.sameTitle ?? [] as entry (entry.id)}
						<li class="grid min-w-0 max-w-full gap-1 overflow-x-hidden rounded-box bg-base-200 px-2 py-2 sm:flex sm:items-center sm:justify-between sm:gap-2">
							<span class="min-w-0 max-w-full wrap-break-word text-xs sm:truncate">{anchorLabel(entry)}</span>
							<span class="flex shrink-0 gap-1">
								<button class="btn btn-ghost btn-xs" type="button" onclick={() => neighbors(entry, 'before')}>Davor</button>
								<button class="btn btn-ghost btn-xs" type="button" onclick={() => neighbors(entry, 'after')}>Danach</button>
							</span>
						</li>
					{/each}
				</ul>
			{/if}
			{#if (anchors?.others.length ?? 0) > 0}
				<p class="text-xs font-medium opacity-70">Weitere Einträge</p>
				<ul class="grid max-h-40 min-w-0 max-w-full gap-1 overflow-x-hidden overflow-y-auto">
					{#each anchors?.others ?? [] as entry (entry.id)}
						<li class="grid min-w-0 max-w-full gap-1 overflow-x-hidden rounded-box bg-base-200 px-2 py-2 sm:flex sm:items-center sm:justify-between sm:gap-2">
							<span class="min-w-0 max-w-full wrap-break-word text-xs sm:truncate">{anchorLabel(entry)}</span>
							<span class="flex shrink-0 gap-1">
								<button class="btn btn-ghost btn-xs" type="button" onclick={() => neighbors(entry, 'before')}>Davor</button>
								<button class="btn btn-ghost btn-xs" type="button" onclick={() => neighbors(entry, 'after')}>Danach</button>
							</span>
						</li>
					{/each}
				</ul>
			{/if}
			{#if selectedId}
				<p class="text-xs opacity-70">Auswahl gespeichert. Bestätige, um den Zeitpunkt zu setzen.</p>
			{/if}
			{#if anchors && anchors.sameTitle.length === 0 && anchors.others.length === 0}
				<p class="text-sm opacity-70">Noch keine datierten Verlaufseinträge.</p>
			{/if}
		{/if}
	{/if}
</div>
