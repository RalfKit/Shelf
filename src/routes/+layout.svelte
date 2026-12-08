<script lang="ts">
	import './layout.css';
	import favicon from '#lib/assets/favicon.svg';
	import type { LayoutProps } from './$types';

	let { data, children }: LayoutProps = $props();
</script>

<svelte:head>
	<link rel="icon" href={favicon} />
</svelte:head>

{#if data.user}
	<header class="navbar bg-base-100 shadow-sm">
		<div class="flex-1">
			<a class="btn btn-ghost text-lg" href="/">Shelf</a>
		</div>
		<div class="flex items-center gap-2">
			<span class="text-sm">{data.user.name}</span>
			{#if data.user.role === 'admin'}
				<a class="btn btn-ghost btn-sm" href="/admin">Haushalt</a>
			{/if}
			<form method="POST" action="/abmelden">
				<button class="btn btn-ghost btn-sm" type="submit">Abmelden</button>
			</form>
		</div>
	</header>
{/if}

{@render children()}
