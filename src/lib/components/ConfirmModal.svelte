<script lang="ts">
	let {
		open,
		heading,
		message,
		confirmLabel = 'Entfernen',
		historyOption = false,
		onConfirm,
		onClose
	}: {
		open: boolean;
		heading: string;
		message: string;
		confirmLabel?: string;
		historyOption?: boolean;
		onConfirm: (deleteHistory: boolean) => void | Promise<void>;
		onClose: () => void;
	} = $props();

	let pending = $state(false);
	let deleteHistory = $state(false);

	function syncDialog(node: HTMLDialogElement) {
		if (open && !node.open) {
			deleteHistory = false;
			node.showModal();
		} else if (!open && node.open) {
			node.close();
		}
	}

	async function confirm() {
		if (pending) return;
		pending = true;
		try {
			await onConfirm(historyOption && deleteHistory);
		} finally {
			pending = false;
		}
	}
</script>

<dialog class="modal" {@attach syncDialog} onclose={onClose}>
	<div class="modal-box max-w-full overflow-x-hidden p-4 sm:max-w-sm">
		<h3 class="text-lg font-semibold wrap-break-word">{heading}</h3>
		<p class="mt-2 text-sm opacity-80">{message}</p>
		{#if historyOption}
			<label class="mt-3 flex min-w-0 cursor-pointer items-start gap-2">
				<input class="checkbox mt-0.5 checkbox-sm" type="checkbox" bind:checked={deleteHistory} />
				<span class="min-w-0 text-sm">Verlaufseinträge für diesen Titel ebenfalls löschen</span>
			</label>
		{/if}
		<div class="modal-action flex-wrap">
			<button class="btn btn-ghost" type="button" onclick={onClose} disabled={pending}>
				Abbrechen
			</button>
			<button class="btn btn-primary" type="button" disabled={pending} onclick={confirm}>
				{#if pending}<span class="loading loading-sm loading-spinner"></span>{/if}
				{confirmLabel}
			</button>
		</div>
	</div>
	<form method="dialog" class="modal-backdrop">
		<button type="submit">schließen</button>
	</form>
</dialog>
