<script lang="ts">
	import DateModeFields from '#lib/components/DateModeFields.svelte';
	import { logEpisodesWatched } from '#lib/episodes.remote.js';
	import { markMovieWatched } from '#lib/history.remote.js';
	import type { DateChoice, ManualStatus, MediaType, WatchStatus } from '#lib/media.js';

	let {
		open,
		heading,
		mediaType,
		tmdbId,
		seasonNumber = null,
		episodeNumber = null,
		includePrior = false,
		markSeasonWatched = false,
		onClose,
		onLogged
	}: {
		open: boolean;
		heading: string;
		mediaType: MediaType;
		tmdbId: number;
		seasonNumber?: number | null;
		episodeNumber?: number | null;
		includePrior?: boolean;
		markSeasonWatched?: boolean;
		onClose: () => void;
		onLogged: (result?: {
			watchStatus?: WatchStatus | null;
			manualStatus?: ManualStatus | null;
			listed?: boolean;
		}) => void | Promise<void>;
	} = $props();

	let choice = $state<DateChoice>({ mode: 'now' });
	let pending = $state(false);
	let errorMessage = $state<string | null>(null);

	function syncDialog(node: HTMLDialogElement) {
		if (open && !node.open) {
			choice = { mode: 'now' };
			errorMessage = null;
			node.showModal();
		} else if (!open && node.open) {
			node.close();
		}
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
		return 'Der Eintrag konnte nicht gespeichert werden.';
	}

	async function confirm() {
		if (pending) return;
		pending = true;
		errorMessage = null;
		try {
			let result:
				| {
						watchStatus?: WatchStatus | null;
						manualStatus?: ManualStatus | null;
						listed?: boolean;
				  }
				| undefined;
			if (mediaType === 'movie') {
				result = await markMovieWatched({ tmdbId, ...choice });
			} else if (seasonNumber !== null) {
				result = await logEpisodesWatched({
					tmdbId,
					seasonNumber,
					episodeNumber: episodeNumber ?? undefined,
					includePrior,
					markSeasonWatched,
					...choice
				});
			}
			await onLogged(result);
			onClose();
		} catch (cause) {
			errorMessage = messageOf(cause);
		} finally {
			pending = false;
		}
	}
</script>

<dialog class="modal" {@attach syncDialog} onclose={onClose}>
	<div
		class={[
			'modal-box max-w-full overflow-x-hidden p-4',
			choice.mode === 'between' ? 'sm:max-w-md' : 'sm:max-w-sm'
		]}
	>
		<h3 class="text-lg font-semibold wrap-break-word">{heading}</h3>
		<p class="mt-1 text-sm opacity-70">Wann hast du das gesehen?</p>
		{#if errorMessage}
			<p class="mt-3 alert alert-error" role="alert"><span>{errorMessage}</span></p>
		{/if}
		<div class="mt-3 max-w-full min-w-0 overflow-x-hidden">
			<DateModeFields {mediaType} {tmdbId} bind:choice />
		</div>
		<div class="modal-action flex-wrap">
			<button class="btn btn-ghost" type="button" onclick={onClose}>Abbrechen</button>
			<button class="btn btn-primary" type="button" disabled={pending} onclick={confirm}>
				{#if pending}<span class="loading loading-sm loading-spinner"></span>{/if}
				Speichern
			</button>
		</div>
	</div>
	<form method="dialog" class="modal-backdrop">
		<button type="submit">schließen</button>
	</form>
</dialog>
