<script lang="ts">
	import { enhance } from '$app/forms';
	import { mediaLabel, titleHref, tmdbImage, watchStatusLabels, watchStatuses } from '#lib/media.js';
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

<main class="mx-auto grid w-full max-w-6xl gap-6 p-4 sm:p-6">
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
		<ul class="grid gap-3">
			{#each data.items as item (item.titleId)}
				{@const href = titleHref(item.mediaType, item.tmdbId)}
				{@const poster = tmdbImage(item.posterPath, 'w154')}
				<li class="flex flex-col gap-3 rounded-box bg-base-100 p-3 shadow-sm sm:flex-row sm:items-center">
					<a class="flex min-w-0 flex-1 items-center gap-3" {href}>
						<div class="aspect-[2/3] w-14 shrink-0 overflow-hidden rounded-md bg-base-300 sm:w-16">
							{#if poster}
								<img class="h-full w-full object-cover" src={poster} alt="" />
							{:else}
								<div class="grid h-full place-items-center px-1 text-center text-[10px] opacity-60">Kein Poster</div>
							{/if}
						</div>
						<div class="min-w-0">
							<h2 class="line-clamp-2 font-semibold leading-tight">{item.title}</h2>
							<p class="mt-1 flex flex-wrap items-center gap-2 text-sm opacity-70">
								{#if item.year}<span>{item.year}</span>{/if}
								<span class="badge badge-outline badge-sm">{mediaLabel(item.mediaType)}</span>
							</p>
						</div>
					</a>
					<div class="flex items-center gap-2">
						<form class="min-w-0 flex-1 sm:w-52 sm:flex-none" method="POST" action="?/status" use:enhance>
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
						<form method="POST" action="?/status" use:enhance>
							<input type="hidden" name="titleId" value={item.titleId} />
							<input type="hidden" name="intent" value="remove" />
							<button
								class="btn btn-ghost btn-sm shrink-0"
								type="submit"
								aria-label={`${item.title} von der Watchlist entfernen`}
							>
								Entfernen
							</button>
						</form>
					</div>
				</li>
			{/each}
		</ul>
	{/if}
</main>
