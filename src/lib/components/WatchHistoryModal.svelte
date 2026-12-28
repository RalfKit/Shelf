<script lang="ts">
	import { getWatchHistoryEntries, logEpisodesWatched } from '#lib/episodes.remote.js';
	import { deleteHistoryEntry, markMovieWatched } from '#lib/history.remote.js';
	import WatchDateModal from '#lib/components/WatchDateModal.svelte';
	import {
		historySourceBadgeClass,
		historySourceLabel,
		type ManualStatus,
		type MediaType,
		type WatchStatus
	} from '#lib/media.js';

	let {
		open,
		heading,
		mediaType,
		tmdbId,
		seasonNumber = null,
		episodeNumber = null,
		onClose,
		onChanged
	}: {
		open: boolean;
		heading: string;
		mediaType: MediaType;
		tmdbId: number;
		seasonNumber?: number | null;
		episodeNumber?: number | null;
		onClose: () => void;
		onChanged: (
			count: number,
			status?: {
				watchStatus: WatchStatus | null;
				manualStatus: ManualStatus | null;
				listed: boolean;
				lastWatchedAt?: string | null;
			}
		) => void | Promise<void>;
	} = $props();

	let entries = $state<{ id: number; watchedAt: string | null; source: string }[]>([]);
	let loading = $state(false);
	let pending = $state(false);
	let errorMessage = $state<string | null>(null);
	let loadedFor = $state<string | null>(null);
	let dateOpen = $state(false);

	let requestKey = $derived(`${mediaType}-${tmdbId}-${seasonNumber}-${episodeNumber}`);

	function formatWatchedAt(value: string | null) {
		if (!value) return 'Datum unbekannt';
		const date = new Date(value);
		if (Number.isNaN(date.getTime())) return 'Datum unbekannt';
		return new Intl.DateTimeFormat('de-DE', { dateStyle: 'medium', timeStyle: 'short' }).format(
			date
		);
	}

	function messageOf(cause: unknown, fallback: string) {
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
		return fallback;
	}

	async function loadEntries() {
		loading = true;
		errorMessage = null;
		try {
			const result = await getWatchHistoryEntries({
				mediaType,
				tmdbId,
				seasonNumber: seasonNumber ?? undefined,
				episodeNumber: episodeNumber ?? undefined
			});
			entries = result.entries;
			onChanged(entries.length);
		} catch (cause) {
			errorMessage = messageOf(cause, 'Der Verlauf konnte nicht geladen werden.');
		} finally {
			loading = false;
		}
	}

	function syncDialog(node: HTMLDialogElement) {
		if (open) {
			if (!node.open) node.showModal();
			if (loadedFor !== requestKey) {
				loadedFor = requestKey;
				void loadEntries();
			}
		} else if (node.open) {
			node.close();
			loadedFor = null;
		}
	}

	async function markAgain() {
		if (pending) return;
		pending = true;
		errorMessage = null;
		try {
			if (mediaType === 'movie') {
				await markMovieWatched({ tmdbId });
			} else if (seasonNumber !== null && episodeNumber !== null) {
				await logEpisodesWatched({ tmdbId, seasonNumber, episodeNumber });
			}
			await loadEntries();
		} catch (cause) {
			errorMessage = messageOf(cause, 'Der Eintrag konnte nicht gespeichert werden.');
		} finally {
			pending = false;
		}
	}

	async function remove(id: number) {
		if (pending) return;
		pending = true;
		errorMessage = null;
		try {
			const result = await deleteHistoryEntry({ id });
			entries = entries.filter((entry) => entry.id !== id);
			await onChanged(entries.length, {
				watchStatus: result.watchStatus,
				manualStatus: result.manualStatus,
				listed: result.listed,
				lastWatchedAt: result.lastWatchedAt
			});
		} catch (cause) {
			errorMessage = messageOf(cause, 'Der Eintrag konnte nicht gelöscht werden.');
		} finally {
			pending = false;
		}
	}
</script>

<dialog class="modal" {@attach syncDialog} onclose={onClose}>
	<div class="modal-box max-w-full overflow-x-hidden sm:max-w-lg">
		<h3 class="text-lg font-semibold wrap-break-word">{heading}</h3>
		{#if errorMessage}
			<p class="mt-3 alert alert-error" role="alert"><span>{errorMessage}</span></p>
		{/if}
		{#if loading}
			<div class="grid place-items-center py-8">
				<span class="loading loading-md loading-spinner"></span>
			</div>
		{:else if entries.length === 0}
			<p class="mt-3 text-sm opacity-70">Noch keine Einträge.</p>
		{:else}
			<ul class="mt-3 grid max-w-full min-w-0 gap-2 overflow-x-hidden">
				{#each entries as entry (entry.id)}
					<li
						class="flex max-w-full min-w-0 items-center justify-between gap-3 overflow-x-hidden rounded-box bg-base-200 px-3 py-2"
					>
						<div class="min-w-0">
							<p class="text-sm wrap-break-word">{formatWatchedAt(entry.watchedAt)}</p>
							<span class={historySourceBadgeClass(entry.source)}>
								{historySourceLabel(entry.source)}
							</span>
						</div>
						<button
							class="btn btn-square btn-ghost btn-sm"
							type="button"
							aria-label="Eintrag löschen"
							disabled={pending}
							onclick={() => remove(entry.id)}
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
								<path d="M6 6l12 12M18 6 6 18" />
							</svg>
						</button>
					</li>
				{/each}
			</ul>
		{/if}
		<div class="modal-action flex-wrap">
			<button class="btn btn-ghost" type="button" onclick={onClose}>Schließen</button>
			<button
				class="btn btn-outline"
				type="button"
				disabled={pending || loading}
				onclick={() => (dateOpen = true)}
			>
				Mit Datum nachtragen
			</button>
			<button
				class="btn btn-primary"
				type="button"
				disabled={pending || loading}
				onclick={markAgain}
			>
				{entries.length > 0 ? 'Nochmal gesehen' : 'Als gesehen markieren'}
			</button>
		</div>
	</div>
	<form method="dialog" class="modal-backdrop">
		<button type="submit">schließen</button>
	</form>
</dialog>

{#if dateOpen}
	<WatchDateModal
		open={true}
		{heading}
		{mediaType}
		{tmdbId}
		{seasonNumber}
		{episodeNumber}
		onClose={() => (dateOpen = false)}
		onLogged={loadEntries}
	/>
{/if}
