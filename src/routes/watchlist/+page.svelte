<script lang="ts">
	import { enhance } from '$app/forms';
	import PosterCard from '#lib/components/PosterCard.svelte';
	import { titleHref, tmdbImage, watchStatusLabels, watchStatuses } from '#lib/media.js';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const tabs = [
		{ status: 'all', label: 'Alle' },
		{ status: 'wanted', label: 'Möchte ich sehen' },
		{ status: 'watching', label: 'Wird geschaut' },
		{ status: 'watched', label: 'Gesehen' },
		{ status: 'paused', label: 'Pausiert' },
		{ status: 'dropped', label: 'Abgebrochen' }
	] as const;

	let activeLabel = $derived(tabs.find((tab) => tab.status === data.status)?.label ?? 'Alle');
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
				class={['btn btn-sm shrink-0', data.status === tab.status ? 'btn-active' : 'btn-ghost']}
				href={tab.status === 'all' ? '/watchlist' : `/watchlist?status=${tab.status}`}
				aria-current={data.status === tab.status ? 'page' : undefined}
			>
				{tab.label}
				<span class="badge badge-sm">{data.counts[tab.status]}</span>
			</a>
		{/each}
	</nav>

	{#if form?.message}
		<p class="alert alert-error" role="alert"><span>{form.message}</span></p>
	{/if}

	{#if data.items.length === 0}
		<div class="rounded-box border border-dashed border-base-300 bg-base-100 px-6 py-16 text-center">
			<p class="text-lg font-medium">
				{data.status === 'all' ? 'Deine Watchlist ist noch leer.' : `Keine Titel unter „${activeLabel}“.`}
			</p>
			<p class="mt-1 text-sm opacity-70">Gefundene Filme und Serien kannst du hier sammeln.</p>
		</div>
	{:else}
		<ul class="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 2xl:grid-cols-8">
			{#each data.items as item (item.titleId)}
				<PosterCard
					href={titleHref(item.mediaType, item.tmdbId)}
					title={item.title}
					year={item.year}
					mediaType={item.mediaType}
					posterUrl={tmdbImage(item.posterPath, 'w342')}
				>
					{#snippet action()}
						<form method="POST" action="?/status" use:enhance>
							<input type="hidden" name="titleId" value={item.titleId} />
							<input type="hidden" name="intent" value="remove" />
							<button
								class="btn btn-circle btn-success size-10 shadow-md sm:size-11"
								type="submit"
								aria-label={`${item.title} von der Watchlist entfernen`}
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
							</button>
						</form>
					{/snippet}
					{#snippet footer()}
						<form method="POST" action="?/status" use:enhance>
							<input type="hidden" name="titleId" value={item.titleId} />
							<label class="block min-w-0">
								<span class="sr-only">Status für {item.title}</span>
								<select
									class="select select-sm w-full"
									name="status"
									value={item.status}
									onchange={(event) => event.currentTarget.form?.requestSubmit()}
								>
									{#each watchStatuses as status (status)}
										<option value={status}>{watchStatusLabels[status]}</option>
									{/each}
								</select>
							</label>
							<noscript>
								<button class="btn btn-primary btn-sm mt-2" type="submit">Speichern</button>
							</noscript>
						</form>
					{/snippet}
				</PosterCard>
			{/each}
		</ul>
	{/if}
</main>
