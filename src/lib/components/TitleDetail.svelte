<script lang="ts">
	import { enhance } from '$app/forms';
	import PosterCard from '#lib/components/PosterCard.svelte';
	import {
		mediaLabel,
		ratingScores,
		titleHref,
		tmdbImage,
		watchStatusLabels,
		watchStatuses,
		type TitleInfo,
		type TitleVideo,
		type WatchStatus
	} from '#lib/media.js';

	let {
		title,
		watchStatus,
		rating,
		message,
		messageOk = false,
		configured,
		unavailable
	}: {
		title: TitleInfo | null;
		watchStatus: WatchStatus | null;
		rating: number | null;
		message?: string | null;
		messageOk?: boolean;
		configured: boolean;
		unavailable: string | null;
	} = $props();

	let posterUrl = $derived(title ? tmdbImage(title.posterPath, 'w342') : null);
	let backdropUrl = $derived(title ? tmdbImage(title.backdropPath, 'w780') : null);
	let showOriginal = $derived(
		Boolean(title?.originalTitle && title.originalTitle.trim() !== title.title.trim())
	);
	let preview = $state<number | null>(null);
	let shownRating = $derived(preview ?? rating);
	let dialog = $state<HTMLDialogElement | null>(null);
	let activeVideo = $state<TitleVideo | null>(null);
	let brokenPortraits = $state<Record<number, true>>({});

	function leaveRating(event: PointerEvent & { currentTarget: HTMLInputElement }) {
		const next = event.relatedTarget;
		if (!(next instanceof Node) || !event.currentTarget.parentElement?.contains(next)) {
			preview = null;
		}
	}

	function countLabel(count: number, singular: string, plural: string) {
		return `${count} ${count === 1 ? singular : plural}`;
	}

	function metaLine(item: TitleInfo) {
		const parts: string[] = [];
		if (item.year) parts.push(item.year);
		if (item.mediaType === 'movie' && item.runtimeMinutes) parts.push(`${item.runtimeMinutes} Min.`);
		if (item.mediaType === 'tv') {
			if (item.seasonCount) parts.push(countLabel(item.seasonCount, 'Staffel', 'Staffeln'));
			if (item.episodeCount) parts.push(countLabel(item.episodeCount, 'Folge', 'Folgen'));
		}
		return parts.join(' · ');
	}

	function seasonTitle(season: TitleInfo['seasons'][number]) {
		if (season.name) return season.name;
		if (season.seasonNumber === 0) return 'Specials';
		return `Staffel ${season.seasonNumber}`;
	}

	function episodeLabel(count: number) {
		return count === 1 ? '1 Folge' : `${count} Folgen`;
	}

	function initials(name: string) {
		return name
			.split(/\s+/)
			.filter(Boolean)
			.slice(0, 2)
			.map((part) => part[0]?.toUpperCase() ?? '')
			.join('');
	}

	function videoLabel(type: string) {
		if (type === 'Trailer' || type === 'Teaser') return type;
		return 'Video';
	}

	function openVideo(video: TitleVideo) {
		activeVideo = video;
		dialog?.showModal();
	}
</script>

<svelte:head>
	<title>{title ? `${title.title} · Shelf` : 'Titel · Shelf'}</title>
</svelte:head>

