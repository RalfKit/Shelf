<script lang="ts">
	import { resolve } from '$app/paths';
	import {
		formatCount,
		formatWatchedDuration,
		statsPeriodLabels,
		statsPeriods
	} from '#lib/stats.js';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	let stats = $derived(data.stats);
	let totals = $derived(stats.totals);
	let maxGenreWatches = $derived(Math.max(0, ...stats.genres.map((genre) => genre.watchCount)));
	let maxTimelineWatches = $derived(
		Math.max(0, ...stats.timeline.map((bucket) => bucket.watchCount))
	);
	let knownRuntime = $derived(totals.watchCount > totals.missingRuntimeCount);
	let movieShare = $derived(
		totals.watchedMinutes > 0 ? Math.round((totals.movieMinutes / totals.watchedMinutes) * 100) : 0
	);

	function barHeight(count: number) {
		if (maxTimelineWatches <= 0) return '0%';
		return `${Math.max(count === 0 ? 0 : 8, Math.round((count / maxTimelineWatches) * 100))}%`;
	}

	function genreWidth(count: number) {
		if (maxGenreWatches <= 0) return '0%';
		return `${Math.round((count / maxGenreWatches) * 100)}%`;
	}
</script>

<svelte:head>
	<title>Statistiken · Shelf</title>
</svelte:head>

