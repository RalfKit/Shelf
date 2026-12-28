<script lang="ts">
	import '../app.css';
	import favicon from '#lib/assets/favicon.svg';
	import { afterNavigate } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { applyTheme, themePreference } from '#lib/theme.js';
	import type { LayoutProps } from './$types';

	let { data, children }: LayoutProps = $props();

	afterNavigate(() => {
		applyTheme(themePreference(data.theme));
	});

	const links = [
		{ href: '/watchlist', label: 'Watchlist' },
		{ href: '/history', label: 'Verlauf' },
		{ href: '/stats', label: 'Statistiken' }
	] as const;

	let pathname = $derived(page.url.pathname);
	let searchQuery = $derived(pathname === '/search' ? (page.url.searchParams.get('q') ?? '') : '');
	let searchType = $derived.by(() => {
		if (pathname !== '/search') return '';
		const type = page.url.searchParams.get('type');
		return type === 'movie' || type === 'tv' ? type : '';
	});

	function current(href: string) {
		return pathname === href;
	}
</script>

<svelte:head>
	<link rel="icon" href={favicon} />
	<meta
		name="description"
		content="Shelf ist dein selbst gehosteter Streaming-Tracker für Watchlist, Verlauf und Statistiken."
	/>
</svelte:head>

<div class="flex min-h-dvh max-w-full flex-col overflow-x-clip bg-base-200">
	{#if data.user}
		<header class="sticky top-0 z-20 border-b border-base-300 bg-base-100">
			<div class="flex h-14 w-full items-center gap-2 px-4 sm:px-6 lg:px-8">
				<a
					class="btn shrink-0 gap-2 btn-ghost px-1.5 btn-sm md:px-2"
					href={resolve('/')}
					aria-label="Shelf"
				>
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
					<span class="hidden text-lg font-semibold md:inline">Shelf</span>
				</a>
				<nav class="hidden items-center gap-1 md:flex" aria-label="Hauptnavigation">
					{#each links as link (link.href)}
						<a
							class={['btn shrink-0 btn-sm', current(link.href) ? 'btn-active' : 'btn-ghost']}
							href={resolve(link.href)}
							aria-current={current(link.href) ? 'page' : undefined}
						>
							{link.label}
						</a>
					{/each}
				</nav>
				<form class="min-w-0 flex-1" method="GET" action="/search" role="search">
					{#if searchType}
						<input type="hidden" name="type" value={searchType} />
					{/if}
					<label class="block min-w-0">
						<span class="sr-only">Suche</span>
						<input
							class="input w-full input-sm"
							type="search"
							name="q"
							placeholder="Filme und Serien suchen"
							value={searchQuery}
						/>
					</label>
				</form>
				<a
					class="btn btn-square shrink-0 btn-ghost btn-sm"
					href={resolve('/settings')}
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
	<div
		class={[
			'min-w-0 flex-1',
			data.user ? 'pb-[calc(5rem+env(safe-area-inset-bottom))] md:pb-0' : ''
		]}
	>
		{@render children()}
	</div>
	{#if data.user}
		<nav class="dock fixed inset-x-0 bottom-0 z-30 md:hidden" aria-label="Navigation">
			<a
				href={resolve('/')}
				aria-current={current('/') ? 'page' : undefined}
				class={current('/') ? 'dock-active' : ''}
			>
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
					<path d="M4 10.5 12 4l8 6.5V20a1 1 0 0 1-1 1h-5v-6H10v6H5a1 1 0 0 1-1-1z" />
				</svg>
				<span class="dock-label">Startseite</span>
			</a>
			<a
				href={resolve('/watchlist')}
				aria-current={current('/watchlist') ? 'page' : undefined}
				class={current('/watchlist') ? 'dock-active' : ''}
			>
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
					<path d="M7 4h10a1 1 0 0 1 1 1v15l-6-3-6 3V5a1 1 0 0 1 1-1z" />
				</svg>
				<span class="dock-label">Watchlist</span>
			</a>
			<a
				href={resolve('/history')}
				aria-current={current('/history') ? 'page' : undefined}
				class={current('/history') ? 'dock-active' : ''}
			>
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
					<circle cx="12" cy="12" r="8" />
					<path d="M12 8v5l3 2" />
				</svg>
				<span class="dock-label">Verlauf</span>
			</a>
			<a
				href={resolve('/stats')}
				aria-current={current('/stats') ? 'page' : undefined}
				class={current('/stats') ? 'dock-active' : ''}
			>
				<svg
					xmlns="http://www.w3.org/2000/svg"
					viewBox="0 0 24 24"
					class="size-5"
					fill="none"
					stroke="currentColor"
					stroke-width="2"
					stroke-linecap="round"
					aria-hidden="true"
				>
					<path d="M5 19V10M12 19V5M19 19v-7" />
				</svg>
				<span class="dock-label">Statistiken</span>
			</a>
		</nav>
	{/if}
</div>
