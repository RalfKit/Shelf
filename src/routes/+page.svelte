<script lang="ts">
	import { enhance, type SubmitFunction } from '$app/forms';
	import PosterCard from '#lib/components/PosterCard.svelte';
	import { titleHref } from '#lib/media.js';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	let pending = $state<Record<string, boolean>>({});

	function cardId(card: { mediaType: string; tmdbId: number }) {
		return `${card.mediaType}-${card.tmdbId}`;
	}

	function toggle(id: string): SubmitFunction {
		return () => {
			pending[id] = true;
			return async ({ update }) => {
				try {
					await update({ reset: false });
				} finally {
					pending[id] = false;
				}
			};
		};
	}
</script>

<svelte:head>
	<title>Shelf</title>
</svelte:head>

{#snippet watchToggle(card: {
	mediaType: string;
	tmdbId: number;
	title: string;
	watchStatus: string | null;
})}
	{@const id = cardId(card)}
	{#if card.watchStatus}
		<form method="POST" action="?/remove" use:enhance={toggle(id)}>
			<input type="hidden" name="mediaType" value={card.mediaType} />
			<input type="hidden" name="tmdbId" value={card.tmdbId} />
			<button
				class="btn btn-circle btn-success size-10 shadow-md sm:size-11"
				type="submit"
				aria-label={`${card.title} von der Watchlist entfernen`}
				disabled={pending[id]}
				aria-busy={pending[id] || undefined}
			>
				{#if pending[id]}
					<span class="loading loading-spinner loading-sm"></span>
				{:else}
					<svg
						xmlns="http://www.w3.org/2000/svg"
						viewBox="0 0 24 24"
						class="size-5"
						fill="none"
						stroke="currentColor"
						stroke-width="2.4"
						stroke-linecap="round"
						stroke-linejoin="round"
						aria-hidden="true"
					>
						<path d="M5 12.5 9.5 17 19 7" />
					</svg>
				{/if}
			</button>
		</form>
	{:else}
		<form method="POST" action="?/add" use:enhance={toggle(id)}>
			<input type="hidden" name="mediaType" value={card.mediaType} />
			<input type="hidden" name="tmdbId" value={card.tmdbId} />
			<button
				class="btn btn-circle btn-primary size-10 shadow-md sm:size-11 md:opacity-80 md:transition md:group-hover:opacity-100 md:focus-visible:opacity-100"
				type="submit"
				aria-label={`${card.title} zur Watchlist`}
				disabled={pending[id]}
				aria-busy={pending[id] || undefined}
			>
				{#if pending[id]}
					<span class="loading loading-spinner loading-sm"></span>
				{:else}
					<svg
						xmlns="http://www.w3.org/2000/svg"
						viewBox="0 0 24 24"
						class="size-5"
						fill="none"
						stroke="currentColor"
						stroke-width="2.4"
						stroke-linecap="round"
						aria-hidden="true"
					>
						<path d="M12 5v14M5 12h14" />
					</svg>
				{/if}
			</button>
		</form>
	{/if}
{/snippet}

{#snippet posterGrid(cards: typeof data.watchlist)}
	<ul
		class="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 2xl:grid-cols-8"
	>
		{#each cards as card (cardId(card))}
			<PosterCard
				href={titleHref(card.mediaType, card.tmdbId)}
				title={card.title}
				year={card.year}
				mediaType={card.mediaType}
				posterUrl={card.posterUrl}
			>
				{#snippet action()}
					{@render watchToggle(card)}
				{/snippet}
			</PosterCard>
		{/each}
	</ul>
{/snippet}

<main class="mx-auto grid w-full gap-8 px-4 py-4 sm:px-6 sm:py-6 lg:px-8">
	{#if form?.message}
		<p class="alert alert-error" role="alert"><span>{form.message}</span></p>
	{/if}

	<section class="grid gap-3">
		<div class="divider divider-start text-lg font-semibold">
			<h1>Weiterschauen</h1>
		</div>
		{#if data.watching.length === 0}
			<p class="text-sm opacity-70">
				Titel mit dem Status „Wird geschaut“ erscheinen hier, sobald du etwas anschaust.
			</p>
		{:else}
			{@render posterGrid(data.watching)}
		{/if}
	</section>

	<section class="grid gap-3">
		<div class="flex items-center gap-3">
			<div class="divider divider-start min-w-0 flex-1 text-lg font-semibold">
				<h2>Auf deiner Watchlist</h2>
			</div>
			{#if data.watchlistCount > 0}
				<a class="btn btn-ghost btn-sm shrink-0" href="/watchlist">Alle ansehen</a>
			{/if}
		</div>
		{#if data.watchlist.length === 0}
			<p class="text-sm opacity-70">
				Deine Watchlist ist noch leer.
				<a class="link link-hover" href="/search">Zur Suche</a>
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
			{@render posterGrid(data.recommendations)}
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
