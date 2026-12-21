<script lang="ts">
	import { page } from '$app/state';

	const tabs = [
		{ status: 'all', label: 'Alle' },
		{ status: 'wanted', label: 'Möchte ich sehen' },
		{ status: 'watching', label: 'Wird geschaut' },
		{ status: 'watched', label: 'Gesehen' },
		{ status: 'paused', label: 'Pausiert' },
		{ status: 'dropped', label: 'Abgebrochen' }
	] as const;

	let status = $derived(page.url.searchParams.get('status') ?? 'all');
	let active = $derived(tabs.some((tab) => tab.status === status) ? status : 'all');
	let activeLabel = $derived(tabs.find((tab) => tab.status === active)?.label ?? 'Alle');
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
				class={['btn btn-sm shrink-0', active === tab.status ? 'btn-active' : 'btn-ghost']}
				href={tab.status === 'all' ? '/watchlist' : `/watchlist?status=${tab.status}`}
				aria-current={active === tab.status ? 'page' : undefined}
			>
				{tab.label}
			</a>
		{/each}
	</nav>

	<div class="rounded-box border border-dashed border-base-300 bg-base-100 px-6 py-16 text-center">
		<p class="text-lg font-medium">
			{active === 'all' ? 'Deine Watchlist ist noch leer.' : `Keine Titel unter „${activeLabel}“.`}
		</p>
		<p class="mt-1 text-sm opacity-70">Gefundene Filme und Serien kannst du hier sammeln.</p>
	</div>
</main>
