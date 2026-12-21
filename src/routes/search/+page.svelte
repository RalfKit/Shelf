<script lang="ts">
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const filters = [
		{ type: 'all', label: 'Alle' },
		{ type: 'movie', label: 'Filme' },
		{ type: 'tv', label: 'Serien' }
	] as const;

	function filterHref(type: string) {
		const params = new URLSearchParams();
		if (data.q) params.set('q', data.q);
		if (type !== 'all') params.set('type', type);
		const query = params.toString();
		return query ? `/search?${query}` : '/search';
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
		<nav class="flex gap-1" aria-label="Medientyp">
			{#each filters as filter (filter.type)}
				<a
					class={['btn btn-sm', data.type === filter.type ? 'btn-active' : 'btn-ghost']}
					href={filterHref(filter.type)}
					aria-current={data.type === filter.type ? 'page' : undefined}
				>
					{filter.label}
				</a>
			{/each}
		</nav>
	</div>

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
		<ul class="grid grid-cols-2 gap-4 lg:grid-cols-3 xl:grid-cols-4">
			{#each data.results as result (result.mediaType + '-' + result.id)}
				<li class="card bg-base-100 shadow-md">
					<div class="aspect-[2/3] bg-base-300">
						{#if result.posterUrl}
							<img class="h-full w-full object-cover" src={result.posterUrl} alt="" />
						{:else}
							<div class="grid h-full place-items-center px-3 text-center text-xs opacity-60">Kein Poster</div>
						{/if}
					</div>
					<div class="card-body gap-2 p-3">
						<div class="flex items-start justify-between gap-2">
							<h2 class="font-semibold leading-tight">{result.title}</h2>
							<span class="badge badge-outline badge-sm shrink-0">
								{result.mediaType === 'movie' ? 'Film' : 'Serie'}
							</span>
						</div>
						{#if result.year}
							<p class="text-sm opacity-70">{result.year}</p>
						{/if}
						{#if result.overview}
							<p class="line-clamp-3 text-sm">{result.overview}</p>
						{/if}
					</div>
				</li>
			{/each}
		</ul>
	{/if}
</main>
