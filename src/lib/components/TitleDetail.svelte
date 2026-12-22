<script lang="ts">
  import { enhance } from "$app/forms";
  import PosterCard from "#lib/components/PosterCard.svelte";
  import SeasonAccordion from "#lib/components/SeasonAccordion.svelte";
  import WatchDateModal from "#lib/components/WatchDateModal.svelte";
  import WatchHistoryModal from "#lib/components/WatchHistoryModal.svelte";
  import WatchlistToggle from "#lib/components/WatchlistToggle.svelte";
  import { getMovieWatchState, markMovieWatched } from "#lib/history.remote.js";
  import { setWatchOverride } from "#lib/status.remote.js";
  import { addSeriesToSonarr } from "#lib/sonarr.remote.js";
  import { addMovieToRadarr } from "#lib/radarr.remote.js";
  import { toggleWatchlist } from "#lib/watchlist.remote.js";
  import {
    mediaLabel,
    ratingScores,
    titleHref,
    tmdbImage,
    watchStatusLabels,
    type ManualStatus,
    type RelatedTitle,
    type TitleInfo,
    type WatchStatus,
  } from "#lib/media.js";

  let {
    title,
    watchStatus,
    rating,
    listed = {},
    message,
    messageOk = false,
    configured,
    unavailable,
    watchCount = 0,
    lastWatchedAt = null,
    seasonWatched = {},
    episodeWatched = {},
    listedOnWatchlist = false,
    manualStatus = null,
    jellyfinHref = null,
    sonarr = null,
    radarr = null,
  }: {
    title: TitleInfo | null;
    watchStatus: WatchStatus | null;
    rating: number | null;
    listed?: Record<string, WatchStatus>;
    message?: string | null;
    messageOk?: boolean;
    configured: boolean;
    unavailable: string | null;
    watchCount?: number;
    lastWatchedAt?: string | null;
    seasonWatched?: Record<number, number>;
    episodeWatched?: Record<string, number>;
    listedOnWatchlist?: boolean;
    manualStatus?: ManualStatus | null;
    jellyfinHref?: string | null;
    sonarr?: {
      configured: boolean;
      canAdd: boolean;
      href: string | null;
      monitored: boolean | null;
      episodeFileCount: number | null;
      episodeCount: number | null;
    } | null;
    radarr?: {
      configured: boolean;
      canAdd: boolean;
      href: string | null;
      monitored: boolean | null;
      hasFile: boolean | null;
    } | null;
  } = $props();

  let addedSonarr = $state<typeof sonarr>(null);
  let sonarrState = $derived(addedSonarr ?? sonarr);
  let sonarrPending = $state(false);
  let sonarrMessage = $state<string | null>(null);
  let sonarrMessageOk = $state(false);

  async function addToSonarr() {
    if (!title || sonarrPending) return;
    sonarrPending = true;
    try {
      const result = await addSeriesToSonarr({ tmdbId: title.tmdbId });
      addedSonarr = result;
      sonarrMessage = "message" in result && result.message ? result.message : "Die Serie wurde zu Sonarr hinzugefügt.";
      sonarrMessageOk = true;
    } catch (cause) {
      sonarrMessage =
        cause instanceof Error && cause.message
          ? cause.message
          : "Die Serie konnte nicht zu Sonarr hinzugefügt werden.";
      sonarrMessageOk = false;
    } finally {
      sonarrPending = false;
    }
  }

  let addedRadarr = $state<typeof radarr>(null);
  let radarrState = $derived(addedRadarr ?? radarr);
  let radarrPending = $state(false);
  let radarrMessage = $state<string | null>(null);
  let radarrMessageOk = $state(false);

  async function addToRadarr() {
    if (!title || radarrPending) return;
    radarrPending = true;
    try {
      const result = await addMovieToRadarr({ tmdbId: title.tmdbId });
      addedRadarr = result;
      radarrMessage = "message" in result && result.message ? result.message : "Der Film wurde zu Radarr hinzugefügt.";
      radarrMessageOk = true;
    } catch (cause) {
      radarrMessage =
        cause instanceof Error && cause.message
          ? cause.message
          : "Der Film konnte nicht zu Radarr hinzugefügt werden.";
      radarrMessageOk = false;
    } finally {
      radarrPending = false;
    }
  }

  let radarrBadge = $derived.by(() => {
    if (!radarrState?.href) return null;
    if (radarrState.monitored) {
      return radarrState.hasFile
        ? { label: "Überwacht · Vorhanden", tip: "Der Film ist in Radarr vorhanden." }
        : { label: "Überwacht · Fehlt", tip: "Der Film wird überwacht, die Datei fehlt in Radarr." };
    }
    return radarrState.hasFile
      ? { label: "Nicht überwacht", tip: "Der Film ist in Radarr vorhanden, wird aber nicht überwacht." }
      : { label: "Nicht überwacht", tip: "Der Film fehlt in Radarr und wird nicht überwacht." };
  });

  let posterUrl = $derived(title ? tmdbImage(title.posterPath, "w342") : null);
  let backdropUrl = $derived(
    title ? tmdbImage(title.backdropPath, "w780") : null,
  );
  let showOriginal = $derived(
    Boolean(
      title?.originalTitle && title.originalTitle.trim() !== title.title.trim(),
    ),
  );
  let preview = $state<number | null>(null);
  let shownRating = $derived(preview ?? rating);
  let brokenPortraits = $state<Record<number, true>>({});
  let listedOverride = $state<Record<string, boolean>>({});
  let toggleError = $state<string | null>(null);
  let seenOverride = $state<{ tmdbId: number; count: number; lastWatchedAt: string | null } | null>(
    null,
  );
  let seenCount = $derived(
    title && seenOverride?.tmdbId === title.tmdbId ? seenOverride.count : watchCount,
  );
  let seenAt = $derived(
    title && seenOverride?.tmdbId === title.tmdbId ? seenOverride.lastWatchedAt : lastWatchedAt,
  );
  let markingSeen = $state(false);
  let movieHistoryOpen = $state(false);
  let movieDateOpen = $state(false);
  let statusOverride = $state<WatchStatus | null | undefined>(undefined);
  let manualOverride = $state<ManualStatus | null | undefined>(undefined);
  let listedOverrideLocal = $state<boolean | undefined>(undefined);
  let statusBusy = $state(false);
  let shownStatus = $derived(statusOverride === undefined ? watchStatus : statusOverride);
  let shownManual = $derived(manualOverride === undefined ? manualStatus : manualOverride);
  let shownListed = $derived(listedOverrideLocal === undefined ? listedOnWatchlist : listedOverrideLocal);

  function formatWatchedAt(value: string) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "Datum unbekannt";
    return new Intl.DateTimeFormat("de-DE", {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(date);
  }

  async function markSeen() {
    if (!title || title.mediaType !== "movie" || markingSeen) return;
    markingSeen = true;
    try {
      const result = await markMovieWatched({ tmdbId: title.tmdbId });
      seenOverride = {
        tmdbId: title.tmdbId,
        count: result.count,
        lastWatchedAt: result.lastWatchedAt,
      };
      statusOverride = result.watchStatus;
      manualOverride = result.manualStatus;
      listedOverrideLocal = result.listed;
      toggleError = null;
    } catch (cause) {
      toggleError =
        cause instanceof Error && cause.message
          ? cause.message
          : "Der Film konnte nicht als gesehen markiert werden.";
    } finally {
      markingSeen = false;
    }
  }

  async function toggleListed() {
    if (!title || statusBusy) return;
    statusBusy = true;
    try {
      const result = await toggleWatchlist({
        mediaType: title.mediaType,
        tmdbId: title.tmdbId,
      });
      listedOverrideLocal = result.listed;
      if (result.listed) {
        statusOverride = shownStatus ?? "planned";
      } else {
        statusOverride = null;
        manualOverride = null;
      }
      toggleError = null;
    } catch (cause) {
      toggleError =
        cause instanceof Error && cause.message
          ? cause.message
          : "Die Merkliste konnte nicht aktualisiert werden.";
    } finally {
      statusBusy = false;
    }
  }

  async function applyOverride(next: ManualStatus | null) {
    if (!title || statusBusy) return;
    statusBusy = true;
    try {
      const result = await setWatchOverride({
        mediaType: title.mediaType,
        tmdbId: title.tmdbId,
        manualStatus: next,
      });
      statusOverride = result.watchStatus;
      manualOverride = result.manualStatus;
      listedOverrideLocal = result.listed;
      toggleError = null;
    } catch (cause) {
      toggleError =
        cause instanceof Error && cause.message
          ? cause.message
          : "Der Status konnte nicht gespeichert werden.";
    } finally {
      statusBusy = false;
    }
  }

  function leaveRating(
    event: PointerEvent & { currentTarget: HTMLInputElement },
  ) {
    const next = event.relatedTarget;
    if (
      !(next instanceof Node) ||
      !event.currentTarget.parentElement?.contains(next)
    ) {
      preview = null;
    }
  }

  function countLabel(count: number, singular: string, plural: string) {
    return `${count} ${count === 1 ? singular : plural}`;
  }

  function metaLine(item: TitleInfo) {
    const parts: string[] = [];
    if (item.year) parts.push(item.year);
    if (item.mediaType === "movie" && item.runtimeMinutes)
      parts.push(`${item.runtimeMinutes} Min.`);
    if (item.mediaType === "tv") {
      if (item.seasonCount)
        parts.push(countLabel(item.seasonCount, "Staffel", "Staffeln"));
      if (item.episodeCount)
        parts.push(countLabel(item.episodeCount, "Folge", "Folgen"));
    }
    return parts.join(" · ");
  }

  function initials(name: string) {
    return name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? "")
      .join("");
  }

  function videoLabel(type: string) {
    if (type === "Trailer" || type === "Teaser") return type;
    return "Video";
  }

  function relatedKey(item: RelatedTitle) {
    return `${item.mediaType}-${item.tmdbId}`;
  }

  function isListed(item: RelatedTitle) {
    const key = relatedKey(item);
    if (key in listedOverride) return listedOverride[key];
    if (
      title &&
      item.mediaType === title.mediaType &&
      item.tmdbId === title.tmdbId
    ) {
      return watchStatus !== null;
    }
    return Boolean(listed[key]);
  }
