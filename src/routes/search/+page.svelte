<script lang="ts">
	import { enhance, type SubmitFunction } from '$app/forms';
	import { mediaLabel, titleHref, watchStatusLabels } from '#lib/media.js';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const filters = [
		{ type: 'all', label: 'Alle' },
		{ type: 'movie', label: 'Filme' },
		{ type: 'tv', label: 'Serien' }
	] as const;

	let pending = $state<Record<string, boolean>>({});

	function filterHref(type: string) {
		const params = new URLSearchParams();
		if (data.q) params.set('q', data.q);
		if (type !== 'all') params.set('type', type);
		const query = params.toString();
		return query ? `/search?${query}` : '/search';
	}

	function resultId(result: { mediaType: string; id: number }) {
		return `${result.mediaType}-${result.id}`;
	}

	function add(id: string): SubmitFunction {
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
	<title>Suche · Shelf</title>
</svelte:head>

<main class="mx-auto grid w-full max-w-6xl gap-6 p-4 sm:p-6">
	<div class="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
		<div>
			<h1 class="text-2xl font-semibold">Suche</h1>
			<p class="mt-1 text-sm opacity-70">Filme und Serien finden.</p>
		</div>
		<nav class="flex gap-1 overflow-x-auto overflow-y-hidden py-1.5" aria-label="Medientyp">
			{#each filters as filter (filter.type)}
				<a
					class={['btn btn-sm shrink-0', data.type === filter.type ? 'btn-active' : 'btn-ghost']}
					href={filterHref(filter.type)}
					aria-current={data.type === filter.type ? 'page' : undefined}
				>
					{filter.label}
				</a>
			{/each}
		</nav>
	</div>

	{#if form?.message}
		<p class="alert alert-error" role="alert"><span>{form.message}</span></p>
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
		<ul class="grid grid-cols-1 gap-3 md:grid-cols-3 md:gap-4 xl:grid-cols-4">
			{#each data.results as result (result.mediaType + '-' + result.id)}
				{@const id = resultId(result)}
				{@const href = titleHref(result.mediaType, result.id)}
				<li class="group relative flex items-center gap-3 rounded-box bg-base-100 p-2 shadow-sm md:block md:overflow-hidden md:p-0 md:shadow-md">
					<a class="flex min-w-0 flex-1 items-center gap-3 md:flex-col md:items-stretch" {href}>
						<div class="aspect-[2/3] w-16 shrink-0 overflow-hidden rounded-md bg-base-300 md:w-full md:rounded-none">
							{#if result.posterUrl}
								<img class="h-full w-full object-cover" src={result.posterUrl} alt="" />
							{:else}
								<div class="grid h-full place-items-center px-2 text-center text-xs opacity-60">Kein Poster</div>
							{/if}
						</div>
						<div class="min-w-0 py-1 md:p-3">
							<h2 class="line-clamp-2 font-semibold leading-tight">{result.title}</h2>
							<p class="mt-1 flex flex-wrap items-center gap-2 text-sm opacity-70">
								{#if result.year}<span>{result.year}</span>{/if}
								<span class="badge badge-outline badge-sm">{mediaLabel(result.mediaType)}</span>
							</p>
							{#if result.watchStatus}
								<p class="badge badge-success badge-sm mt-2 max-w-full">
									{watchStatusLabels[result.watchStatus]}
								</p>
							{/if}
							{#if result.overview}
								<p class="mt-2 line-clamp-3 hidden text-sm md:block">{result.overview}</p>
							{/if}
						</div>
					</a>

					<div class="shrink-0 md:absolute md:top-2 md:right-2 md:z-10">
						{#if result.watchStatus}
							<a
								class="btn btn-circle btn-success size-11 shadow-md md:size-9"
								{href}
								aria-label={`Auf der Watchlist: ${watchStatusLabels[result.watchStatus]}`}
							>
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
							</a>
						{:else}
							<form method="POST" action="?/add" use:enhance={add(id)}>
								<input type="hidden" name="mediaType" value={result.mediaType} />
								<input type="hidden" name="tmdbId" value={result.id} />
								<button
									class="btn btn-circle btn-primary size-11 shadow-md md:size-9 md:opacity-80 md:transition md:group-hover:opacity-100 md:focus-visible:opacity-100"
									type="submit"
									aria-label={`${result.title} zur Watchlist`}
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
					</div>
				</li>
			{/each}
		</ul>
	{/if}
</main>
