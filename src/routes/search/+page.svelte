<script lang="ts">
	import { beforeNavigate } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { SvelteURLSearchParams } from 'svelte/reactivity';
	import PosterCard from '#lib/components/PosterCard.svelte';
	import WatchlistToggle from '#lib/components/WatchlistToggle.svelte';
	import { lcpPosterCount } from '#lib/list-page.js';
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

	const filters = [
		{ type: 'all', label: 'Alle' },
		{ type: 'movie', label: 'Filme' },
		{ type: 'tv', label: 'Serien' }
	] as const;

	function filterHref(type: string) {
		const params = new SvelteURLSearchParams();
		if (data.q) params.set('q', data.q);
		if (type !== 'all') params.set('type', type);
		const query = params.toString();
		return query ? resolve(`/search?${query}`) : resolve('/search');
	}

	function resultId(result: { mediaType: string; id: number }) {
		return `${result.mediaType}-${result.id}`;
	}

	function searchAction(name: 'add' | 'remove') {
		const params = new SvelteURLSearchParams(page.url.search);
		for (const key of [...params.keys()]) {
			if (key.startsWith('/')) params.delete(key);
		}
		const query = params.toString();
		return query ? `?${query}&/${name}` : `?/${name}`;
	}

	function isListed(result: { mediaType: string; id: number; watchStatus: string | null }) {
		return listedOverride[resultId(result)] ?? Boolean(result.watchStatus);
	}
</script>

<svelte:head>
	<title>Suche · Shelf</title>
</svelte:head>

<main class="mx-auto grid w-full gap-6 px-4 py-4 sm:px-6 sm:py-6 lg:px-8">
	<div class="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
		<div>
			<h1 class="text-2xl font-semibold">Suche</h1>
			<p class="mt-1 text-sm opacity-70">Filme und Serien finden.</p>
		</div>
		<nav class="flex gap-1 overflow-x-auto overflow-y-hidden py-1.5" aria-label="Medientyp">
			{#each filters as filter (filter.type)}
				<a
					class={['btn shrink-0 btn-sm', data.type === filter.type ? 'btn-active' : 'btn-ghost']}
					href={filterHref(filter.type)}
					aria-current={data.type === filter.type ? 'page' : undefined}
				>
					{filter.label}
				</a>
			{/each}
		</nav>
	</div>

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

	{#if !data.configured}
		<p class="alert alert-info" role="status">
			<span>
				Die Suche ist noch nicht eingerichtet. Trage
				<span class="font-mono font-semibold whitespace-nowrap">TMDB_API_KEY</span>
				in der Datei <span class="font-mono font-semibold whitespace-nowrap">.env</span> ein und starte
				den Server neu.
			</span>
		</p>
	{:else if data.error}
		<p class="alert alert-error" role="alert"><span>{data.error}</span></p>
	{:else if !data.q}
		<p class="text-sm opacity-70">Gib oben einen Suchbegriff ein.</p>
	{:else if data.results.length === 0}
		<p class="text-sm opacity-70">Keine Treffer für „{data.q}“.</p>
	{:else}
		<ul
			class="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 2xl:grid-cols-8"
		>
			{#each data.results as result, index (result.mediaType + '-' + result.id)}
				{const id = $derived(resultId(result))}
				<PosterCard
					tmdbId={result.id}
					title={result.title}
					year={result.year}
					mediaType={result.mediaType}
					posterUrl={result.posterUrl}
					priority={index < lcpPosterCount}
				>
					{#snippet action()}
						<WatchlistToggle
							mediaType={result.mediaType}
							tmdbId={result.id}
							title={result.title}
							listed={isListed(result)}
							watchStatus={result.watchStatus}
							fallbackAction={searchAction(isListed(result) ? 'remove' : 'add')}
							onToggled={(listed, notice, noticeOk) => {
								listedOverride[id] = listed;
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
	{/if}
</main>