</script>

<svelte:head>
  <title>{title ? `${title.title} · Shelf` : "Titel · Shelf"}</title>
</svelte:head>

{#snippet watchToggle(item: RelatedTitle, id: string)}
  <WatchlistToggle
    mediaType={item.mediaType}
    tmdbId={item.tmdbId}
    title={item.title}
    listed={isListed(item)}
    fallbackAction={isListed(item) ? "?/remove" : "?/add"}
    onToggled={(next) => {
      listedOverride[id] = next;
      toggleError = null;
    }}
    onError={(message) => (toggleError = message)}
  />
{/snippet}

<main>
  {#if !configured}
    <div class="mx-auto w-full px-4 py-4 sm:px-6 lg:px-8">
      <p class="alert alert-info" role="status">
        <span>
          Die Filmdaten sind noch nicht eingerichtet. Trage
          <span class="font-mono font-semibold whitespace-nowrap">
            TMDB_API_KEY
          </span>
          in der Datei
          <span class="font-mono font-semibold whitespace-nowrap">.env</span> ein
          und starte den Server neu.
        </span>
      </p>
    </div>
  {:else if unavailable}
    <div class="mx-auto w-full px-4 py-4 sm:px-6 lg:px-8">
      <p class="alert alert-error" role="alert"><span>{unavailable}</span></p>
    </div>
  {:else if title}
    <section class="relative isolate overflow-hidden">
      {#if backdropUrl}
        <img
          class="absolute inset-0 -z-10 h-full w-full object-cover object-center"
          src={backdropUrl}
          alt=""
        />
        <div class="absolute inset-0 -z-10 bg-base-200/40"></div>
        <div
          class="absolute inset-0 -z-10 bg-linear-to-r from-base-200/60 via-base-200/25 to-base-200/45"
        ></div>
        <div
          class="absolute inset-x-0 top-0 -z-10 h-20 bg-linear-to-b from-base-200/70 to-transparent"
        ></div>
        <div
          class="absolute inset-x-0 bottom-0 -z-10 h-36 bg-linear-to-t from-base-200 to-transparent"
        ></div>
      {/if}

      <div
        class="relative mx-auto grid w-full gap-6 px-4 py-6 sm:px-6 sm:py-8 lg:px-8"
      >
        <article class="flex flex-col gap-5 sm:flex-row sm:items-start">
          <div
            class="mx-auto w-36 shrink-0 overflow-hidden rounded-box bg-base-300 shadow-xl sm:mx-0 sm:w-48 md:w-56"
          >
            {#if posterUrl}
              <img
                class="aspect-2/3 w-full object-cover"
                src={posterUrl}
                alt=""
              />
            {:else}
              <div
                class="grid aspect-2/3 place-items-center px-3 text-center text-sm opacity-60"
              >
                Kein Poster
              </div>
            {/if}
          </div>

          <div class="min-w-0 flex-1">
            <p class="text-sm opacity-70">
              {metaLine(title) || mediaLabel(title.mediaType)}
            </p>
            <div class="mt-2 flex flex-wrap items-center gap-2">
              <h1 class="text-2xl font-semibold sm:text-3xl">{title.title}</h1>
              <span class="badge badge-outline">
                {mediaLabel(title.mediaType)}
              </span>
              {#if jellyfinHref}
                <a
                  class="btn btn-outline btn-sm gap-1"
                  href={jellyfinHref}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  In deiner Bibliothek (Jellyfin)
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    viewBox="0 0 24 24"
                    class="size-4"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M14 5h5v5" />
                    <path d="M10 14 19 5" />
                    <path d="M19 13v6H5V5h6" />
                  </svg>
                </a>
              {/if}
              {#if sonarrState?.href}
                <a
                  class="btn btn-outline btn-sm gap-1"
                  href={sonarrState.href}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  In Sonarr öffnen
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    viewBox="0 0 24 24"
                    class="size-4"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M14 5h5v5" />
                    <path d="M10 14 19 5" />
                    <path d="M19 13v6H5V5h6" />
                  </svg>
                </a>
                {#if sonarrState.episodeCount !== null}
                  <span
                    class="tooltip text-sm opacity-70"
                    data-tip={`${sonarrState.episodeFileCount ?? 0} von ${sonarrState.episodeCount} Episoden in Sonarr vorhanden`}
                  >
                    {sonarrState.monitored ? "Überwacht" : "Nicht überwacht"}
                    · {sonarrState.episodeFileCount ?? 0}/{sonarrState.episodeCount}
                  </span>
                {:else}
                  <span class="text-sm opacity-70">
                    {sonarrState.monitored ? "Überwacht" : "Nicht überwacht"}
                  </span>
                {/if}
              {:else if sonarrState?.canAdd}
                <button
                  class="btn btn-outline btn-sm"
                  type="button"
                  disabled={sonarrPending}
                  aria-busy={sonarrPending || undefined}
                  onclick={() => addToSonarr()}
                >
                  {#if sonarrPending}
                    <span class="loading loading-spinner loading-sm"></span>
                  {/if}
                  Zu Sonarr hinzufügen
                </button>
              {/if}
              {#if radarrState?.href}
                <a
                  class="btn btn-outline btn-sm gap-1"
                  href={radarrState.href}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  In Radarr öffnen
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    viewBox="0 0 24 24"
                    class="size-4"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M14 5h5v5" />
                    <path d="M10 14 19 5" />
                    <path d="M19 13v6H5V5h6" />
                  </svg>
                </a>
                {#if radarrBadge}
                  <span class="tooltip text-sm opacity-70" data-tip={radarrBadge.tip}>
                    {radarrBadge.label}
                  </span>
                {/if}
              {:else if radarrState?.canAdd}
                <button
                  class="btn btn-outline btn-sm"
                  type="button"
                  disabled={radarrPending}
                  aria-busy={radarrPending || undefined}
                  onclick={() => addToRadarr()}
                >
                  {#if radarrPending}
                    <span class="loading loading-spinner loading-sm"></span>
                  {/if}
                  Zu Radarr hinzufügen
                </button>
              {/if}
              <a
                class="btn btn-outline btn-sm gap-1"
                href={`https://www.themoviedb.org/${title.mediaType}/${title.tmdbId}`}
                target="_blank"
                rel="noopener noreferrer"
              >
                Auf TMDB ansehen
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  viewBox="0 0 24 24"
                  class="size-4"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  aria-hidden="true"
                >
                  <path d="M14 5h5v5" />
                  <path d="M10 14 19 5" />
                  <path d="M19 13v6H5V5h6" />
                </svg>
              </a>
            </div>
            {#if sonarrMessage}
              <p class={sonarrMessageOk ? "mt-2 text-sm text-success" : "mt-2 text-sm text-error"} role="status">
                {sonarrMessage}
              </p>
            {/if}
            {#if radarrMessage}
              <p class={radarrMessageOk ? "mt-2 text-sm text-success" : "mt-2 text-sm text-error"} role="status">
                {radarrMessage}
              </p>
            {/if}
            {#if showOriginal}
              <p class="mt-1 text-sm opacity-70">{title.originalTitle}</p>
            {/if}
            {#if title.genres.length > 0}
              <ul class="mt-3 flex flex-wrap gap-1">
                {#each title.genres as genre (genre)}
                  <li class="badge badge-outline">{genre}</li>
                {/each}
              </ul>
            {/if}
            {#if title.overview}
              <p class="mt-4 text-sm leading-relaxed sm:text-base">
                {title.overview}
              </p>
            {/if}
          </div>
        </article>

        {#if toggleError}
          <p class="alert alert-error" role="alert"><span>{toggleError}</span></p>
        {:else if message}
          <p
            class={["alert", messageOk ? "alert-success" : "alert-error"]}
            role={messageOk ? "status" : "alert"}
          >
            <span>{message}</span>
          </p>
        {/if}

        <section class="grid gap-4 md:grid-cols-2">
          <div class="card bg-base-100 shadow-md">
            <div class="card-body gap-3">
              <span class="text-sm font-medium">Status</span>
              {#if shownStatus}
                <span class="badge badge-outline w-fit">{watchStatusLabels[shownStatus]}</span>
              {:else}
                <p class="text-sm opacity-70">Noch kein Status</p>
              {/if}
              <div class="flex flex-wrap gap-2">
                {#if shownListed}
                  <button
                    class="btn btn-outline btn-sm"
                    type="button"
                    disabled={statusBusy}
                    onclick={toggleListed}
                  >
                    Von Merkliste entfernen
                  </button>
                  {#if shownManual === "paused" || shownManual === "dropped"}
                    <button
                      class="btn btn-outline btn-sm"
                      type="button"
                      disabled={statusBusy}
                      onclick={() => applyOverride(null)}
                    >
                      Fortsetzen
                    </button>
                  {:else}
                    <button
                      class="btn btn-outline btn-sm"
                      type="button"
                      disabled={statusBusy}
                      onclick={() => applyOverride("paused")}
                    >
                      Pausieren
                    </button>
                  {/if}
                  <button
                    class="btn btn-outline btn-sm"
                    type="button"
                    disabled={statusBusy || shownManual === "dropped"}
                    onclick={() => applyOverride("dropped")}
                  >
                    Abbrechen
                  </button>
                {:else}
                  <button
                    class="btn btn-primary btn-sm"
                    type="button"
                    disabled={statusBusy}
                    onclick={toggleListed}
                  >
                    Zur Merkliste hinzufügen
                  </button>
                {/if}
              </div>
            </div>
          </div>

          <div class="card bg-base-100 shadow-md">
            <div class="card-body gap-3">
              <span class="text-sm font-medium" id="bewertung">Bewertung</span>
              <form
                method="POST"
                action="?/rating"
                use:enhance
                onchange={(event) => {
                  if (
                    event.target instanceof HTMLInputElement &&
                    event.target.type === "radio"
                  ) {
                    event.currentTarget.requestSubmit();
                  }
                }}
              >
                <div class="flex flex-wrap items-center gap-3">
                  <div
                    class={[
                      "rating rating-lg rating-half rating-touch",
                      preview !== null && "rating-preview",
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
                          "mask mask-star-2 bg-warning",
                          score % 2 === 1 ? "mask-half-1" : "mask-half-2",
                        ]}
                        aria-label={`${score} von 10`}
                        aria-current={preview === score ? "true" : undefined}
                        checked={rating === score}
                        onpointerenter={(event) => {
                          if (event.pointerType === "mouse") preview = score;
                        }}
                        onpointerleave={leaveRating}
                        onpointercancel={() => (preview = null)}
                      />
                    {/each}
                  </div>
                  <span class="text-sm opacity-70">
                    {shownRating === null
                      ? "Noch nicht bewertet"
                      : `${shownRating}/10`}
                  </span>
                </div>
                <noscript>
                  <button class="btn btn-primary btn-sm mt-2" type="submit">
                    Bewertung speichern
                  </button>
                </noscript>
              </form>
              {#if rating !== null}
                <form method="POST" action="?/rating" use:enhance>
                  <input type="hidden" name="score" value="" />
                  <button class="btn btn-ghost btn-sm w-fit" type="submit">
                    Entfernen
                  </button>
                </form>
              {/if}
            </div>
          </div>
        </section>

        {#if title.mediaType === "movie"}
          <div class="flex flex-wrap items-center gap-3">
            <div class="join">
              <button
                class="btn btn-outline btn-sm join-item"
                type="button"
                disabled={markingSeen}
                aria-busy={markingSeen || undefined}
                onclick={markSeen}
              >
                {#if markingSeen}
                  <span class="loading loading-spinner loading-sm"></span>
                {/if}
                {seenCount > 0 ? "Nochmal gesehen" : "Als gesehen markieren"}
              </button>
              <button
                class="btn btn-outline btn-sm join-item px-2"
                type="button"
                aria-label="Mit Datum nachtragen"
                onclick={() => (movieDateOpen = true)}
              >
                <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" class="size-4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
                  <rect x="4" y="5" width="16" height="15" rx="2" />
                  <path d="M8 3v4M16 3v4M4 10h16" />
                </svg>
              </button>
            </div>
            <button
              class="btn btn-ghost btn-sm"
              type="button"
              onclick={() => (movieHistoryOpen = true)}
            >
              {#if seenCount > 0}
                {seenCount}× gesehen{#if seenAt}
                  · zuletzt {formatWatchedAt(seenAt)}
                {/if}
              {:else}
                Verlauf
              {/if}
            </button>
          </div>
        {/if}
      </div>
    </section>

    <div
      class="mx-auto grid w-full gap-6 px-4 pt-2 pb-4 sm:px-6 sm:pt-4 lg:px-8"
    >
      {#if title.seasons.length > 0}
        <SeasonAccordion
          tmdbId={title.tmdbId}
          seasons={title.seasons}
          {seasonWatched}
          {episodeWatched}
          onStatus={(status) => {
            statusOverride = status.watchStatus;
            manualOverride = status.manualStatus;
            listedOverrideLocal = status.listed;
          }}
        />
      {/if}

      {#if movieHistoryOpen && title.mediaType === "movie"}
        <WatchHistoryModal
          open={true}
          heading={title.title}
          mediaType="movie"
          tmdbId={title.tmdbId}
          onClose={() => (movieHistoryOpen = false)}
          onChanged={(count) => {
            seenOverride = {
              tmdbId: title.tmdbId,
              count,
              lastWatchedAt: seenAt,
            };
          }}
        />
      {/if}

      {#if movieDateOpen && title.mediaType === "movie"}
        <WatchDateModal
          open={true}
          heading={title.title}
          mediaType="movie"
          tmdbId={title.tmdbId}
          onClose={() => (movieDateOpen = false)}
          onLogged={async () => {
            const result = await getMovieWatchState({ tmdbId: title.tmdbId });
            seenOverride = {
              tmdbId: title.tmdbId,
              count: result.count,
              lastWatchedAt: result.lastWatchedAt,
            };
            statusOverride = result.watchStatus;
            manualOverride = result.manualStatus;
            listedOverrideLocal = result.listed;
          }}
        />
      {/if}

      {#if title.cast.length > 0}
        <section class="grid gap-3">
          <div class="divider divider-start text-lg font-semibold">
            <h2>Darsteller</h2>
          </div>
          <ul class="flex gap-3 overflow-x-auto overflow-y-hidden pb-1">
            {#each title.cast as person (person.id)}
              {@const portrait = tmdbImage(person.profilePath, "w185")}
              <li class="w-24 shrink-0 sm:w-28">
                <div class="aspect-2/3 overflow-hidden rounded-box bg-base-300">
                  {#if portrait && !brokenPortraits[person.id]}
                    <img
                      class="h-full w-full object-cover"
                      src={portrait}
                      alt=""
                      loading="lazy"
                      onerror={() => (brokenPortraits[person.id] = true)}
                    />
                  {:else}
                    <div
                      class="grid h-full place-items-center text-lg font-semibold opacity-60"
                    >
                      {initials(person.name)}
                    </div>
                  {/if}
                </div>
                <p class="mt-2 line-clamp-2 text-sm font-medium leading-tight">
                  {person.name}
                </p>
                {#if person.character}
                  <p class="line-clamp-2 text-xs opacity-70">
                    {person.character}
                  </p>
                {/if}
              </li>
            {/each}
          </ul>
        </section>
      {/if}

      {#if title.videos.length > 0}
        <section class="grid gap-3">
          <div class="divider divider-start text-lg font-semibold">
            <h2>Trailer & Videos</h2>
          </div>
          <ul class="flex gap-3 overflow-x-auto overflow-y-hidden pb-1">
            {#each title.videos as video (video.key)}
              <li class="w-56 shrink-0 sm:w-64">
                <a
                  class="block"
                  href={`https://www.youtube.com/watch?v=${video.key}`}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <div
                    class="relative aspect-video overflow-hidden rounded-box bg-base-300"
                  >
                    <img
                      class="h-full w-full object-cover"
                      src={`https://i.ytimg.com/vi/${video.key}/hqdefault.jpg`}
                      alt=""
                      loading="lazy"
                    />
                    <span
                      class="absolute inset-0 grid place-items-center bg-black/25"
                    >
                      <span
                        class="grid size-10 place-items-center rounded-full bg-black/70 text-white"
                        aria-hidden="true"
                      >
                        <svg
                          xmlns="http://www.w3.org/2000/svg"
                          viewBox="0 0 24 24"
                          class="size-5"
                          fill="currentColor"
                        >
                          <path d="M8 6.5v11l9-5.5z" />
                        </svg>
                      </span>
                    </span>
                  </div>
                  <p
                    class="mt-2 line-clamp-2 text-sm font-medium leading-tight"
                  >
                    {video.name}
                  </p>
                  <span class="badge badge-outline badge-sm mt-1">
                    {videoLabel(video.type)}
                  </span>
                </a>
              </li>
            {/each}
          </ul>
        </section>
      {/if}

      {#if title.collection && title.collection.parts.length > 0}
        <section class="grid gap-3">
          <div class="divider divider-start text-lg font-semibold">
            <h2>Teil der Sammlung: {title.collection.name}</h2>
          </div>
          <ul
            class="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 2xl:grid-cols-8"
          >
            {#each title.collection.parts as part (part.tmdbId)}
              {@const partId = relatedKey(part)}
              <PosterCard
                href={titleHref(part.mediaType, part.tmdbId)}
                title={part.title}
                year={part.year}
                mediaType={part.mediaType}
                posterUrl={tmdbImage(part.posterPath, "w342")}
                current={part.tmdbId === title.tmdbId}
              >
                {#snippet action()}
                  {@render watchToggle(part, partId)}
                {/snippet}
              </PosterCard>
            {/each}
          </ul>
        </section>
      {/if}

      {#if title.similar.length > 0}
        <section class="grid gap-3">
          <div class="divider divider-start text-lg font-semibold">
            <h2>
              {title.mediaType === "movie"
                ? "Ähnliche Filme"
                : "Ähnliche Serien"}
            </h2>
          </div>
          <ul
            class="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 2xl:grid-cols-8"
          >
            {#each title.similar as item (item.tmdbId)}
              {@const itemId = relatedKey(item)}
              <PosterCard
                href={titleHref(item.mediaType, item.tmdbId)}
                title={item.title}
                year={item.year}
                mediaType={item.mediaType}
                posterUrl={tmdbImage(item.posterPath, "w342")}
              >
                {#snippet action()}
                  {@render watchToggle(item, itemId)}
                {/snippet}
              </PosterCard>
            {/each}
          </ul>
        </section>
      {/if}
    </div>
  {/if}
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

  .rating-preview > [aria-current="true"],
  .rating-preview > :has(~ [aria-current="true"]) {
    opacity: 1;
  }
</style>
