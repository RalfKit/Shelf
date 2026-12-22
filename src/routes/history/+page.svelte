<script lang="ts">
	import { deleteHistoryEntry } from '#lib/history.remote.js';
	import { mediaTypeFor, titleHref, tmdbImage } from '#lib/media.js';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	let removed = $state<Record<number, true>>({});
	let pending = $state<Record<number, boolean>>({});
	let deleteError = $state<string | null>(null);

	let dated = $derived(data.dated.filter((entry) => !removed[entry.id]));
	let undated = $derived(data.undated.filter((entry) => !removed[entry.id]));

	function formatWatchedAt(value: string | null) {
		if (!value) return 'Datum unbekannt';
		const date = new Date(value);
		if (Number.isNaN(date.getTime())) return 'Datum unbekannt';
		return new Intl.DateTimeFormat('de-DE', { dateStyle: 'medium', timeStyle: 'short' }).format(date);
	}

	function sourceLabel(source: string) {
		if (source === 'jellyfin') return 'Jellyfin';
		if (source === 'import') return 'Import';
		return 'Manuell';
	}

	function episodeBadge(season: number | null, episode: number | null) {
		if (season === null || episode === null) return null;
		return `S${String(season).padStart(2, '0')}E${String(episode).padStart(2, '0')}`;
	}

	async function remove(id: number) {
		if (pending[id]) return;
		pending[id] = true;
		try {
			await deleteHistoryEntry({ id });
			removed[id] = true;
			deleteError = null;
		} catch (cause) {
			deleteError =
				cause instanceof Error && cause.message
					? cause.message
					: 'Der Eintrag konnte nicht gelöscht werden.';
		} finally {
			pending[id] = false;
		}
	}
</script>

<svelte:head>
	<title>Verlauf · Shelf</title>
</svelte:head>

{#snippet historyList(entries: typeof data.dated)}
	<ul class="grid gap-2">
		{#each entries as entry (entry.id)}
			{@const mediaType = mediaTypeFor(entry.kind)}
			{@const posterUrl = tmdbImage(entry.posterPath, 'w154')}
			{@const badge = episodeBadge(entry.seasonNumber, entry.episodeNumber)}
			<li class="flex items-center gap-3 rounded-box bg-base-100 p-2 shadow-sm">
				<a class="flex min-w-0 flex-1 items-center gap-3" href={titleHref(mediaType, entry.tmdbId)}>
					<div class="aspect-2/3 w-12 shrink-0 overflow-hidden rounded-md bg-base-300">
						{#if posterUrl}
							<img class="h-full w-full object-cover" src={posterUrl} alt="" loading="lazy" />
						{/if}
					</div>
					<div class="min-w-0">
						<p class="truncate font-medium">{entry.title}</p>
						<p class="mt-1 flex flex-wrap items-center gap-1.5 text-sm opacity-70">
							{#if badge}<span class="badge badge-outline badge-sm">{badge}</span>{/if}
							<span>{formatWatchedAt(entry.watchedAt)}</span>
							<span class={entry.source === 'jellyfin' ? 'badge badge-outline badge-xs' : 'badge badge-ghost badge-sm'}>
								{sourceLabel(entry.source)}
							</span>
						</p>
					</div>
				</a>
				<button
					class="btn btn-ghost btn-sm btn-square shrink-0"
					type="button"
					aria-label={`${entry.title} aus dem Verlauf löschen`}
					disabled={pending[entry.id]}
					aria-busy={pending[entry.id] || undefined}
					onclick={() => remove(entry.id)}
				>
					{#if pending[entry.id]}
						<span class="loading loading-spinner loading-sm"></span>
					{:else}
						<svg
							xmlns="http://www.w3.org/2000/svg"
							viewBox="0 0 24 24"
							class="size-4"
							fill="none"
							stroke="currentColor"
							stroke-width="2"
							stroke-linecap="round"
							aria-hidden="true"
						>
							<path d="M6 6l12 12M18 6 6 18" />
						</svg>
					{/if}
				</button>
			</li>
		{/each}
	</ul>
{/snippet}

<main class="mx-auto grid w-full gap-6 px-4 py-4 sm:px-6 sm:py-6 lg:px-8">
	<div>
		<h1 class="text-2xl font-semibold">Verlauf</h1>
		<p class="mt-1 text-sm opacity-70">Chronologische Liste dessen, was du gesehen hast.</p>
	</div>

	{#if deleteError}
		<p class="alert alert-error" role="alert"><span>{deleteError}</span></p>
	{/if}

	{#if dated.length === 0 && undated.length === 0}
		<div class="rounded-box border border-dashed border-base-300 bg-base-100 px-6 py-16 text-center">
			<p class="text-lg font-medium">Der Verlauf ist noch leer.</p>
			<p class="mt-1 text-sm opacity-70">Gesehene Filme und Serien erscheinen hier der Reihe nach.</p>
		</div>
	{:else}
		{#if dated.length > 0}
			{@render historyList(dated)}
		{/if}
		{#if undated.length > 0}
			<section class="grid gap-3">
				<div class="divider divider-start text-lg font-semibold">
					<h2>Ohne Datum</h2>
				</div>
				{@render historyList(undated)}
			</section>
		{/if}
	{/if}
</main>
