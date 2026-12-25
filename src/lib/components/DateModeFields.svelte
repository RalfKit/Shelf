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
	let selectedSlot = $state<string | null>(null);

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
		return new Intl.DateTimeFormat('de-DE', { dateStyle: 'medium', timeStyle: 'short' }).format(
			date
		);
	}

	function anchorLabel(entry: Anchor) {
		const episode =
			entry.seasonNumber !== null && entry.episodeNumber !== null
				? ` · S${String(entry.seasonNumber).padStart(2, '0')}E${String(entry.episodeNumber).padStart(2, '0')}`
				: '';
		return `${entry.title}${episode} · ${formatWatchedAt(entry.watchedAt)}`;
	}

	function newestFirst(entries: Anchor[]) {
		return [...entries]
			.filter((entry) => entry.watchedAt)
			.sort((a, b) => String(b.watchedAt).localeCompare(String(a.watchedAt)));
	}

	async function setMode(mode: DateMode) {
		choice = { ...choice, mode };
		selectedSlot = null;
		if (mode !== 'between' || anchors || loading) return;
		loading = true;
		try {
			anchors = await getDatedHistoryAnchors({ mediaType, tmdbId });
		} finally {
			loading = false;
		}
	}

	function selectSlot(slot: string, beforeId?: number, afterId?: number) {
		selectedSlot = slot;
		choice = { mode: 'between', beforeId, afterId };
	}
</script>

{#snippet insertSlot(slot: string, label: string, beforeId?: number, afterId?: number)}
	<button
		class={[
			'btn h-auto min-h-8 w-full btn-ghost py-1 whitespace-normal btn-xs',
			selectedSlot === slot && 'btn-active'
		]}
		type="button"
		aria-pressed={selectedSlot === slot}
		onclick={() => selectSlot(slot, beforeId, afterId)}
	>
		{label}
	</button>
{/snippet}

{#snippet historyList(entries: Anchor[], prefix: string)}
	{const ordered = $derived(newestFirst(entries))}
	{#if ordered.length > 0}
		<div class="grid max-h-56 max-w-full min-w-0 gap-1 overflow-x-hidden overflow-y-auto">
			{@render insertSlot(
				`${prefix}-after-newest`,
				'Hier einfügen (nach neuestem Eintrag)',
				ordered[0].id
			)}
			{#each ordered as entry, index (entry.id)}
				<div class="max-w-full min-w-0 rounded-box bg-base-200 px-2 py-2">
					<p class="min-w-0 text-xs wrap-break-word">{anchorLabel(entry)}</p>
				</div>
				{#if index < ordered.length - 1}
					{@render insertSlot(
						`${prefix}-between-${entry.id}-${ordered[index + 1].id}`,
						'+ Hier einfügen',
						ordered[index + 1].id,
						entry.id
					)}
				{/if}
			{/each}
			{@render insertSlot(
				`${prefix}-before-oldest`,
				'Hier einfügen (vor ältestem Eintrag)',
				undefined,
				ordered[ordered.length - 1].id
			)}
		</div>
	{/if}
{/snippet}

<div class="grid max-w-full min-w-0 gap-3 overflow-x-hidden">
	<div class="grid min-w-0 gap-1">
		{#each modes as mode (mode.id)}
			<label class="flex min-w-0 cursor-pointer items-start gap-2">
				<input
					class="radio mt-0.5 shrink-0 radio-sm"
					type="radio"
					name="date-mode"
					checked={choice.mode === mode.id}
					onchange={() => setMode(mode.id)}
				/>
				<span class="min-w-0 text-sm wrap-break-word">{mode.label}</span>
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
				<span class="loading loading-sm loading-spinner"></span>
			</div>
		{:else}
			<p class="text-sm wrap-break-word opacity-70">Wähle eine Stelle im Verlauf.</p>
			{#if (anchors?.sameTitle.length ?? 0) > 0}
				<p class="text-xs font-medium opacity-70">Dieser Titel</p>
				{@render historyList(anchors?.sameTitle ?? [], 'same')}
			{/if}
			{#if (anchors?.others.length ?? 0) > 0}
				<p class="text-xs font-medium opacity-70">Weitere Einträge</p>
				{@render historyList(anchors?.others ?? [], 'other')}
			{/if}
			{#if selectedSlot}
				<p class="text-xs opacity-70">Stelle ausgewählt. Speichern setzt den Zeitpunkt.</p>
			{/if}
			{#if anchors && anchors.sameTitle.length === 0 && anchors.others.length === 0}
				<p class="text-sm opacity-70">Noch keine datierten Verlaufseinträge.</p>
			{/if}
		{/if}
	{/if}
</div>
