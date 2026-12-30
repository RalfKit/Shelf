<script lang="ts">
	import DateModeFields from '#lib/components/DateModeFields.svelte';
	import WatchDateModal from '#lib/components/WatchDateModal.svelte';
	import WatchHistoryModal from '#lib/components/WatchHistoryModal.svelte';
	import { fetchSeasonEpisodes, logEpisodesWatched } from '#lib/episodes.remote.js';
	import { getTitleWatchState } from '#lib/history.remote.js';
	import {
		episodeHasAired,
		tmdbImage,
		type DateChoice,
		type ManualStatus,
		type SeasonInfo,
		type WatchStatus
	} from '#lib/media.js';

	type Episode = {
		episodeNumber: number;
		name: string;
		overview: string | null;
		airDate: string | null;
		runtimeMinutes: number | null;
		stillPath: string | null;
	};

	let {
		tmdbId,
		seasons,
		seasonWatched,
		episodeWatched,
		onStatus
	}: {
		tmdbId: number;
		seasons: SeasonInfo[];
		seasonWatched: Record<number, number>;
		episodeWatched: Record<string, number>;
		onStatus?: (status: {
			watchStatus: WatchStatus | null;
			manualStatus: ManualStatus | null;
			listed: boolean;
		}) => void;
	} = $props();

	let openSeasons = $state<Record<number, true>>({});
	let episodesBySeason = $state<Record<number, Episode[]>>({});
	let loadingSeasons = $state<Record<number, true>>({});
	let seasonWatchedState = $state<Record<number, number>>({});
	let episodeWatchedState = $state<Record<string, number>>({});
	let busy = $state(false);
	let errorMessage = $state<string | null>(null);
	let gap = $state<{ seasonNumber: number; episodeNumber: number; prior: number } | null>(null);
	let gapOpen = $state(false);
	let history = $state<{ seasonNumber: number; episodeNumber: number; name: string } | null>(null);
	let gapChoice = $state<DateChoice>({ mode: 'now' });
	let seasonDate = $state<number | null>(null);

	let orderedSeasons = $derived([...seasons].sort((a, b) => a.seasonNumber - b.seasonNumber));

	function seasonTitle(season: SeasonInfo) {
		if (season.seasonNumber === 0) return 'Specials';
		if (season.name) return season.name;
		return `Staffel ${season.seasonNumber}`;
	}

	function episodeKey(seasonNumber: number, episodeNumber: number) {
		return `${seasonNumber}-${episodeNumber}`;
	}

	function watchedCount(seasonNumber: number, episodeNumber: number) {
		const key = episodeKey(seasonNumber, episodeNumber);
		return episodeWatchedState[key] ?? episodeWatched[key] ?? 0;
	}

	function seasonProgress(season: SeasonInfo) {
		return seasonWatchedState[season.seasonNumber] ?? seasonWatched[season.seasonNumber] ?? 0;
	}

	function airedCount(season: SeasonInfo) {
		const loaded = episodesBySeason[season.seasonNumber];
		if (loaded) return loaded.filter((episode) => episodeHasAired(episode.airDate)).length;
		return season.airedEpisodeCount ?? season.episodeCount;
	}

	function airedWatched(season: SeasonInfo) {
		const loaded = episodesBySeason[season.seasonNumber];
		if (!loaded) return Math.min(seasonProgress(season), airedCount(season));
		return loaded.filter(
			(episode) =>
				episodeHasAired(episode.airDate) &&
				watchedCount(season.seasonNumber, episode.episodeNumber) > 0
		).length;
	}

	function formatAirDate(value: string | null) {
		if (!value) return null;
		const date = new Date(`${value}T00:00:00`);
		if (Number.isNaN(date.getTime())) return value;
		return new Intl.DateTimeFormat('de-DE', { dateStyle: 'medium' }).format(date);
	}

	function messageOf(cause: unknown) {
		if (cause && typeof cause === 'object' && 'body' in cause) {
			const body = cause.body;
			if (
				body &&
				typeof body === 'object' &&
				'message' in body &&
				typeof body.message === 'string'
			) {
				return body.message;
			}
		}
		if (cause instanceof Error && cause.message) return cause.message;
		return 'Die Folgen konnten nicht aktualisiert werden.';
	}

	function priorUnwatched(seasonNumber: number, episodeNumber: number) {
		let count = 0;
		for (const season of seasons) {
			if (season.seasonNumber < 1 || season.seasonNumber > seasonNumber) continue;
			if (season.seasonNumber < seasonNumber) {
				count += Math.max(0, airedCount(season) - airedWatched(season));
				continue;
			}
			const episodes = episodesBySeason[seasonNumber] ?? [];
			count += episodes.filter(
				(episode) =>
					episode.episodeNumber < episodeNumber &&
					episodeHasAired(episode.airDate) &&
					watchedCount(seasonNumber, episode.episodeNumber) === 0
			).length;
		}
		return count;
	}

	function seasonOpen(seasonNumber: number) {
		return Boolean(openSeasons[seasonNumber]);
	}

	async function toggleSeason(seasonNumber: number) {
		if (openSeasons[seasonNumber]) {
			const next = { ...openSeasons };
			delete next[seasonNumber];
			openSeasons = next;
			return;
		}
		openSeasons = { ...openSeasons, [seasonNumber]: true };
		if (episodesBySeason[seasonNumber] || loadingSeasons[seasonNumber]) return;
		loadingSeasons = { ...loadingSeasons, [seasonNumber]: true };
		errorMessage = null;
		try {
			const result = await fetchSeasonEpisodes({ tmdbId, seasonNumber });
			episodesBySeason[seasonNumber] = result.episodes;
		} catch (cause) {
			errorMessage = messageOf(cause);
		} finally {
			const next = { ...loadingSeasons };
			delete next[seasonNumber];
			loadingSeasons = next;
		}
	}

	function bumpCounts(seasonNumber: number, episodeNumbers: number[]) {
		const nextEpisodes = { ...episodeWatchedState };
		let addedDistinct = 0;
		for (const episodeNumber of episodeNumbers) {
			const key = episodeKey(seasonNumber, episodeNumber);
			const current = nextEpisodes[key] ?? episodeWatched[key] ?? 0;
			if (current === 0) addedDistinct += 1;
			nextEpisodes[key] = current + 1;
		}
		episodeWatchedState = nextEpisodes;
		seasonWatchedState = {
			...seasonWatchedState,
			[seasonNumber]:
				(seasonWatchedState[seasonNumber] ?? seasonWatched[seasonNumber] ?? 0) + addedDistinct
		};
	}

	async function logEpisode(
		seasonNumber: number,
		episodeNumber: number,
		includePrior: boolean,
		choice: DateChoice = { mode: 'now' }
	) {
		if (busy) return;
		busy = true;
		errorMessage = null;
		try {
			const result = await logEpisodesWatched({
				tmdbId,
				seasonNumber,
				episodeNumber,
				includePrior,
				...choice
			});
			onStatus?.(result);
			if (includePrior) {
				for (const season of seasons) {
					if (season.seasonNumber < 1 || season.seasonNumber > seasonNumber) continue;
					const episodes = episodesBySeason[season.seasonNumber];
					if (!episodes) {
						const loaded = await fetchSeasonEpisodes({ tmdbId, seasonNumber: season.seasonNumber });
						episodesBySeason[season.seasonNumber] = loaded.episodes;
					}
					const list = episodesBySeason[season.seasonNumber] ?? [];
					const marked = list
						.filter(
							(episode) =>
								episodeHasAired(episode.airDate) &&
								(season.seasonNumber < seasonNumber ? true : episode.episodeNumber <= episodeNumber)
						)
						.map((episode) => episode.episodeNumber);
					bumpCounts(
						season.seasonNumber,
						marked.filter((number) => watchedCount(season.seasonNumber, number) === 0)
					);
				}
			} else {
				bumpCounts(seasonNumber, [episodeNumber]);
			}
			gap = null;
			gapOpen = false;
		} catch (cause) {
			errorMessage = messageOf(cause);
		} finally {
			busy = false;
		}
	}

	function onWatchClick(seasonNumber: number, episodeNumber: number) {
		if (watchedCount(seasonNumber, episodeNumber) > 0) return;
		if (seasonNumber >= 1) {
			const prior = priorUnwatched(seasonNumber, episodeNumber);
			if (prior > 0) {
				gap = { seasonNumber, episodeNumber, prior };
				gapChoice = { mode: 'now' };
				gapOpen = true;
				return;
			}
		}
		void logEpisode(seasonNumber, episodeNumber, false);
	}

	async function refreshSeason(seasonNumber: number) {
		if (!episodesBySeason[seasonNumber]) {
			const loaded = await fetchSeasonEpisodes({ tmdbId, seasonNumber });
			episodesBySeason[seasonNumber] = loaded.episodes;
		}
		const episodes = episodesBySeason[seasonNumber] ?? [];
		const aired = episodes.filter((episode) => episodeHasAired(episode.airDate));
		const unwatched = aired
			.filter((episode) => watchedCount(seasonNumber, episode.episodeNumber) === 0)
			.map((episode) => episode.episodeNumber);
		bumpCounts(
			seasonNumber,
			unwatched.length > 0 ? unwatched : aired.map((episode) => episode.episodeNumber)
		);
	}

	function syncGapDialog(node: HTMLDialogElement) {
		if (gapOpen && !node.open) node.showModal();
		else if (!gapOpen && node.open) node.close();
	}

	async function onHistoryChanged(
		count: number,
		status?: {
			watchStatus: WatchStatus | null;
			manualStatus: ManualStatus | null;
			listed: boolean;
		}
	) {
		if (!history) return;
		const key = episodeKey(history.seasonNumber, history.episodeNumber);
		const previous = episodeWatchedState[key] ?? episodeWatched[key] ?? 0;
		episodeWatchedState = { ...episodeWatchedState, [key]: count };
		const seasonNumber = history.seasonNumber;
		let distinct = seasonWatchedState[seasonNumber] ?? seasonWatched[seasonNumber] ?? 0;
		if (previous === 0 && count > 0) distinct += 1;
		if (previous > 0 && count === 0) distinct = Math.max(0, distinct - 1);
		seasonWatchedState = { ...seasonWatchedState, [seasonNumber]: distinct };
		if (status) {
			onStatus?.(status);
			return;
		}
		const next = await getTitleWatchState({ mediaType: 'tv', tmdbId });
		onStatus?.({
			watchStatus: next.watchStatus,
			manualStatus: next.manualStatus,
			listed: next.listed
		});
	}
