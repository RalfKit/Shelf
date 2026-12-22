<script lang="ts">
	import { applyTheme, themeLabels, themePreferences, themePreference } from '#lib/theme.js';
	import { untrack } from 'svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	let trakt = $state(
		untrack(() => ({
			configured: data.trakt.configured,
			connected: data.trakt.connected,
			username: data.trakt.username,
			lastImportAt: data.trakt.lastImportAt,
			lastImportStatus: data.trakt.lastImportStatus,
			lastImportSummary: data.trakt.lastImportSummary,
			lastImportError: data.trakt.lastImportError
		}))
	);
	let device = $state<{ userCode: string; verificationUrl: string; interval: number } | null>(null);
	let deviceMessage = $state<string | null>(null);
	let connecting = $state(false);
	let importHistory = $state(true);
	let importWatchlist = $state(true);
	let importRatings = $state(true);
	let duplicateMode = $state<'skip_existing_item' | 'skip_nearby_timestamp'>('skip_existing_item');
	let importState = $state(
		untrack(() => ({
			running: data.traktImport.running,
			phase: data.traktImport.phase,
			processed: data.traktImport.processed,
			total: data.traktImport.total,
			summary: data.traktImport.summary ?? data.trakt.lastImportSummary,
			error: data.traktImport.error ?? data.trakt.lastImportError
		}))
	);

	async function startDeviceLogin() {
		connecting = true;
		deviceMessage = null;
		try {
			const response = await fetch('/api/trakt/device-start', { method: 'POST' });
			const body = await response.json();
			if (!response.ok) {
				deviceMessage = body.message ?? 'Die Trakt-Anmeldung konnte nicht gestartet werden.';
				return;
			}
			device = {
				userCode: body.userCode,
				verificationUrl: body.verificationUrl,
				interval: body.interval ?? 5
			};
		} catch {
			deviceMessage = 'Die Trakt-Anmeldung konnte nicht gestartet werden.';
		} finally {
			connecting = false;
		}
	}

	function pollDeviceLogin() {
		if (!device) return () => {};
		const timer = setInterval(() => {
			void (async () => {
				const response = await fetch('/api/trakt/device-poll', { method: 'POST' });
				const body = await response.json();
				if (body.status === 'connected') {
					trakt = { ...trakt, connected: true, username: body.username ?? trakt.username };
					device = null;
					deviceMessage = 'Trakt ist verbunden.';
					return;
				}
				if (body.status === 'expired' || body.status === 'denied') {
					device = null;
					deviceMessage =
						body.status === 'denied'
							? 'Die Trakt-Anmeldung wurde abgelehnt.'
							: 'Der Trakt-Code ist abgelaufen.';
				}
			})();
		}, Math.max(5, device.interval) * 1000);
		return () => clearInterval(timer);
	}

	async function refreshImportStatus() {
		const response = await fetch('/api/trakt/import-status');
		if (!response.ok) return;
		const body = await response.json();
		importState = {
			running: body.running,
			phase: body.phase,
			processed: body.processed,
			total: body.total,
			summary: body.summary ?? body.lastImportSummary,
			error: body.error ?? body.lastImportError
		};
		trakt = {
			...trakt,
			lastImportAt: body.lastImportAt,
			lastImportStatus: body.lastImportStatus,
			lastImportSummary: body.lastImportSummary,
			lastImportError: body.lastImportError
		};
	}

	function pollImportStatus() {
		void refreshImportStatus();
		const timer = setInterval(() => {
			void refreshImportStatus();
		}, 2000);
		return () => clearInterval(timer);
	}

	async function startImport() {
		const response = await fetch('/api/trakt/import', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({
				importHistory,
				importWatchlist,
				importRatings,
				duplicateMode
			})
		});
		if (!response.ok) {
			const body = await response.json().catch(() => ({}));
			importState = {
				...importState,
				error: body.message ?? 'Der Trakt-Import konnte nicht gestartet werden.'
			};
			return;
		}
		importState = { ...importState, running: true, error: null };
		void refreshImportStatus();
	}
</script>

<svelte:head>
	<title>Einstellungen · Shelf</title>
</svelte:head>