<main class="mx-auto grid w-full min-w-0 gap-6 overflow-x-hidden px-4 py-4 sm:px-6 sm:py-6 lg:px-8">
	<div>
		<h1 class="text-2xl font-semibold">Statistiken</h1>
		<p class="mt-1 text-sm opacity-70">Stunden, Genres und dein Verlauf auf einen Blick.</p>
	</div>

	{#if !stats.hasHistory}
		<div
			class="rounded-box border border-dashed border-base-300 bg-base-100 px-6 py-16 text-center"
		>
			<p class="text-lg font-medium">Noch keine Sichtungen.</p>
			<p class="mt-1 text-sm opacity-70">
				Sobald du Filme oder Folgen als gesehen markierst, erscheinen hier deine Stunden, Genres und
				der Verlauf.
			</p>
			<div class="mt-6 flex flex-wrap justify-center gap-2">
				<a class="btn btn-primary btn-sm" href={resolve('/history')}>Zum Verlauf</a>
				<a class="btn btn-ghost btn-sm" href={resolve('/watchlist')}>Zur Watchlist</a>
			</div>
		</div>
	{:else}
		<div class="grid gap-2">
			<nav class="flex flex-wrap gap-1" aria-label="Zeitraum der Zeitachse">
				{#each statsPeriods as period (period)}
					<a
						class={['btn btn-sm', stats.period === period ? 'btn-active' : 'btn-ghost']}
						href={resolve(`/stats?period=${period}`)}
						aria-current={stats.period === period ? 'page' : undefined}
					>
						{statsPeriodLabels[period]}
					</a>
				{/each}
			</nav>
			<p class="text-sm opacity-70">
				Summen und Genres gelten für den gesamten Verlauf. Der Zeitraum ändert nur die Zeitachse.
			</p>
		</div>

		<section class="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
			<article class="card bg-base-100 shadow-md">
				<div class="card-body gap-1 p-4">
					<h2 class="text-sm font-medium opacity-70">Geschaute Zeit</h2>
					<p class="text-2xl font-semibold break-words sm:text-3xl">
						{knownRuntime ? formatWatchedDuration(totals.watchedMinutes) : '—'}
					</p>
					<p class="text-sm opacity-70">
						Filme {knownRuntime ? formatWatchedDuration(totals.movieMinutes) : '—'}
					</p>
					<p class="text-sm opacity-70">
						Folgen {knownRuntime ? formatWatchedDuration(totals.episodeMinutes) : '—'}
					</p>
				</div>
			</article>
			<article class="card bg-base-100 shadow-md">
				<div class="card-body gap-1 p-4">
					<h2 class="text-sm font-medium opacity-70">Gesehene Filme</h2>
					<p class="text-2xl font-semibold sm:text-3xl">{formatCount(totals.movieWatchCount)}</p>
					<p class="text-sm opacity-70">inkl. Wiederholungen</p>
				</div>
			</article>
			<article class="card bg-base-100 shadow-md">
				<div class="card-body gap-1 p-4">
					<h2 class="text-sm font-medium opacity-70">Gesehene Folgen</h2>
					<p class="text-2xl font-semibold sm:text-3xl">{formatCount(totals.episodeWatchCount)}</p>
					<p class="text-sm opacity-70">inkl. Wiederholungen</p>
				</div>
			</article>
			<article class="card bg-base-100 shadow-md">
				<div class="card-body gap-1 p-4">
					<h2 class="text-sm font-medium opacity-70">Titel & Wiederholungen</h2>
					<p class="text-2xl font-semibold sm:text-3xl">{formatCount(totals.uniqueTitles)}</p>
					<p class="text-sm opacity-70">
						{formatCount(totals.watchCount)}
						{totals.watchCount === 1 ? 'Sichtung' : 'Sichtungen'}
						· {formatCount(totals.rewatchCount)}
						{totals.rewatchCount === 1 ? 'Wiederholung' : 'Wiederholungen'}
					</p>
				</div>
			</article>
		</section>

		{#if totals.missingRuntimeCount > 0}
			<p class="text-sm opacity-70">
				Für {formatCount(totals.missingRuntimeCount)}
				{totals.missingRuntimeCount === 1 ? 'Sichtung' : 'Sichtungen'} ist keine Laufzeit gespeichert.
				Diese Einträge zählen mit, aber nicht zur Stundenangabe.
			</p>
		{/if}

		{#if knownRuntime && totals.watchedMinutes > 0}
			<section class="card bg-base-100 shadow-md">
				<div class="card-body gap-3 p-4">
					<h2 class="font-medium">Filme und Serien</h2>
					<div class="flex h-3 overflow-hidden rounded-full bg-base-300">
						<div class="bg-primary" style:width={`${movieShare}%`}></div>
						<div class="bg-secondary" style:width={`${100 - movieShare}%`}></div>
					</div>
					<div class="flex flex-wrap justify-between gap-2 text-sm">
						<span>Filme · {formatWatchedDuration(totals.movieMinutes)}</span>
						<span>Serien · {formatWatchedDuration(totals.episodeMinutes)}</span>
					</div>
				</div>
			</section>
		{/if}

		<section class="card bg-base-100 shadow-md">
			<div class="card-body gap-4 p-4">
				<div>
					<h2 class="font-medium">Top-Genres</h2>
					<p class="text-sm opacity-70">Nach Sichtungen, inklusive Wiederholungen.</p>
				</div>
				{#if stats.genres.length === 0}
					<p class="text-sm opacity-70">Für deine Titel sind noch keine Genres gespeichert.</p>
				{:else}
					<ul class="grid gap-3">
						{#each stats.genres as genre (genre.name)}
							<li class="grid min-w-0 gap-1">
								<div class="flex min-w-0 items-baseline justify-between gap-3 text-sm">
									<span class="truncate font-medium">{genre.name}</span>
									<span class="shrink-0 opacity-70">
										{formatCount(genre.watchCount)}
										· {genre.minutes > 0 ? formatWatchedDuration(genre.minutes) : 'ohne Laufzeit'}
									</span>
								</div>
								<div class="h-2 overflow-hidden rounded-full bg-base-300">
									<div
										class="h-full rounded-full bg-primary"
										style:width={genreWidth(genre.watchCount)}
									></div>
								</div>
							</li>
						{/each}
					</ul>
				{/if}
			</div>
		</section>

		<section class="card bg-base-100 shadow-md">
			<div class="card-body gap-4 p-4">
				<div>
					<h2 class="font-medium">Verlauf über die Zeit</h2>
					<p class="text-sm opacity-70">
						{stats.timelineGrain === 'year' ? 'Sichtungen pro Jahr' : 'Sichtungen pro Monat'}
					</p>
				</div>
				{#if totals.timelineExcludedCount > 0}
					<p class="text-sm opacity-70">
						{formatCount(totals.timelineExcludedCount)}
						{totals.timelineExcludedCount === 1 ? 'Eintrag' : 'Einträge'} ohne Datum
						{totals.timelineExcludedCount === 1 ? 'zählt' : 'zählen'} zu den Summen, fehlen aber in der
						Zeitachse.
					</p>
				{/if}
				{#if stats.timeline.length === 0}
					<p class="text-sm opacity-70">
						Für die Zeitachse gibt es noch keine datierten Sichtungen.
					</p>
				{:else}
					<div
						class="grid min-w-0 grid-flow-col items-end gap-1 sm:gap-2"
						style:grid-template-columns={`repeat(${stats.timeline.length}, minmax(0, 1fr))`}
						role="img"
						aria-label="Sichtungen im gewählten Zeitraum"
					>
						{#each stats.timeline as bucket (bucket.key)}
							<div class="flex min-w-0 flex-col items-center gap-1">
								<span class="text-[10px] tabular-nums opacity-70 sm:text-xs">
									{bucket.watchCount > 0 ? formatCount(bucket.watchCount) : ''}
								</span>
								<div class="flex h-32 w-full items-end sm:h-40">
									<div
										class="w-full rounded-t bg-primary"
										style:height={barHeight(bucket.watchCount)}
										title={`${bucket.label}: ${formatCount(bucket.watchCount)}`}
									></div>
								</div>
								<span
									class="w-full text-center text-[10px] leading-tight break-words opacity-70 sm:text-xs"
								>
									{bucket.label}
								</span>
							</div>
						{/each}
					</div>
				{/if}
			</div>
		</section>
	{/if}
</main>