</script>

<section class="grid min-w-0 gap-3">
	<div class="divider divider-start text-lg font-semibold">
		<h2>Staffeln</h2>
	</div>
	{#if errorMessage}
		<p class="alert alert-error" role="alert"><span>{errorMessage}</span></p>
	{/if}
	<ul class="grid gap-2">
		{#each orderedSeasons as season (season.seasonNumber)}
			{const watched = $derived(airedWatched(season))}
			{const aired = $derived(airedCount(season))}
			<li class="rounded-box bg-base-100 shadow-sm">
				<div class="flex flex-col gap-2 p-3 sm:flex-row sm:items-center">
					<button
						class="flex min-w-0 flex-1 flex-col gap-2 text-left sm:flex-row sm:items-center sm:gap-3"
						type="button"
						aria-expanded={seasonOpen(season.seasonNumber)}
						onclick={() => toggleSeason(season.seasonNumber)}
					>
						<div class="flex min-w-0 flex-1 items-start gap-2 sm:items-center">
							<span
								class={[
									'mt-0.5 grid size-6 shrink-0 place-items-center rounded-md text-base-content/70 transition-transform sm:mt-0',
									seasonOpen(season.seasonNumber) && 'rotate-90'
								]}
								aria-hidden="true"
							>
								<svg
									xmlns="http://www.w3.org/2000/svg"
									viewBox="0 0 24 24"
									class="size-5"
									fill="none"
									stroke="currentColor"
									stroke-width="2.2"
									stroke-linecap="round"
									stroke-linejoin="round"
								>
									<path d="m9 6 6 6-6 6" />
								</svg>
							</span>
							<div class="min-w-0 flex-1">
								<p class="font-medium wrap-break-word">{seasonTitle(season)}</p>
								<p class="text-sm opacity-70">
									{season.episodeCount === 1 ? '1 Folge' : `${season.episodeCount} Folgen`}
								</p>
							</div>
						</div>
						<div class="flex min-w-0 items-center gap-2">
							<div class="min-w-0 flex-1 sm:w-28 sm:flex-none">
								<progress
									class="progress w-full progress-primary"
									value={watched}
									max={Math.max(aired, 1)}
								></progress>
							</div>
							<span class="shrink-0 text-sm opacity-70">
								{watched} / {aired} gesehen
							</span>
						</div>
					</button>
					<button
						class="btn w-full btn-outline btn-sm sm:w-auto"
						type="button"
						disabled={busy}
						onclick={(event) => {
							event.stopPropagation();
							seasonDate = season.seasonNumber;
						}}
					>
						Staffel gesehen
					</button>
				</div>
				{#if seasonOpen(season.seasonNumber)}
					<div class="border-t border-base-300 px-3 py-2">
						{#if loadingSeasons[season.seasonNumber]}
							<div class="grid place-items-center py-6">
								<span class="loading loading-md loading-spinner"></span>
							</div>
						{:else}
							<ul class="grid gap-2">
								{#each episodesBySeason[season.seasonNumber] ?? [] as episode (episode.episodeNumber)}
									{const count = $derived(watchedCount(season.seasonNumber, episode.episodeNumber))}
									{const still = $derived(tmdbImage(episode.stillPath, 'w300'))}
									<li
										class="flex min-w-0 flex-col gap-2 overflow-x-hidden rounded-box bg-base-200 p-2 sm:flex-row sm:gap-3"
									>
										<div
											class="aspect-video w-full overflow-hidden rounded-lg bg-base-300 sm:order-2 sm:w-36 sm:shrink-0 sm:rounded-md"
										>
											{#if still}
												<img
													class="h-full w-full object-cover"
													src={still}
													alt=""
													loading="lazy"
													draggable="false"
												/>
											{/if}
										</div>
										<div class="flex min-w-0 items-start gap-2 sm:contents">
											<button
												class={[
													'btn mt-1 btn-circle shrink-0 btn-sm sm:order-1',
													count > 0 ? 'btn-success' : 'btn-outline'
												]}
												type="button"
												aria-label={count > 0
													? `${episode.name} bereits gesehen`
													: `${episode.name} als gesehen markieren`}
												disabled={busy || count > 0}
												onclick={() => onWatchClick(season.seasonNumber, episode.episodeNumber)}
											>
												{#if count > 0}
													<svg
														xmlns="http://www.w3.org/2000/svg"
														viewBox="0 0 24 24"
														class="size-4"
														fill="none"
														stroke="currentColor"
														stroke-width="2.4"
														stroke-linecap="round"
														stroke-linejoin="round"
														aria-hidden="true"
													>
														<path d="M5 12.5 9.5 17 19 7" />
													</svg>
												{/if}
											</button>
											<div class="min-w-0 flex-1 sm:order-3">
												<p class="font-medium wrap-break-word">
													E{String(episode.episodeNumber).padStart(2, '0')} · {episode.name}
												</p>
												<p class="text-sm opacity-70">
													{[
														formatAirDate(episode.airDate),
														episode.runtimeMinutes ? `${episode.runtimeMinutes} Min.` : null
													]
														.filter(Boolean)
														.join(' · ')}
												</p>
												{#if episode.overview}
													<p class="mt-1 line-clamp-3 text-sm opacity-80 sm:line-clamp-2">
														{episode.overview}
													</p>
												{/if}
											</div>
											<button
												class="btn shrink-0 gap-1 btn-ghost btn-sm sm:order-4"
												type="button"
												aria-label={`Verlauf für ${episode.name}`}
												onclick={() =>
													(history = {
														seasonNumber: season.seasonNumber,
														episodeNumber: episode.episodeNumber,
														name: episode.name
													})}
											>
												<svg
													xmlns="http://www.w3.org/2000/svg"
													viewBox="0 0 24 24"
													class="size-4"
													fill="none"
													stroke="currentColor"
													stroke-width="2"
													stroke-linecap="round"
													aria-hidden="true"
												>
													<circle cx="12" cy="12" r="8" />
													<path d="M12 8v4l3 2" />
												</svg>
												{#if count > 0}<span>{count}×</span>{/if}
											</button>
										</div>
									</li>
								{/each}
							</ul>
						{/if}
					</div>
				{/if}
			</li>
		{/each}
	</ul>
</section>

<dialog class="modal" {@attach syncGapDialog} onclose={() => (gapOpen = false)}>
	<div class="modal-box max-w-full overflow-x-hidden p-4 sm:max-w-md">
		<h3 class="text-lg font-semibold">Davor auch gesehen?</h3>
		{#if gap}
			<p class="mt-2 text-sm wrap-break-word">
				Davor gibt es noch {gap.prior} ungesehene Folgen (inkl. vorheriger Staffeln). Auch als gesehen
				markieren?
			</p>
			<div class="mt-3 max-w-full min-w-0 overflow-x-hidden">
				<DateModeFields mediaType="tv" {tmdbId} bind:choice={gapChoice} />
			</div>
		{/if}
		<div class="modal-action flex-wrap">
			<button class="btn btn-ghost" type="button" onclick={() => (gapOpen = false)}>
				Abbrechen
			</button>
			<button
				class="btn btn-outline whitespace-normal"
				type="button"
				disabled={busy || !gap}
				onclick={() => gap && logEpisode(gap.seasonNumber, gap.episodeNumber, false, gapChoice)}
			>
				Nur diese Folge
			</button>
			<button
				class="btn whitespace-normal btn-primary"
				type="button"
				disabled={busy || !gap}
				onclick={() => gap && logEpisode(gap.seasonNumber, gap.episodeNumber, true, gapChoice)}
			>
				{#if gap}Alle {gap.prior} + diese Folge markieren{/if}
			</button>
		</div>
	</div>
	<form method="dialog" class="modal-backdrop">
		<button type="submit">schließen</button>
	</form>
</dialog>

{#if seasonDate !== null}
	<WatchDateModal
		open={true}
		heading="Staffel gesehen"
		mediaType="tv"
		{tmdbId}
		seasonNumber={seasonDate}
		markSeasonWatched={true}
		onClose={() => (seasonDate = null)}
		onLogged={async (result) => {
			if (result)
				onStatus?.({
					watchStatus: result.watchStatus ?? null,
					manualStatus: result.manualStatus ?? null,
					listed: result.listed ?? false
				});
			if (seasonDate !== null) await refreshSeason(seasonDate);
		}}
	/>
{/if}

{#if history}
	<WatchHistoryModal
		open={true}
		heading={`S${String(history.seasonNumber).padStart(2, '0')}E${String(history.episodeNumber).padStart(2, '0')} · ${history.name}`}
		mediaType="tv"
		{tmdbId}
		seasonNumber={history.seasonNumber}
		episodeNumber={history.episodeNumber}
		onClose={() => (history = null)}
		onChanged={onHistoryChanged}
	/>
{/if}
