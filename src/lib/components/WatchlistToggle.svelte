<script lang="ts">
	import ConfirmModal from '#lib/components/ConfirmModal.svelte';
	import { toggleWatchlist, watchlistTitleHasHistory } from '#lib/watchlist.remote.js';
	import type { MediaType, WatchStatus } from '#lib/media.js';

	let {
		mediaType,
		tmdbId,
		title,
		listed,
		watchStatus = null,
		fallbackAction,
		onToggled,
		onError
	}: {
		mediaType: MediaType;
		tmdbId: number;
		title: string;
		listed: boolean;
		watchStatus?: WatchStatus | string | null;
		fallbackAction: string;
		onToggled: (listed: boolean, notice?: string | null, noticeOk?: boolean) => void;
		onError: (message: string) => void;
	} = $props();

	let pending = $state(false);
	let confirmOpen = $state(false);
	let historyOption = $state(false);

	function errorMessage(cause: unknown) {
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
		return 'Die Watchlist konnte nicht aktualisiert werden.';
	}

	function needsConfirm() {
		return listed && watchStatus !== 'planned';
	}

	async function removeOrToggle(deleteHistory = false) {
		if (pending) return;
		pending = true;
		try {
			const result = await toggleWatchlist({ mediaType, tmdbId, deleteHistory });
			onToggled(result.listed, result.notice, result.noticeOk);
			confirmOpen = false;
		} catch (cause) {
			onError(errorMessage(cause));
		} finally {
			pending = false;
		}
	}

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		if (pending) return;
		if (needsConfirm()) {
			historyOption = false;
			confirmOpen = true;
			try {
				historyOption = (await watchlistTitleHasHistory({ mediaType, tmdbId })).hasHistory;
			} catch {
				historyOption = true;
			}
			return;
		}
		await removeOrToggle();
	}
</script>

<form method="POST" action={fallbackAction} onsubmit={submit}>
	<input type="hidden" name="mediaType" value={mediaType} />
	<input type="hidden" name="tmdbId" value={tmdbId} />
	{#if listed}
		<input type="hidden" name="intent" value="remove" />
	{/if}
	<button
		class={[
			'btn btn-circle size-10 shadow-md sm:size-11',
			listed
				? 'btn-success'
				: 'btn-primary md:opacity-80 md:transition md:group-hover:opacity-100 md:focus-visible:opacity-100'
		]}
		type="submit"
		aria-label={listed ? `${title} von der Watchlist entfernen` : `${title} zur Watchlist`}
		disabled={pending}
		aria-busy={pending || undefined}
	>
		{#if pending}
			<span class="loading loading-sm loading-spinner"></span>
		{:else if listed}
			<svg
				xmlns="http://www.w3.org/2000/svg"
				viewBox="0 0 24 24"
				class="size-5"
				fill="none"
				stroke="currentColor"
				stroke-width="2.4"
				stroke-linecap="round"
				stroke-linejoin="round"
				aria-hidden="true"
			>
				<path d="M5 12.5 9.5 17 19 7" />
			</svg>
		{:else}
			<svg
				xmlns="http://www.w3.org/2000/svg"
				viewBox="0 0 24 24"
				class="size-5"
				fill="none"
				stroke="currentColor"
				stroke-width="2.4"
				stroke-linecap="round"
				aria-hidden="true"
			>
				<path d="M12 5v14M5 12h14" />
			</svg>
		{/if}
	</button>
</form>

{#if confirmOpen}
	<ConfirmModal
		open={true}
		heading="Von der Merkliste entfernen"
		message="Bist du sicher, dass du diesen Titel von der Merkliste entfernen möchtest?"
		{historyOption}
		onClose={() => (confirmOpen = false)}
		onConfirm={removeOrToggle}
	/>
{/if}