<main>
	{#if backdropUrl}
		<div class="pointer-events-none relative h-28 overflow-hidden sm:h-40" aria-hidden="true">
			<img class="h-full w-full object-cover opacity-40" src={backdropUrl} alt="" />
			<div class="absolute inset-0 bg-gradient-to-b from-transparent via-base-200/80 to-base-200"></div>
		</div>
	{/if}

	<div class="relative mx-auto grid w-full gap-6 px-4 pt-2 pb-4 sm:px-6 sm:pt-4 lg:px-8">
		{#if !configured}
			<p class="alert alert-info" role="status">
				<span>
					Die Filmdaten sind noch nicht eingerichtet. Trage
					<span class="font-mono font-semibold whitespace-nowrap">TMDB_API_KEY</span>
					in der Datei <span class="font-mono font-semibold whitespace-nowrap">.env</span> ein und starte den
					Server neu.
				</span>
			</p>
		{:else if unavailable}
			<p class="alert alert-error" role="alert"><span>{unavailable}</span></p>
		{:else if title}
			<article class="flex flex-col gap-5 sm:flex-row sm:items-start">
				<div class="mx-auto w-36 shrink-0 overflow-hidden rounded-box bg-base-300 shadow-xl sm:mx-0 sm:w-48 md:w-56">
					{#if posterUrl}
						<img class="aspect-[2/3] w-full object-cover" src={posterUrl} alt="" />
					{:else}
						<div class="grid aspect-[2/3] place-items-center px-3 text-center text-sm opacity-60">Kein Poster</div>
					{/if}
				</div>

				<div class="min-w-0 flex-1">
					<p class="text-sm opacity-70">{metaLine(title) || mediaLabel(title.mediaType)}</p>
					<div class="mt-2 flex flex-wrap items-center gap-2">
						<h1 class="text-2xl font-semibold sm:text-3xl">{title.title}</h1>
						<span class="badge badge-outline">{mediaLabel(title.mediaType)}</span>
					</div>
					{#if showOriginal}
						<p class="mt-1 text-sm opacity-70">{title.originalTitle}</p>
					{/if}
					{#if title.genres.length > 0}
						<ul class="mt-3 flex flex-wrap gap-1">
							{#each title.genres as genre (genre)}
								<li class="badge badge-ghost">{genre}</li>
							{/each}
						</ul>
					{/if}
					{#if title.overview}
						<p class="mt-4 text-sm leading-relaxed sm:text-base">{title.overview}</p>
					{/if}
				</div>
			</article>

			{#if message}
				<p class={['alert', messageOk ? 'alert-success' : 'alert-error']} role={messageOk ? 'status' : 'alert'}>
					<span>{message}</span>
				</p>
			{/if}

			<section class="grid gap-4 md:grid-cols-2">
				<form class="card bg-base-100 shadow-md" method="POST" action="?/status" use:enhance>
					<div class="card-body gap-3">
						<label class="grid gap-1">
							<span class="text-sm font-medium">Watchlist</span>
							<select
								class="select w-full"
								name="status"
								value={watchStatus ?? ''}
								onchange={(event) => event.currentTarget.form?.requestSubmit()}
							>
								<option value="">Nicht auf der Watchlist</option>
								{#each watchStatuses as status (status)}
									<option value={status}>{watchStatusLabels[status]}</option>
								{/each}
							</select>
						</label>
						<noscript>
							<button class="btn btn-primary btn-sm" type="submit">Status speichern</button>
						</noscript>
					</div>
				</form>

				<div class="card bg-base-100 shadow-md">
					<div class="card-body gap-3">
						<span class="text-sm font-medium" id="bewertung">Bewertung</span>
						<form
							method="POST"
							action="?/rating"
							use:enhance
							onchange={(event) => {
								if (event.target instanceof HTMLInputElement && event.target.type === 'radio') {
									event.currentTarget.requestSubmit();
								}
							}}
						>
							<div class="flex flex-wrap items-center gap-3">
								<div
									class={[
										'rating rating-lg rating-half rating-touch',
										preview !== null && 'rating-preview'
									]}
									role="radiogroup"
									aria-labelledby="bewertung"
								>
									<input
										type="radio"
										name="score"
										value=""
										class="rating-hidden"
										aria-label="Bewertung entfernen"
										checked={rating === null}
									/>
									{#each ratingScores as score (score)}
										<input
											type="radio"
											name="score"
											value={score}
											class={[
												'mask mask-star-2 bg-warning',
												score % 2 === 1 ? 'mask-half-1' : 'mask-half-2'
											]}
											aria-label={`${score} von 10`}
											aria-current={preview === score ? 'true' : undefined}
											checked={rating === score}
											onpointerenter={(event) => {
												if (event.pointerType === 'mouse') preview = score;
											}}
											onpointerleave={leaveRating}
											onpointercancel={() => (preview = null)}
										/>
									{/each}
								</div>
								<span class="text-sm opacity-70">
									{shownRating === null ? 'Noch nicht bewertet' : `${shownRating}/10`}
								</span>
							</div>
							<noscript>
								<button class="btn btn-primary btn-sm mt-2" type="submit">Bewertung speichern</button>
							</noscript>
						</form>
						{#if rating !== null}
							<form method="POST" action="?/rating" use:enhance>
								<input type="hidden" name="score" value="" />
								<button class="btn btn-ghost btn-sm w-fit" type="submit">Entfernen</button>
							</form>
						{/if}
					</div>
				</div>
			</section>

			{#if title.seasons.length > 0}
				<section class="grid gap-3">
					<h2 class="text-xl font-semibold">Staffeln</h2>
					<ul class="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
						{#each title.seasons as season (season.seasonNumber)}
							{@const seasonPoster = tmdbImage(season.posterPath, 'w154')}
							<li class="flex items-center gap-3 rounded-box bg-base-100 p-2 shadow-sm">
								<div class="aspect-[2/3] w-12 shrink-0 overflow-hidden rounded-md bg-base-300">
									{#if seasonPoster}
										<img class="h-full w-full object-cover" src={seasonPoster} alt="" loading="lazy" />
									{/if}
								</div>
								<div class="min-w-0">
									<p class="font-medium">{seasonTitle(season)}</p>
									<p class="text-sm opacity-70">
										{#if season.year}{season.year} · {/if}{episodeLabel(season.episodeCount)}
									</p>
								</div>
							</li>
						{/each}
					</ul>
				</section>
			{/if}

			{#if title.cast.length > 0}
				<section class="grid gap-3">
					<h2 class="text-xl font-semibold">Darsteller</h2>
					<ul class="flex gap-3 overflow-x-auto overflow-y-hidden pb-1">
						{#each title.cast as person (person.id)}
							{@const portrait = tmdbImage(person.profilePath, 'w185')}
							<li class="w-24 shrink-0 sm:w-28">
								<div class="aspect-[2/3] overflow-hidden rounded-box bg-base-300">
									{#if portrait && !brokenPortraits[person.id]}
										<img
											class="h-full w-full object-cover"
											src={portrait}
											alt=""
											loading="lazy"
											onerror={() => (brokenPortraits[person.id] = true)}
										/>
									{:else}
										<div class="grid h-full place-items-center text-lg font-semibold opacity-60">
											{initials(person.name)}
										</div>
									{/if}
								</div>
								<p class="mt-2 line-clamp-2 text-sm font-medium leading-tight">{person.name}</p>
								{#if person.character}
									<p class="line-clamp-2 text-xs opacity-70">{person.character}</p>
								{/if}
							</li>
						{/each}
					</ul>
				</section>
			{/if}

			{#if title.videos.length > 0}
				<section class="grid gap-3">
					<h2 class="text-xl font-semibold">Trailer & Videos</h2>
					<ul class="flex gap-3 overflow-x-auto overflow-y-hidden pb-1">
						{#each title.videos as video (video.key)}
							<li class="w-56 shrink-0 sm:w-64">
								<button class="w-full text-left" type="button" onclick={() => openVideo(video)}>
									<div class="relative aspect-video overflow-hidden rounded-box bg-base-300">
										<img
											class="h-full w-full object-cover"
											src={`https://i.ytimg.com/vi/${video.key}/hqdefault.jpg`}
											alt=""
											loading="lazy"
										/>
										<span class="absolute inset-0 grid place-items-center bg-black/25">
											<span
											class="grid size-10 place-items-center rounded-full bg-black/70 text-lg text-white"
											aria-hidden="true">▶</span
										>
										</span>
									</div>
									<p class="mt-2 line-clamp-2 text-sm font-medium leading-tight">{video.name}</p>
									<span class="badge badge-outline badge-sm mt-1">{videoLabel(video.type)}</span>
								</button>
							</li>
						{/each}
					</ul>
				</section>
			{/if}

			{#if title.collection && title.collection.parts.length > 0}
				<section class="grid gap-3">
					<h2 class="text-xl font-semibold">Teil der Sammlung: {title.collection.name}</h2>
					<ul class="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 2xl:grid-cols-8">
						{#each title.collection.parts as part (part.tmdbId)}
							<PosterCard
								href={titleHref(part.mediaType, part.tmdbId)}
								title={part.title}
								year={part.year}
								mediaType={part.mediaType}
								posterUrl={tmdbImage(part.posterPath, 'w342')}
								current={part.tmdbId === title.tmdbId}
							/>
						{/each}
					</ul>
				</section>
			{/if}

			{#if title.similar.length > 0}
				<section class="grid gap-3">
					<h2 class="text-xl font-semibold">
						{title.mediaType === 'movie' ? 'Ähnliche Filme' : 'Ähnliche Serien'}
					</h2>
					<ul class="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 2xl:grid-cols-8">
						{#each title.similar as item (item.tmdbId)}
							<PosterCard
								href={titleHref(item.mediaType, item.tmdbId)}
								title={item.title}
								year={item.year}
								mediaType={item.mediaType}
								posterUrl={tmdbImage(item.posterPath, 'w342')}
							/>
						{/each}
					</ul>
				</section>
			{/if}

			<dialog
				class="modal"
				bind:this={dialog}
				onclose={() => (activeVideo = null)}
				aria-labelledby="video-title"
			>
				<div class="modal-box max-w-3xl">
					{#if activeVideo}
						<h3 class="text-lg font-semibold" id="video-title">{activeVideo.name}</h3>
						<div class="mt-3 aspect-video overflow-hidden rounded-box bg-black">
							<iframe
								class="h-full w-full"
								src={`https://www.youtube-nocookie.com/embed/${activeVideo.key}?autoplay=1`}
								title={activeVideo.name}
								allow="autoplay; encrypted-media; picture-in-picture"
								allowfullscreen
							></iframe>
						</div>
						<div class="modal-action">
							<a
								class="btn btn-ghost"
								href={`https://www.youtube.com/watch?v=${activeVideo.key}`}
								target="_blank"
								rel="noreferrer"
							>
								Auf YouTube öffnen
							</a>
							<button class="btn" type="button" onclick={() => dialog?.close()}>Schließen</button>
						</div>
					{/if}
				</div>
				<form method="dialog" class="modal-backdrop">
					<button type="submit">Schließen</button>
				</form>
			</dialog>
		{/if}
	</div>
</main>

<style>
	.rating-touch {
		--size: 3rem;
	}

	.rating-touch .rating-hidden {
		width: 0.5rem;
	}

	.rating-preview > :checked,
	.rating-preview > :has(~ :checked) {
		opacity: 0.2;
	}

	.rating-preview > [aria-current='true'],
	.rating-preview > :has(~ [aria-current='true']) {
		opacity: 1;
	}
</style>
