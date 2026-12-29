<script lang="ts">
	import { beforeNavigate, snapshot } from '$app/navigation';
	import { resolve } from '$app/paths';
	import PosterCard from '#lib/components/PosterCard.svelte';
	import WatchlistToggle from '#lib/components/WatchlistToggle.svelte';
	import { lcpPosterCount } from '#lib/list-page.js';
	import { isWatchStatus, tmdbImage, type WatchStatus } from '#lib/media.js';
	import { untrack } from 'svelte';
	import { loadMoreWatchlist } from './watchlist.remote.js';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	let listedOverride = $state<Record<string, boolean>>({});
	let toggleError = $state<string | null>(null);
	let toggleNotice = $state<string | null>(null);
	let toggleNoticeOk = $state(true);

	beforeNavigate(() => {
		toggleError = null;
		toggleNotice = null;
		toggleNoticeOk = true;
	});

	type WatchlistItem = (typeof data.items)[number];

	let extra = $state<WatchlistItem[]>([]);
	let extraStatus = $state<WatchStatus | 'all' | null>(null);
	let loadError = $state<string | null>(null);
	let loadingMore = $state(false);
	let hasMore = $state(untrack(() => data.hasMore));
	let sentinel = $state<HTMLElement | null>(null);

	function itemId(item: { mediaType: string; tmdbId: number }) {
		return `${item.mediaType}-${item.tmdbId}`;
	}

	const tabs = [
		{ status: 'all', label: 'Alle' },
		{ status: 'planned', label: 'Möchte ich sehen' },
		{ status: 'watching', label: 'Schaue ich' },
		{ status: 'watched', label: 'Gesehen' },
		{ status: 'paused', label: 'Pausiert' },
		{ status: 'dropped', label: 'Abgebrochen' }
	] as const;

	let activeLabel = $derived(tabs.find((tab) => tab.status === data.status)?.label ?? 'Alle');
	let activeStatus = $derived<WatchStatus | 'all'>(
		data.status === 'all' || isWatchStatus(data.status) ? data.status : 'all'
	);
	let loaded = $derived([...data.items, ...(extraStatus === activeStatus ? extra : [])]);
	let shownHasMore = $derived(extraStatus === activeStatus ? hasMore : data.hasMore);

	snapshot({
		id: 'watchlist-page',
		capture: () => ({
			status: activeStatus,
			extra,
			hasMore,
			scrollY: window.scrollY
		}),
		restore: (value) => {
			if (value.status !== activeStatus) return;
			extra = value.extra;
			extraStatus = value.status;
			hasMore = value.hasMore;
			queueMicrotask(() => window.scrollTo(0, value.scrollY));
		},
		reset: () => {
			extra = [];
			extraStatus = null;
			hasMore = data.hasMore;
			loadError = null;
		}
	});

	async function loadMore() {
		if (!shownHasMore || loadingMore) return;
		if (extraStatus !== activeStatus) {
			extra = [];
			extraStatus = activeStatus;
			hasMore = data.hasMore;
		}
		loadingMore = true;
		try {
			const page = await loadMoreWatchlist({ status: activeStatus, offset: loaded.length });
			const seen = new Set(loaded.map((item) => item.titleId));
			extra = [...extra, ...page.items.filter((item) => !seen.has(item.titleId))];
			hasMore = page.hasMore;
			loadError = null;
			if (page.hasMore && sentinel) {
				const rect = sentinel.getBoundingClientRect();
				if (rect.top < window.innerHeight + 80) queueMicrotask(() => void loadMore());
			}
		} catch (cause) {
			loadError =
				cause instanceof Error && cause.message
					? cause.message
					: 'Weitere Titel konnten nicht geladen werden.';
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
</script>

<svelte:head>
	<title>Watchlist · Shelf</title>
</svelte:head>

<main class="mx-auto grid w-full gap-6 px-4 py-4 sm:px-6 sm:py-6 lg:px-8">
	<div>
		<h1 class="text-2xl font-semibold">Watchlist</h1>
		<p class="mt-1 text-sm opacity-70">Titel, die du sehen möchtest oder gerade schaust.</p>
	</div>

	<nav class="flex gap-1 overflow-x-auto overflow-y-hidden py-1.5" aria-label="Status">
		{#each tabs as tab (tab.status)}
			<a
				class={['btn shrink-0 btn-sm', data.status === tab.status ? 'btn-active' : 'btn-ghost']}
				href={resolve(tab.status === 'all' ? '/watchlist' : `/watchlist?status=${tab.status}`)}
				aria-current={data.status === tab.status ? 'page' : undefined}
			>
				{tab.label}
				<span class="badge badge-sm">{data.counts[tab.status]}</span>
			</a>
		{/each}
	</nav>

	{#if toggleError}
		<p class="alert alert-error" role="alert"><span>{toggleError}</span></p>
	{:else if toggleNotice}
		<p class={['alert', toggleNoticeOk ? 'alert-success' : 'alert-warning']} role="status">
			<span>{toggleNotice}</span>
		</p>
	{:else if form?.message}
		<p
			class={[
				'alert',
				form.ok !== true
					? 'alert-error'
					: form.noticeOk === false
						? 'alert-warning'
						: 'alert-success'
			]}
			role={form.ok === true && form.noticeOk !== false ? 'status' : 'alert'}
		>
			<span>{form.message}</span>
		</p>
	{/if}

	{#if loadError}
		<p class="alert alert-error" role="alert"><span>{loadError}</span></p>
	{/if}

	{#if loaded.length === 0}
		<div
			class="rounded-box border border-dashed border-base-300 bg-base-100 px-6 py-16 text-center"
		>
			<p class="text-lg font-medium">
				{data.status === 'all'
					? 'Deine Watchlist ist noch leer.'
					: `Keine Titel unter „${activeLabel}“.`}
			</p>
			<p class="mt-1 text-sm opacity-70">Gefundene Filme und Serien kannst du hier sammeln.</p>
		</div>
	{:else}
		<ul
			class="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 2xl:grid-cols-8"
		>
			{#each loaded as item, index (item.titleId)}
				<PosterCard
					tmdbId={item.tmdbId}
					title={item.title}
					year={item.year}
					mediaType={item.mediaType}
					posterUrl={tmdbImage(item.posterPath, 'w342')}
					priority={index < lcpPosterCount}
				>
					{#snippet action()}
						<WatchlistToggle
							mediaType={item.mediaType}
							tmdbId={item.tmdbId}
							title={item.title}
							listed={listedOverride[itemId(item)] ?? true}
							watchStatus={item.status}
							fallbackAction="?/status"
							onToggled={(listed, notice, noticeOk) => {
								listedOverride[itemId(item)] = listed;
								toggleError = null;
								toggleNotice = notice ?? null;
								toggleNoticeOk = noticeOk ?? true;
							}}
							onError={(message) => (toggleError = message)}
						/>
					{/snippet}
				</PosterCard>
			{/each}
		</ul>
		{#if shownHasMore}
			<div class="grid justify-items-center gap-3 py-2" {@attach observeMore}>
				{#if loadingMore}
					<span class="loading loading-md loading-spinner" aria-label="Weitere Titel werden geladen"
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
