<script lang="ts">
	import { resolve } from '$app/paths';
	import PosterCard from '#lib/components/PosterCard.svelte';
	import WatchlistToggle from '#lib/components/WatchlistToggle.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	let listedOverride = $state<Record<string, boolean>>({});
	let toggleError = $state<string | null>(null);
	let toggleNotice = $state<string | null>(null);
	let toggleNoticeOk = $state(true);
	let recommendationFilter = $state<'all' | 'movie' | 'tv'>('all');
	let filteredRecommendations = $derived(
		recommendationFilter === 'all'
			? data.recommendations
			: data.recommendations.filter((card) => card.mediaType === recommendationFilter)
	);

	function cardId(card: { mediaType: string; tmdbId: number }) {
		return `${card.mediaType}-${card.tmdbId}`;
	}

	function isListed(card: { mediaType: string; tmdbId: number; watchStatus: string | null }) {
		return listedOverride[cardId(card)] ?? Boolean(card.watchStatus);
	}
</script>

<svelte:head>
	<title>Shelf</title>
</svelte:head>

{#snippet posterGrid(cards: typeof data.watchlist, withToggle = true)}
	<ul
		class="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 2xl:grid-cols-8"
	>
		{#each cards as card (cardId(card))}
			{#if withToggle}
				<PosterCard
					tmdbId={card.tmdbId}
					title={card.title}
					year={card.year}
					mediaType={card.mediaType}
					posterUrl={card.posterUrl}
				>
					{#snippet action()}
						<WatchlistToggle
							mediaType={card.mediaType}
							tmdbId={card.tmdbId}
							title={card.title}
							listed={isListed(card)}
							fallbackAction={isListed(card) ? '?/remove' : '?/add'}
							onToggled={(listed, notice, noticeOk) => {
								listedOverride[cardId(card)] = listed;
								toggleError = null;
								toggleNotice = listed ? (notice ?? null) : null;
								toggleNoticeOk = noticeOk ?? true;
							}}
							onError={(message) => (toggleError = message)}
						/>
					{/snippet}
				</PosterCard>
			{:else}
				<PosterCard
					tmdbId={card.tmdbId}
					title={card.title}
					year={card.year}
					mediaType={card.mediaType}
					posterUrl={card.posterUrl}
				/>
			{/if}
		{/each}
	</ul>
{/snippet}

<main class="mx-auto grid w-full gap-8 px-4 py-4 sm:px-6 sm:py-6 lg:px-8">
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

	<section class="grid gap-3">
		<div class="divider divider-start text-lg font-semibold">
			<h1>Weiterschauen</h1>
		</div>
		{#if data.watching.length === 0}
			<p class="text-sm opacity-70">
				Titel mit dem Status „Schaue ich“ erscheinen hier, sobald du etwas anschaust.
			</p>
		{:else}
			{@render posterGrid(data.watching, false)}
		{/if}
	</section>

	<section class="grid gap-3">
		<div class="flex items-center gap-3">
			<div class="divider divider-start min-w-0 flex-1 text-lg font-semibold">
				<h2>Zuletzt zur Watchlist hinzugefügt</h2>
			</div>
			{#if data.watchlistCount > 0}
				<a class="btn shrink-0 btn-ghost btn-sm" href={resolve('/watchlist')}>Alle ansehen</a>
			{/if}
		</div>
		{#if data.watchlist.length === 0}
			<p class="text-sm opacity-70">
				Deine Watchlist ist noch leer.
				<a class="link link-hover" href={resolve('/search')}>Zur Suche</a>
			</p>
		{:else}
			{@render posterGrid(data.watchlist)}
		{/if}
	</section>

	{#if data.recommendations.length > 0}
		<section class="grid gap-3">
			<div class="divider divider-start text-lg font-semibold">
				<h2>Für dich empfohlen</h2>
			</div>
			{#if data.seedTitles.length > 0}
				<p class="text-sm opacity-70">Basierend auf {data.seedTitles.join(', ')}</p>
			{/if}
			<nav
				class="flex gap-1 overflow-x-auto overflow-y-hidden py-1"
				aria-label="Empfehlungen filtern"
			>
				{#each [{ id: 'all', label: 'Alle' }, { id: 'movie', label: 'Filme' }, { id: 'tv', label: 'Serien' }] as filter (filter.id)}
					<button
						class={[
							'btn shrink-0 btn-sm',
							recommendationFilter === filter.id ? 'btn-active' : 'btn-ghost'
						]}
						type="button"
						aria-pressed={recommendationFilter === filter.id}
						onclick={() => (recommendationFilter = filter.id as 'all' | 'movie' | 'tv')}
					>
						{filter.label}
					</button>
				{/each}
			</nav>
			{#if filteredRecommendations.length === 0}
				<p class="text-sm opacity-70">Keine Empfehlungen in dieser Auswahl.</p>
			{:else}
				{@render posterGrid(filteredRecommendations)}
			{/if}
		</section>
	{/if}

	<section class="grid gap-3">
		<div class="divider divider-start text-lg font-semibold">
			<h2>Aktuell angesagt</h2>
		</div>
		<p class="text-sm opacity-70">Trends der Woche</p>
		{#if data.trendingNotice}
			<p class="text-sm opacity-70">{data.trendingNotice}</p>
		{:else if data.trending.length === 0}
			<p class="text-sm opacity-70">Gerade sind keine Trends verfügbar.</p>
		{:else}
			{@render posterGrid(data.trending)}
		{/if}
	</section>
</main>
