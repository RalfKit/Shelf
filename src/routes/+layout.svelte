<script lang="ts">
	import './layout.css';
	import favicon from '#lib/assets/favicon.svg';
	import { page } from '$app/state';
	import type { LayoutProps } from './$types';

	let { data, children }: LayoutProps = $props();

	const links = [
		{ href: '/watchlist', label: 'Watchlist' },
		{ href: '/history', label: 'Verlauf' },
		{ href: '/stats', label: 'Statistiken' }
	];

	let pathname = $derived(page.url.pathname);
	let searchQuery = $derived(pathname === '/search' ? (page.url.searchParams.get('q') ?? '') : '');
	let searchType = $derived.by(() => {
		if (pathname !== '/search') return '';
		const type = page.url.searchParams.get('type');
		return type === 'movie' || type === 'tv' ? type : '';
	});
</script>

<svelte:head>
	<link rel="icon" href={favicon} />
</svelte:head>

<div class="flex min-h-screen flex-col bg-base-200">
	{#if data.user}
		<header class="sticky top-0 z-10 border-b border-base-300 bg-base-100">
			<div class="mx-auto flex w-full max-w-6xl flex-wrap items-center gap-2 px-3 py-2 sm:px-4">
				<a class="btn btn-ghost order-1 gap-2 px-2 text-lg font-semibold" href="/">
					<svg
						xmlns="http://www.w3.org/2000/svg"
						viewBox="0 0 24 24"
						class="size-5"
						fill="none"
						stroke="currentColor"
						stroke-width="2"
						stroke-linecap="round"
						stroke-linejoin="round"
						aria-hidden="true"
					>
						<rect width="18" height="18" x="3" y="3" rx="2" />
						<path d="M7 7v10" />
						<path d="M11 7v10" />
						<path d="m15 7 2 10" />
					</svg>
					Shelf
				</a>
				<nav
					class="order-3 flex w-full gap-1 overflow-x-auto overflow-y-hidden py-1.5 md:order-2 md:w-auto"
					aria-label="Hauptnavigation"
				>
					{#each links as link (link.href)}
						<a
							class={['btn btn-sm shrink-0', pathname === link.href ? 'btn-active' : 'btn-ghost']}
							href={link.href}
							aria-current={pathname === link.href ? 'page' : undefined}
						>
							{link.label}
						</a>
					{/each}
				</nav>
				<form
					class="order-2 flex min-w-0 basis-full md:order-3 md:flex-1 md:basis-64"
					method="GET"
					action="/search"
					role="search"
				>
					{#if searchType}
						<input type="hidden" name="type" value={searchType} />
					{/if}
					<label class="min-w-0 flex-1">
						<span class="sr-only">Suche</span>
						<input
							class="input input-sm w-full"
							type="search"
							name="q"
							placeholder="Filme und Serien suchen"
							value={searchQuery}
						/>
					</label>
				</form>
				<a
					class="btn btn-ghost btn-square order-1 ml-auto md:order-4 md:ml-0"
					href="/settings"
					aria-label="Einstellungen"
				>
					<svg
						xmlns="http://www.w3.org/2000/svg"
						viewBox="0 0 24 24"
						class="size-5"
						fill="none"
						stroke="currentColor"
						stroke-width="1.8"
						aria-hidden="true"
					>
						<circle cx="12" cy="12" r="3" />
						<path
							d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"
						/>
					</svg>
				</a>
			</div>
		</header>
	{/if}
	<div class="flex-1">{@render children()}</div>
</div>
