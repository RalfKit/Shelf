<script lang="ts">
	import { resolve } from '$app/paths';
	import { mediaLabel, posterGridSizes, tmdbSrcset, type MediaType } from '#lib/media.js';
	import type { Snippet } from 'svelte';

	let {
		tmdbId,
		title,
		year,
		mediaType,
		posterUrl,
		priority = false,
		current = false,
		action
	}: {
		tmdbId: number;
		title: string;
		year: string | null;
		mediaType: MediaType;
		posterUrl: string | null;
		priority?: boolean;
		current?: boolean;
		action?: Snippet;
	} = $props();

	let href = $derived(
		mediaType === 'tv'
			? resolve('/tv/[id]', { id: String(tmdbId) })
			: resolve('/movie/[id]', { id: String(tmdbId) })
	);
	let posterPath = $derived.by(() => {
		if (!posterUrl) return null;
		const match = posterUrl.match(/^https:\/\/image\.tmdb\.org\/t\/p\/w\d+(\/.+)$/);
		return match?.[1] ?? null;
	});
	let srcset = $derived(tmdbSrcset(posterPath, ['w185', 'w342']));
</script>

<li
	class={[
		'group relative overflow-hidden rounded-box bg-base-100 shadow-md',
		current && 'ring-2 ring-primary'
	]}
>
	<a class="block" {href} draggable="false">
		<div class="aspect-2/3 bg-base-300">
			{#if posterUrl}
				<img
					class="h-full w-full object-cover"
					src={posterUrl}
					{srcset}
					sizes={srcset ? posterGridSizes : undefined}
					alt=""
					width="342"
					height="513"
					loading={priority ? 'eager' : 'lazy'}
					fetchpriority={priority ? 'high' : undefined}
					decoding={priority ? 'sync' : 'async'}
					draggable="false"
				/>
			{:else}
				<div class="grid h-full place-items-center px-2 text-center text-xs opacity-60">
					Kein Poster
				</div>
			{/if}
		</div>
		<div class="p-2 sm:p-3">
			<h2 class="line-clamp-2 text-sm leading-tight font-semibold sm:text-base" {title}>
				{title}
			</h2>
			<p class="mt-1 flex flex-wrap items-center gap-1.5 text-xs opacity-70 sm:text-sm">
				{#if year}<span>{year}</span>{/if}
				<span class="badge badge-outline badge-sm">
					{mediaLabel(mediaType)}
				</span>
			</p>
		</div>
	</a>
	{#if action}
		<div class="absolute top-2 right-2 z-10">
			{@render action()}
		</div>
	{/if}
</li>
