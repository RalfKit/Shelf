<script lang="ts">
	import { snapshot } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { SvelteURLSearchParams } from 'svelte/reactivity';
	import { deleteHistoryEntry } from '#lib/history.remote.js';
	import { lcpPosterCount } from '#lib/list-page.js';
	import {
		historySourceBadgeClass,
		historySourceLabel,
		mediaTypeFor,
		tmdbImage,
		tmdbSrcset,
		type HistorySource
	} from '#lib/media.js';
	import { untrack } from 'svelte';
	import { loadMoreHistory } from './history.remote.js';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	type HistoryEntry = (typeof data.items)[number];

	let extra = $state<HistoryEntry[]>([]);
	let extraKey = $state<string | null>(null);
	let removed = $state<Record<number, true>>({});
	let pending = $state<Record<number, boolean>>({});
	let deleteError = $state<string | null>(null);
	let loadError = $state<string | null>(null);
	let loadingMore = $state(false);
	let hasMore = $state(untrack(() => data.hasMore));
	let totalCount = $state(untrack(() => data.totalCount));

	let sentinel = $state<HTMLElement | null>(null);
	let filterKey = $derived(`${data.tab}|${data.source ?? ''}|${data.query}`);
	let loaded = $derived([...data.items, ...(extraKey === filterKey ? extra : [])]);
	let visible = $derived(loaded.filter((entry) => !removed[entry.id]));
	let shownHasMore = $derived(extraKey === filterKey ? hasMore : data.hasMore);
	let shownTotal = $derived(extraKey === filterKey ? totalCount : data.totalCount);
	let cursor = $derived.by(() => {
		const last = loaded.at(-1);
		return last
			? {
					id: last.id,
					watchedAt: last.watchedAt,
					seasonNumber: last.seasonNumber,
					episodeNumber: last.episodeNumber
				}
			: null;
	});

	const tabs = [
		{ id: 'dated', label: 'Mit Datum' },
		{ id: 'undated', label: 'Ohne Datum' }
	] as const;

	function historyHref(next: {
		tab?: 'dated' | 'undated';
		source?: HistorySource | null;
		q?: string;
	}) {
		const params = new SvelteURLSearchParams();
		const tab = next.tab ?? data.tab;
		const source = next.source === undefined ? data.source : next.source;
		const query = next.q ?? data.query;
		if (tab === 'undated') params.set('tab', 'undated');
		if (source) params.set('source', source);
		if (query) params.set('q', query);
		const search = params.toString();
		return search ? resolve(`/history?${search}`) : resolve('/history');
	}

	snapshot({
		id: 'history-page',
		capture: () => ({
			filterKey,
			extra,
			removed,
			hasMore,
			totalCount,
			scrollY: window.scrollY
		}),
		restore: (value) => {
			if (value.filterKey !== filterKey) return;
			extra = value.extra;
			extraKey = value.filterKey;
			removed = value.removed;
			hasMore = value.hasMore;
			totalCount = value.totalCount;
			queueMicrotask(() => window.scrollTo(0, value.scrollY));
		},
		reset: () => {
			extra = [];
			extraKey = null;
			removed = {};
			hasMore = data.hasMore;
			totalCount = data.totalCount;
			loadError = null;
			deleteError = null;
		}
	});

	function formatWatchedAt(value: string | null) {
		if (!value) return 'Datum unbekannt';
		const date = new Date(value);
		if (Number.isNaN(date.getTime())) return 'Datum unbekannt';
		return new Intl.DateTimeFormat('de-DE', { dateStyle: 'medium', timeStyle: 'short' }).format(
			date
		);
	}

	function formatCount(value: number) {
		return new Intl.NumberFormat('de-DE').format(value);
	}

	function episodeBadge(season: number | null, episode: number | null) {
		if (season === null || episode === null) return null;
		return `S${String(season).padStart(2, '0')}E${String(episode).padStart(2, '0')}`;
	}

	async function loadMore() {
		if (!shownHasMore || loadingMore || !cursor) return;
		if (extraKey !== filterKey) {
			extra = [];
			extraKey = filterKey;
			hasMore = data.hasMore;
			totalCount = data.totalCount;
		}
		loadingMore = true;
		try {
			const page = await loadMoreHistory({
				cursor,
				query: data.query,
				tab: data.tab,
				source: data.source
			});
			const seen = new Set(loaded.map((entry) => entry.id));
			extra = [...extra, ...page.items.filter((entry) => !seen.has(entry.id))];
			hasMore = page.hasMore;
			totalCount = page.totalCount;
			loadError = null;
			if (page.hasMore && sentinel) {
				const rect = sentinel.getBoundingClientRect();
				if (rect.top < window.innerHeight + 80) queueMicrotask(() => void loadMore());
			}
		} catch (cause) {
			loadError =
				cause instanceof Error && cause.message
					? cause.message
					: 'Weitere Einträge konnten nicht geladen werden.';
		} finally {
			loadingMore = false;
		}
	}

	function observeMore(node: HTMLElement) {
		sentinel = node;
		const observer = new IntersectionObserver(
			(entries) => {
				if (entries.some((entry) => entry.isIntersecting)) void loadMore();
			},
			{ rootMargin: '120px' }
		);
		observer.observe(node);
		return () => {
			observer.disconnect();
			if (sentinel === node) sentinel = null;
		};
	}

	async function remove(id: number) {
		if (pending[id]) return;
		pending[id] = true;
		try {
			await deleteHistoryEntry({ id });
			removed[id] = true;
			if (extraKey !== filterKey) {
				totalCount = data.totalCount;
				extraKey = filterKey;
			}
			totalCount = Math.max(0, totalCount - 1);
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

<main
	class="mx-auto grid w-full max-w-full min-w-0 gap-6 overflow-x-clip px-4 py-4 sm:px-6 sm:py-6 lg:px-8"
>
	<div>
		<h1 class="text-2xl font-semibold">Verlauf</h1>
		<p class="mt-1 text-sm opacity-70">
			Chronologische Liste dessen, was du gesehen hast.
			{#if shownTotal > 0}
				· {formatCount(shownTotal)} {shownTotal === 1 ? 'Eintrag' : 'Einträge'}
			{/if}
		</p>
	</div>

	<div role="tablist" class="tabs-border tabs" aria-label="Verlauf nach Datum">
		{#each tabs as tab (tab.id)}
			<a
				class={['tab', data.tab === tab.id && 'tab-active']}
				href={historyHref({ tab: tab.id })}
				role="tab"
				aria-selected={data.tab === tab.id}
			>
				{tab.label}
				<span class="badge badge-sm">
					{formatCount(tab.id === 'dated' ? data.datedCount : data.undatedCount)}
				</span>
			</a>
		{/each}
	</div>

	{#if data.sources.length > 0}
		<nav class="flex gap-1 overflow-x-auto overflow-y-hidden py-1.5" aria-label="Quelle">
			<a
				class={['btn shrink-0 btn-sm', data.source === null ? 'btn-active' : 'btn-ghost']}
				href={historyHref({ source: null })}
				aria-current={data.source === null ? 'page' : undefined}
			>
				Alle
			</a>
			{#each data.sources as source (source)}
				<a
					class={['btn shrink-0 btn-sm', data.source === source ? 'btn-active' : 'btn-ghost']}
					href={historyHref({ source })}
					aria-current={data.source === source ? 'page' : undefined}
				>
					{historySourceLabel(source)}
				</a>
			{/each}
		</nav>
	{/if}

	<form class="max-w-md" method="GET" action="/history" role="search">
		{#if data.tab === 'undated'}
			<input type="hidden" name="tab" value="undated" />
		{/if}
		{#if data.source}
			<input type="hidden" name="source" value={data.source} />
		{/if}
		<label class="block">
			<span class="sr-only">Verlauf durchsuchen</span>
			<input
				class="input w-full input-sm"
				type="search"
				name="q"
				placeholder="Titel im Verlauf suchen"
				value={data.query}
			/>
		</label>
	</form>

	{#if deleteError}
		<p class="alert alert-error" role="alert"><span>{deleteError}</span></p>
	{/if}
	{#if loadError}
		<p class="alert alert-error" role="alert"><span>{loadError}</span></p>
	{/if}

	{#if visible.length === 0 && !shownHasMore}
		<div
			class="rounded-box border border-dashed border-base-300 bg-base-100 px-6 py-16 text-center"
		>
			<p class="text-lg font-medium">
				{data.query || data.source
					? 'Keine Einträge für diese Auswahl.'
					: data.tab === 'undated'
						? 'Keine Einträge ohne Datum.'
						: 'Der Verlauf ist noch leer.'}
			</p>
			<p class="mt-1 text-sm opacity-70">
				Gesehene Filme und Serien erscheinen hier der Reihe nach.
			</p>
		</div>
	{:else}
		<ul class="grid min-w-0 gap-2">
			{#each visible as entry, index (entry.id)}
				{const mediaType = $derived(mediaTypeFor(entry.kind))}
				{const posterUrl = $derived(tmdbImage(entry.posterPath, 'w154'))}
				{const posterSrcset = $derived(tmdbSrcset(entry.posterPath, ['w92', 'w154']))}
				{const badge = $derived(episodeBadge(entry.seasonNumber, entry.episodeNumber))}
				{const priority = $derived(index < lcpPosterCount)}
				<li
					class="flex max-w-full min-w-0 items-center gap-3 rounded-box bg-base-100 p-2 shadow-sm"
				>
					<a
						class="flex min-w-0 flex-1 items-center gap-3 overflow-hidden"
						draggable="false"
						href={mediaType === 'tv'
							? resolve('/tv/[id]', { id: String(entry.tmdbId) })
							: resolve('/movie/[id]', { id: String(entry.tmdbId) })}
					>
						<div class="aspect-2/3 w-12 shrink-0 overflow-hidden rounded-md bg-base-300">
							{#if posterUrl}
								<img
									class="h-full w-full object-cover"
									src={posterUrl}
									srcset={posterSrcset}
									sizes="48px"
									alt=""
									width="92"
									height="138"
									loading={priority ? 'eager' : 'lazy'}
									fetchpriority={priority ? 'high' : undefined}
									decoding={priority ? 'sync' : 'async'}
									draggable="false"
								/>
							{/if}
						</div>
						<div class="min-w-0 flex-1 overflow-hidden">
							<p class="truncate font-medium" title={entry.title}>{entry.title}</p>
							<p class="mt-1 flex min-w-0 flex-wrap items-center gap-1.5 text-sm opacity-70">
								{#if badge}<span class="badge badge-outline badge-sm">{badge}</span>{/if}
								<span class="min-w-0 wrap-break-word">{formatWatchedAt(entry.watchedAt)}</span>
								<span class={historySourceBadgeClass(entry.source)}>
									{historySourceLabel(entry.source)}
								</span>
							</p>
						</div>
					</a>
					<button
						class="btn btn-square shrink-0 btn-ghost btn-sm"
						type="button"
						aria-label={`${entry.title} aus dem Verlauf löschen`}
						disabled={pending[entry.id]}
						aria-busy={pending[entry.id] || undefined}
						onclick={() => remove(entry.id)}
					>
						{#if pending[entry.id]}
							<span class="loading loading-sm loading-spinner"></span>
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
		{#if shownHasMore}
			<div class="grid justify-items-center gap-3 py-2" {@attach observeMore}>
				{#if loadingMore}
					<span
						class="loading loading-md loading-spinner"
						aria-label="Weitere Einträge werden geladen"
					></span>
				{/if}
				<button
					class="btn btn-outline btn-sm"
					type="button"
					disabled={loadingMore}
					onclick={() => loadMore()}
				>
					Mehr laden
				</button>
			</div>
		{/if}
	{/if}
</main>