<main class="mx-auto grid w-full max-w-xl gap-6 p-4 sm:p-6">
	{#if data.isAdmin}
		<div class="flex justify-end">
			<a class="btn btn-outline btn-sm" href="/admin">Admin-Dashboard</a>
		</div>
	{/if}
	<section class="card bg-base-100 shadow-md">
		<div class="card-body gap-5">
			<div>
				<h1 class="text-2xl font-semibold">Einstellungen</h1>
				<p class="mt-1 text-sm opacity-70">Deine Angaben für Shelf. Die E-Mail ist die Anmeldung.</p>
			</div>
			{#if form?.saved}
				<p class="alert alert-success" role="status">{form.saved}</p>
			{:else if form?.message}
				<p class="alert alert-error" role="alert">{form.message}</p>
			{/if}
			<p>
				<span class="text-sm font-medium">E-Mail</span><br />
				<span class="break-all">{data.email}</span>
			</p>
			<form method="POST" action="?/name" class="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
				<label class="grid gap-1">
					<span class="text-sm font-medium">Name</span>
					<input class="input w-full" name="name" autocomplete="name" required value={data.name} />
				</label>
				<button class="btn btn-primary" type="submit">Name speichern</button>
			</form>
			<form method="POST" action="?/sprache" class="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
				<label class="grid gap-1">
					<span class="text-sm font-medium">Sprache für Filmdaten</span>
					<select class="select w-full" name="language">
						<option value="de" selected={data.metadataLanguage === 'de'}>Deutsch</option>
						<option value="en" selected={data.metadataLanguage === 'en'}>Englisch</option>
					</select>
				</label>
				<button class="btn btn-primary" type="submit">Sprache speichern</button>
			</form>
			<form method="POST" action="?/pause" class="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
				<label class="grid gap-1">
					<span class="text-sm font-medium">Serien automatisch pausieren nach (Tagen)</span>
					<input
						class="input w-full"
						name="pauseAfterDays"
						type="number"
						min="0"
						max="3650"
						step="1"
						required
						value={data.pauseAfterDays}
					/>
					<span class="text-xs opacity-70">0 deaktiviert das automatische Pausieren.</span>
				</label>
				<button class="btn btn-primary" type="submit">Speichern</button>
			</form>
			<form method="POST" action="?/vorschlaege" class="grid gap-3">
				<label class="flex cursor-pointer items-start gap-3">
					<input
						class="toggle toggle-primary mt-0.5"
						type="checkbox"
						name="hideTrackedRecommendations"
						checked={data.hideTrackedRecommendations}
					/>
					<span class="grid gap-1">
						<span class="text-sm font-medium">Titel aus meiner Liste in Vorschlägen ausblenden</span>
						<span class="text-xs opacity-70">
							Blendet Titel auf deiner Liste oder im Verlauf bei „Für dich empfohlen“ und „Ähnliche Filme/Serien“ aus. „Aktuell angesagt“ bleibt unverändert.
						</span>
					</span>
				</label>
				<button class="btn btn-primary w-fit" type="submit">Speichern</button>
			</form>
			<form method="POST" action="?/design" class="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
				<label class="grid gap-1">
					<span class="text-sm font-medium">Design</span>
					<select
						class="select w-full"
						name="theme"
						onchange={(event) => applyTheme(themePreference(event.currentTarget.value))}
					>
						{#each themePreferences as theme (theme)}
							<option value={theme} selected={data.theme === theme}>{themeLabels[theme]}</option>
						{/each}
					</select>
				</label>
				<button class="btn btn-primary" type="submit">Design speichern</button>
			</form>
		</div>
	</section>

	<section class="card bg-base-100 shadow-md">
		<div class="card-body gap-4">
			<div class="flex flex-wrap items-center gap-2">
				<h2 class="text-xl font-semibold">Trakt.tv</h2>
				<span class={['badge', trakt.connected ? 'badge-success' : 'badge-ghost']}>
					{trakt.connected ? 'Verbunden' : 'Nicht verbunden'}
				</span>
			</div>
			{#if !trakt.configured}
				<p class="text-sm opacity-70">Trakt ist noch nicht eingerichtet. Ein Admin hinterlegt Client ID und Secret.</p>
			{:else if trakt.connected}
				<p class="text-sm opacity-70">
					Verbunden als <span class="font-medium">{trakt.username ?? 'Trakt-Konto'}</span>.
				</p>
				<div class="grid gap-2">
					<label class="flex cursor-pointer items-center gap-2">
						<input class="checkbox checkbox-sm" type="checkbox" bind:checked={importHistory} />
						<span class="text-sm">Verlauf importieren</span>
					</label>
					<label class="flex cursor-pointer items-center gap-2">
						<input class="checkbox checkbox-sm" type="checkbox" bind:checked={importWatchlist} />
						<span class="text-sm">Watchlist importieren</span>
					</label>
					<label class="flex cursor-pointer items-center gap-2">
						<input class="checkbox checkbox-sm" type="checkbox" bind:checked={importRatings} />
						<span class="text-sm">Bewertungen importieren</span>
					</label>
				</div>
				<label class="grid gap-1">
					<span class="text-sm font-medium">Dubletten</span>
					<select class="select w-full" bind:value={duplicateMode}>
						<option value="skip_existing_item">Bereits vorhandene Filme/Episoden überspringen</option>
						<option value="skip_nearby_timestamp">Nur zeitnahe Dubletten (±10 Min.) überspringen</option>
					</select>
				</label>
				<div class="flex flex-wrap gap-2">
					<button class="btn btn-primary btn-sm" type="button" disabled={importState.running} onclick={() => startImport()}>
						Jetzt importieren
					</button>
					<form method="POST" action="?/traktDisconnect">
						<button class="btn btn-outline btn-sm" type="submit">Trakt trennen</button>
					</form>
				</div>
				{#if importState.running}
					<div class="grid gap-2" role="status" {@attach pollImportStatus}>
						<p class="flex items-center gap-2 text-sm">
							<span class="loading loading-spinner loading-sm"></span>
							Trakt wird im Hintergrund importiert…
							{#if importState.total > 0}
								({importState.processed} / {importState.total})
							{:else if importState.phase}
								({importState.phase})
							{/if}
						</p>
						{#if importState.total > 0}
							<progress class="progress progress-primary w-full" value={importState.processed} max={importState.total}></progress>
						{:else}
							<progress class="progress progress-primary w-full"></progress>
						{/if}
					</div>
				{:else if importState.summary || importState.error || trakt.lastImportSummary || trakt.lastImportError}
					<p class="text-sm opacity-70">
						Letzter Import:
						{#if importState.summary || trakt.lastImportSummary}
							{importState.summary ?? trakt.lastImportSummary}
						{/if}
						{#if importState.error || trakt.lastImportError}
							· {importState.error ?? trakt.lastImportError}
						{/if}
					</p>
				{/if}
			{:else}
				<p class="text-sm opacity-70">
					Verbinde dein Trakt-Konto per Gerätecode. Shelf speichert nur die Token auf dem Server.
				</p>
				{#if device}
					<div class="grid gap-2 rounded-box bg-base-200 p-3" {@attach pollDeviceLogin}>
						<p class="text-sm">Öffne die Trakt-Seite und gib diesen Code ein:</p>
						<p class="font-mono text-2xl font-semibold tracking-widest">{device.userCode}</p>
						<a class="btn btn-outline btn-sm w-fit" href={device.verificationUrl} target="_blank" rel="noopener noreferrer">
							Trakt öffnen
						</a>
					</div>
				{:else}
					<button class="btn btn-primary w-fit" type="button" disabled={connecting} onclick={() => startDeviceLogin()}>
						Mit Trakt verbinden
					</button>
				{/if}
				{#if deviceMessage}
					<p class="text-sm opacity-70">{deviceMessage}</p>
				{/if}
			{/if}
		</div>
	</section>

	<form method="POST" action="?/passwort" class="card bg-base-100 shadow-md">
		<div class="card-body gap-4">
			<div>
				<h2 class="text-xl font-semibold">Passwort ändern</h2>
				<p class="mt-1 text-sm opacity-70">Mindestens 8 Zeichen.</p>
			</div>
			<label class="grid gap-1">
				<span class="text-sm font-medium">Aktuelles Passwort</span>
				<input class="input w-full" name="currentPassword" type="password" autocomplete="current-password" required />
			</label>
			<label class="grid gap-1">
				<span class="text-sm font-medium">Neues Passwort</span>
				<input class="input w-full" name="password" type="password" autocomplete="new-password" required />
			</label>
			<label class="grid gap-1">
				<span class="text-sm font-medium">Neues Passwort wiederholen</span>
				<input class="input w-full" name="passwordAgain" type="password" autocomplete="new-password" required />
			</label>
			<button class="btn btn-primary w-full sm:w-auto" type="submit">Passwort ändern</button>
		</div>
	</form>

	<form method="POST" action="/logout">
		<button class="btn btn-error w-full" type="submit">Abmelden</button>
	</form>
</main>
