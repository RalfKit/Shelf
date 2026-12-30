<script lang="ts">
	import { enhance } from '$app/forms';
	import { startSequentialPoll } from '#lib/poll-status.js';
	import { fromAction } from 'svelte/attachments';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	type JellyfinSyncView = {
		running: boolean;
		phase: string;
		processed: number;
		total: number;
		startedAt: string | null;
		lastSyncAt: string | null;
		lastSyncStatus: string;
		lastSyncSummary: string | null;
		lastSyncError: string | null;
	};

	let jellyfinPoll = $state<JellyfinSyncView | null>(null);
	const sync = $derived(
		jellyfinPoll ?? {
			running: data.sync.running,
			phase: data.sync.phase,
			processed: data.sync.processed,
			total: data.sync.total,
			startedAt: data.sync.startedAt,
			lastSyncAt: data.jellyfin.lastSyncAt,
			lastSyncStatus: data.jellyfin.lastSyncStatus,
			lastSyncSummary: data.jellyfin.lastSyncSummary,
			lastSyncError: data.jellyfin.lastSyncError
		}
	);

	async function refreshSyncStatus() {
		const response = await fetch('/api/admin/jellyfin/status');
		if (!response.ok) return;
		jellyfinPoll = await response.json();
	}

	function pollSyncStatus() {
		return startSequentialPoll(refreshSyncStatus);
	}

	type ArrSyncView = {
		running: boolean;
		phase: string;
		processed: number;
		total: number;
		startedAt: string | null;
		lastSyncAt: string | null;
		lastSyncStatus: string;
		lastSyncSummary: string | null;
		lastSyncError: string | null;
	};

	let sonarrPoll = $state<ArrSyncView | null>(null);
	const sonarrSync = $derived(
		sonarrPoll ?? {
			running: data.sonarrSync.running,
			phase: data.sonarrSync.phase,
			processed: data.sonarrSync.processed,
			total: data.sonarrSync.total,
			startedAt: data.sonarrSync.startedAt,
			lastSyncAt: data.sonarr.lastSyncAt,
			lastSyncStatus: data.sonarr.lastSyncStatus,
			lastSyncSummary: data.sonarr.lastSyncSummary,
			lastSyncError: data.sonarr.lastSyncError
		}
	);
	let copiedList = $state(false);

	async function refreshSonarrStatus() {
		const response = await fetch('/api/admin/sonarr/status');
		if (!response.ok) return;
		sonarrPoll = await response.json();
	}

	function pollSonarrStatus() {
		return startSequentialPoll(refreshSonarrStatus);
	}

	async function copySonarrList() {
		await navigator.clipboard.writeText(data.sonarrListUrl);
		copiedList = true;
	}

	let radarrPoll = $state<ArrSyncView | null>(null);
	const radarrSync = $derived(
		radarrPoll ?? {
			running: data.radarrSync.running,
			phase: data.radarrSync.phase,
			processed: data.radarrSync.processed,
			total: data.radarrSync.total,
			startedAt: data.radarrSync.startedAt,
			lastSyncAt: data.radarr.lastSyncAt,
			lastSyncStatus: data.radarr.lastSyncStatus,
			lastSyncSummary: data.radarr.lastSyncSummary,
			lastSyncError: data.radarr.lastSyncError
		}
	);
	let copiedRadarrList = $state(false);

	async function refreshRadarrStatus() {
		const response = await fetch('/api/admin/radarr/status');
		if (!response.ok) return;
		radarrPoll = await response.json();
	}

	function pollRadarrStatus() {
		return startSequentialPoll(refreshRadarrStatus);
	}

	async function copyRadarrList() {
		await navigator.clipboard.writeText(data.radarrListUrl);
		copiedRadarrList = true;
	}

	let copiedTraktRedirect = $state(false);

	async function copyTraktRedirect() {
		await navigator.clipboard.writeText(data.traktRedirectUri);
		copiedTraktRedirect = true;
	}
</script>

<svelte:head>
	<title>Admin · Shelf</title>
</svelte:head>

<main class="mx-auto grid w-full max-w-3xl min-w-0 gap-6 p-4 sm:p-6">
	<section class="card max-w-full min-w-0 bg-base-100 shadow-md">
		<div class="card-body min-w-0 gap-4">
			<div>
				<h1 class="text-2xl font-semibold">Admin</h1>
				<p class="mt-1 text-sm opacity-70">Benutzer und die Registrierung verwalten.</p>
			</div>
			{#if form?.message}
				<p class="alert alert-error" role="alert">{form.message}</p>
			{:else if form?.saved}
				<p class="alert alert-success" role="status">{form.saved}</p>
			{/if}
			<form
				method="POST"
				action="?/registrierung"
				class="flex flex-wrap items-center justify-between gap-3"
				{@attach fromAction(enhance)}
			>
				<label class="flex min-w-0 cursor-pointer items-center gap-3">
					<input class="toggle" type="checkbox" name="open" checked={data.openRegistration} />
					<span class="min-w-0">Offene Registrierung</span>
				</label>
				<button class="btn btn-primary btn-sm" type="submit">Speichern</button>
			</form>
			<p class="text-sm opacity-70">
				{data.openRegistration
					? 'Neue Personen können sich selbst ein Konto anlegen.'
					: 'Neue Personen können sich nicht selbst registrieren.'}
			</p>
			<form
				method="POST"
				action="?/verlauf"
				class="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end"
				{@attach fromAction(enhance)}
			>
				<label class="grid gap-1">
					<span class="text-sm font-medium">Dubletten-Fenster (Minuten)</span>
					<input
						class="input w-full max-w-full min-w-0"
						name="watchDuplicateWindowMinutes"
						type="number"
						min="0"
						max="1440"
						step="1"
						required
						value={data.watchDuplicateWindowMinutes}
					/>
					<span class="text-xs opacity-70">
						Einträge zum selben Film oder zur selben Folge gelten als dieselbe Wiedergabe, wenn ihre
						Zeitstempel höchstens so viele Minuten auseinanderliegen. Standard: 30. Gilt für
						Jellyfin-Sync und Trakt-Import. Vorhandene zeitnahe Dubletten werden dabei
						zusammengeführt.
					</span>
				</label>
				<button class="btn btn-primary" type="submit">Speichern</button>
			</form>
			<form method="POST" action="?/tmdb" class="grid gap-3" {@attach fromAction(enhance)}>
				<div>
					<h2 class="text-lg font-semibold">TMDB-Metadaten</h2>
					<p class="mt-1 text-sm opacity-70">
						Gespeicherte Titel, Poster und Status werden im Hintergrund aktualisiert. Pro Durchlauf
						nur wenige fällige Titel, mit kurzer Pause zwischen den Anfragen. 0 Tage schaltet die
						jeweilige Gruppe ab.
					</p>
				</div>
				<label class="grid gap-1">
					<span class="text-sm font-medium">Laufende Serien (Tage)</span>
					<input
						class="input w-full max-w-full min-w-0"
						name="activeDays"
						type="number"
						min="0"
						max="3650"
						step="1"
						required
						value={data.tmdbRefresh.activeDays}
					/>
					<span class="text-xs opacity-70">
						Returning Series, In Production, Pilot, Post Production. Standard: 14.
					</span>
				</label>
				<label class="grid gap-1">
					<span class="text-sm font-medium">Beendete Titel (Tage)</span>
					<input
						class="input w-full max-w-full min-w-0"
						name="endedDays"
						type="number"
						min="0"
						max="3650"
						step="1"
						required
						value={data.tmdbRefresh.endedDays}
					/>
					<span class="text-xs opacity-70">
						Serien mit Ended oder Canceled sowie Filme mit Released. Standard: 90.
					</span>
				</label>
				<label class="grid gap-1">
					<span class="text-sm font-medium">Übrige Titel (Tage)</span>
					<input
						class="input w-full max-w-full min-w-0"
						name="otherDays"
						type="number"
						min="0"
						max="3650"
						step="1"
						required
						value={data.tmdbRefresh.otherDays}
					/>
					<span class="text-xs opacity-70">
						Geplant, Filme in Produktion, Postproduktion und unbekannter Status. Standard: 45.
					</span>
				</label>
				<button class="btn w-fit btn-primary" type="submit">Speichern</button>
			</form>
		</div>
	</section>

	<section class="card max-w-full min-w-0 bg-base-100 shadow-md">
		<div class="card-body min-w-0 gap-4">
			<div class="flex flex-wrap items-center gap-2">
				<h2 class="text-xl font-semibold">Jellyfin</h2>
				<span class={['badge', data.jellyfin.configured ? 'badge-success' : 'badge-ghost']}>
					{data.jellyfin.configured ? 'Eingerichtet' : 'Nicht eingerichtet'}
				</span>
				{#if data.jellyfin.envConfigured}
					<span
						class={['badge', data.jellyfin.envActive ? 'badge-success' : 'badge-neutral']}
						title={data.jellyfin.envActive
							? '.env wird gerade für die Verbindung verwendet'
							: '.env ist gesetzt, wird aber von Datenbank-Werten überschrieben'}
					>
						.env
					</span>
				{/if}
			</div>
			<p class="text-sm opacity-70">
				{#if data.jellyfin.serverName}
					Verbunden mit {data.jellyfin.serverName}.
				{:else}
					Nur lesender Abgleich der Bibliothek und des Verlaufs.
				{/if}
				Schlüssel:
				{data.jellyfin.keySource === 'db'
					? 'in der Datenbank'
					: data.jellyfin.keySource === 'env'
						? 'aus .env'
						: 'nicht gesetzt'}.
			</p>
			{#key `${form?.saved ?? ''}|${data.jellyfin.url}|${data.jellyfin.keySource}|${data.jellyfin.allowInsecureTls}|${data.jellyfin.syncIntervalMinutes}`}
				<form method="POST" action="?/jellyfin" class="grid gap-3" {@attach fromAction(enhance)}>
					<input type="hidden" name="intent" value="save" />
					<label class="grid gap-1">
						<span class="text-sm font-medium">Jellyfin-Adresse</span>
						<input
							class="input w-full max-w-full min-w-0"
							name="url"
							value={data.jellyfin.url}
							placeholder={data.jellyfin.envUrl || 'http://localhost:8096'}
						/>
					</label>
					<label class="grid gap-1">
						<span class="text-sm font-medium">API-Schlüssel</span>
						<input
							class="input w-full max-w-full min-w-0"
							name="apiKey"
							type="password"
							autocomplete="off"
							placeholder={data.jellyfin.keySet ? 'Gesetzt, leer lassen zum Behalten' : ''}
						/>
					</label>
					<label class="flex min-w-0 cursor-pointer items-center gap-2">
						<input class="checkbox checkbox-sm" type="checkbox" name="clearKey" />
						<span class="min-w-0 text-sm">
							Datenbank-Überschreibung entfernen, damit .env wieder gilt. Es werden nur Felder
							geleert, für die .env einen Wert hat.
						</span>
					</label>
					<label class="flex min-w-0 cursor-pointer items-start gap-2">
						<input
							class="checkbox mt-0.5 checkbox-sm"
							type="checkbox"
							name="allowInsecureTls"
							checked={data.jellyfin.allowInsecureTls}
						/>
						<span class="grid min-w-0 gap-1">
							<span class="text-sm">Lokale / selbstsignierte HTTPS-Zertifikate erlauben</span>
							<span class="text-xs opacity-70">
								Für lokale Caddy- oder NAS-Zertifikate. Alternativ NODE_OPTIONS=--use-system-ca oder
								NODE_EXTRA_CA_CERTS.
							</span>
						</span>
					</label>
					<label class="grid gap-1">
						<span class="text-sm font-medium">Sync-Intervall</span>
						<select class="select w-full max-w-full min-w-0" name="syncIntervalMinutes">
							{#each [0, 5, 15, 30, 60] as minutes (minutes)}
								<option value={minutes} selected={data.jellyfin.syncIntervalMinutes === minutes}>
									{minutes === 0 ? 'Aus' : `${minutes} Minuten`}
								</option>
							{/each}
						</select>
					</label>
					<button class="btn w-fit btn-primary" type="submit">Speichern</button>
				</form>
			{/key}
			<div class="flex flex-wrap gap-2">
				<form method="POST" action="?/jellyfin" {@attach fromAction(enhance)}>
					<input type="hidden" name="intent" value="test" />
					<button class="btn btn-outline btn-sm" type="submit">Verbindung testen</button>
				</form>
				<form
					method="POST"
					action="?/jellyfin"
					{@attach fromAction(enhance, () => () => {
						return async ({ result, update }) => {
							await update();
							if (result.type === 'success') {
								jellyfinPoll = { ...sync, running: true };
								void refreshSyncStatus();
							}
						};
					})}
				>
					<input type="hidden" name="intent" value="sync" />
					<button class="btn btn-outline btn-sm" type="submit" disabled={sync.running}>
						Jetzt synchronisieren
					</button>
				</form>
			</div>
			{#if sync.running}
				<div class="grid gap-2" role="status" {@attach pollSyncStatus}>
					<p class="flex items-center gap-2 text-sm">
						<span class="loading loading-sm loading-spinner"></span>
						Synchronisiere im Hintergrund…
						{#if sync.total > 0}
							({sync.processed} / {sync.total} Titel)
						{:else if sync.phase}
							({sync.phase})
						{/if}
					</p>
					{#if sync.total > 0}
						<progress
							class="progress w-full progress-primary"
							value={sync.processed}
							max={sync.total}
						></progress>
					{:else}
						<progress class="progress w-full progress-primary"></progress>
					{/if}
				</div>
			{:else if sync.lastSyncAt || sync.lastSyncSummary || sync.lastSyncError}
				<p class="text-sm opacity-70">
					Letzter Sync: {sync.lastSyncStatus}
					{#if sync.lastSyncSummary}
						· {sync.lastSyncSummary}{/if}
					{#if sync.lastSyncError}
						· {sync.lastSyncError}{/if}
				</p>
			{/if}
			<div class="grid gap-2">
				<h3 class="font-medium">Benutzerzuordnung</h3>
				{#each data.people as person (person.id)}
					<form
						method="POST"
						action="?/jellyfinUser"
						class="grid gap-2 sm:grid-cols-[1fr_1fr_auto] sm:items-center"
						{@attach fromAction(enhance)}
					>
						<input type="hidden" name="userId" value={person.id} />
						<p class="text-sm">{person.name}</p>
						<select class="select w-full max-w-full min-w-0 select-sm" name="jellyfinUserId">
							<option value="">Nicht verknüpft</option>
							{#each data.jellyfinUsers as jellyfinUser (jellyfinUser.id)}
								<option
									value={jellyfinUser.id}
									selected={person.jellyfinUserId === jellyfinUser.id}
								>
									{jellyfinUser.name}
								</option>
							{/each}
						</select>
						<button class="btn btn-sm" type="submit">Speichern</button>
					</form>
				{/each}
			</div>
			<details class="rounded-box bg-base-200 p-3">
				<summary class="cursor-pointer text-sm font-medium">Optional: Jellyfin-Webhook</summary>
				<p class="mt-2 text-sm break-all">{data.webhookUrl}</p>
				<p class="mt-1 font-mono text-xs break-all">{data.jellyfin.webhookSecret}</p>
				<form method="POST" action="?/jellyfin" class="mt-2" {@attach fromAction(enhance)}>
					<input type="hidden" name="intent" value="secret" />
					<button class="btn btn-ghost btn-sm" type="submit">Geheimnis erneuern</button>
				</form>
				<p class="mt-2 text-xs opacity-70">
					Optional, wenn du sofortige Updates über das Jellyfin-Webhook-Plugin möchtest.
				</p>
				<details class="mt-3 rounded-box bg-base-100 p-3">
					<summary class="flex cursor-pointer items-center gap-2 text-sm font-medium">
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
							<circle cx="12" cy="12" r="9" />
							<path d="M12 11v5" />
							<path d="M12 8h.01" />
						</svg>
						Empfohlene Webhook-Einstellungen
					</summary>
					<ul class="mt-2 grid gap-1 text-sm opacity-80">
						<li>
							<strong>Events (Notification Type):</strong> nur <strong>Playback Stop</strong> und
							<strong>User Data Saved</strong> aktivieren. Playback Start und Playback Progress auslassen.
						</li>
						<li><strong>Send All Properties (ignore template):</strong> aktivieren.</li>
						<li><strong>Item Type:</strong> Episodes und Movies.</li>
						<li>
							<strong>User Filter:</strong> leer lassen. Shelf ordnet über die Benutzerzuordnung automatisch
							zu.
						</li>
					</ul>
				</details>
			</details>
		</div>
	</section>

	<section class="card max-w-full min-w-0 bg-base-100 shadow-md">
		<div class="card-body min-w-0 gap-4">
			<div class="flex flex-wrap items-center gap-2">
				<h2 class="text-xl font-semibold">Sonarr</h2>
				<span class={['badge', data.sonarr.configured ? 'badge-success' : 'badge-ghost']}>
					{data.sonarr.configured ? 'Eingerichtet' : 'Nicht eingerichtet'}
				</span>
				{#if data.sonarr.envConfigured}
					<span
						class={['badge', data.sonarr.envActive ? 'badge-success' : 'badge-neutral']}
						title={data.sonarr.envActive
							? '.env wird gerade für die Verbindung verwendet'
							: '.env ist gesetzt, wird aber von Datenbank-Werten überschrieben'}
					>
						.env
					</span>
				{/if}
			</div>
			<p class="text-sm opacity-70">
				Serienbibliothek abgleichen und Titel mit einem Klick hinzufügen. Schlüssel:
				{data.sonarr.keySource === 'db'
					? 'in der Datenbank'
					: data.sonarr.keySource === 'env'
						? 'aus .env'
						: 'nicht gesetzt'}.
			</p>
			{#key `${form?.saved ?? ''}|${data.sonarr.url}|${data.sonarr.keySource}|${data.sonarr.allowInsecureTls}|${data.sonarr.syncIntervalMinutes}|${data.sonarr.watchlistRemoveAction}|${data.sonarr.watchedAction}`}
				<form method="POST" action="?/sonarr" class="grid gap-3" {@attach fromAction(enhance)}>
					<input type="hidden" name="intent" value="save" />
					<label class="grid gap-1">
						<span class="text-sm font-medium">Sonarr-Adresse</span>
						<input
							class="input w-full max-w-full min-w-0"
							name="url"
							value={data.sonarr.url}
							placeholder={data.sonarr.envUrl || 'http://localhost:8989'}
						/>
					</label>
					<label class="grid gap-1">
						<span class="text-sm font-medium">API-Schlüssel</span>
						<input
							class="input w-full max-w-full min-w-0"
							name="apiKey"
							type="password"
							autocomplete="off"
							placeholder={data.sonarr.keySet ? 'Gesetzt, leer lassen zum Behalten' : ''}
						/>
					</label>
					<label class="flex min-w-0 cursor-pointer items-center gap-2">
						<input class="checkbox checkbox-sm" type="checkbox" name="clearKey" />
						<span class="min-w-0 text-sm">
							Datenbank-Überschreibung entfernen, damit .env wieder gilt. Es werden nur Felder
							geleert, für die .env einen Wert hat.
						</span>
					</label>
					<label class="flex min-w-0 cursor-pointer items-start gap-2">
						<input
							class="checkbox mt-0.5 checkbox-sm"
							type="checkbox"
							name="allowInsecureTls"
							checked={data.sonarr.allowInsecureTls}
						/>
						<span class="grid min-w-0 gap-1">
							<span class="text-sm">Lokale / selbstsignierte HTTPS-Zertifikate erlauben</span>
							<span class="text-xs opacity-70">
								Für lokale Caddy- oder NAS-Zertifikate. Alternativ NODE_OPTIONS=--use-system-ca oder
								NODE_EXTRA_CA_CERTS.
							</span>
						</span>
					</label>
					<label class="grid gap-1">
						<span class="text-sm font-medium">Sync-Intervall</span>
						<select class="select w-full max-w-full min-w-0" name="syncIntervalMinutes">
							{#each [0, 15, 30, 60] as minutes (minutes)}
								<option value={minutes} selected={data.sonarr.syncIntervalMinutes === minutes}>
									{minutes === 0 ? 'Aus' : `${minutes} Minuten`}
								</option>
							{/each}
						</select>
					</label>
					<div class="grid gap-3 rounded-box bg-base-200 p-3">
						<h3 class="font-medium">Standardwerte für 1-Klick-Hinzufügen</h3>
						<label class="grid gap-1">
							<span class="text-sm font-medium">Root-Ordner</span>
							<select class="select w-full max-w-full min-w-0" name="rootFolderPath">
								<option value="">Nicht gewählt</option>
								{#each data.sonarrRootFolders as folder (folder.id)}
									<option value={folder.path} selected={data.sonarr.rootFolderPath === folder.path}>
										{folder.path}
									</option>
								{/each}
							</select>
						</label>
						<label class="grid gap-1">
							<span class="text-sm font-medium">Qualitätsprofil</span>
							<select class="select w-full max-w-full min-w-0" name="qualityProfileId">
								<option value="">Nicht gewählt</option>
								{#each data.sonarrQualityProfiles as profile (profile.id)}
									<option value={profile.id} selected={data.sonarr.qualityProfileId === profile.id}>
										{profile.name}
									</option>
								{/each}
							</select>
						</label>
						<label class="grid gap-1">
							<span class="text-sm font-medium">Monitoring-Modus</span>
							<select class="select w-full max-w-full min-w-0" name="defaultMonitor">
								<option value="all" selected={data.sonarr.defaultMonitor === 'all'}>
									Alle Episoden
								</option>
								<option value="future" selected={data.sonarr.defaultMonitor === 'future'}>
									Zukünftige
								</option>
								<option value="missing" selected={data.sonarr.defaultMonitor === 'missing'}>
									Fehlende
								</option>
								<option value="firstSeason" selected={data.sonarr.defaultMonitor === 'firstSeason'}>
									Erste Staffel
								</option>
								<option value="none" selected={data.sonarr.defaultMonitor === 'none'}>Keine</option>
							</select>
						</label>
						<label class="grid gap-1">
							<span class="text-sm font-medium">Beim Entfernen von der Merkliste</span>
							<select class="select w-full max-w-full min-w-0" name="watchlistRemoveAction">
								<option value="none" selected={data.sonarr.watchlistRemoveAction === 'none'}>
									Nichts tun
								</option>
								<option
									value="unmonitor"
									selected={data.sonarr.watchlistRemoveAction === 'unmonitor'}
								>
									Auf ‚Nicht überwacht‘ setzen
								</option>
								<option value="delete" selected={data.sonarr.watchlistRemoveAction === 'delete'}>
									Aus Sonarr entfernen
								</option>
							</select>
							<span class="text-xs opacity-70"> Vorhandene Dateien bleiben erhalten. </span>
						</label>
						<label class="grid gap-1">
							<span class="text-sm font-medium">Wenn Episode/Staffel als gesehen markiert</span>
							<select class="select w-full max-w-full min-w-0" name="watchedAction">
								<option value="none" selected={data.sonarr.watchedAction === 'none'}>
									Nichts tun
								</option>
								<option value="unmonitor" selected={data.sonarr.watchedAction === 'unmonitor'}>
									Gesehene Episoden nicht mehr überwachen
								</option>
							</select>
							<span class="text-xs opacity-70">
								Die Serie selbst sowie ungesehene und zukünftige Folgen bleiben überwacht, damit
								neue Folgen weiter automatisch geladen werden. Hat jemand anderes die Serie noch auf
								der Merkliste und diese Folge noch nicht gesehen, bleibt sie überwacht.
							</span>
						</label>
						<label class="flex min-w-0 cursor-pointer items-center gap-2">
							<input
								class="checkbox checkbox-sm"
								type="checkbox"
								name="searchOnAdd"
								checked={data.sonarr.searchOnAdd}
							/>
							<span class="min-w-0 text-sm">
								Beim Hinzufügen sofort nach fehlenden Episoden suchen
							</span>
						</label>
					</div>
					<button class="btn w-fit btn-primary" type="submit">Speichern</button>
				</form>
			{/key}
			<div class="flex flex-wrap gap-2">
				<form method="POST" action="?/sonarr" {@attach fromAction(enhance)}>
					<input type="hidden" name="intent" value="test" />
					<button class="btn btn-outline btn-sm" type="submit">Verbindung testen</button>
				</form>
				<form
					method="POST"
					action="?/sonarr"
					{@attach fromAction(enhance, () => () => {
						return async ({ result, update }) => {
							await update();
							if (result.type === 'success') {
								sonarrPoll = { ...sonarrSync, running: true };
								void refreshSonarrStatus();
							}
						};
					})}
				>
					<input type="hidden" name="intent" value="sync" />
					<button class="btn btn-outline btn-sm" type="submit" disabled={sonarrSync.running}>
						Jetzt synchronisieren
					</button>
				</form>
			</div>
			{#if sonarrSync.running}
				<div class="grid gap-2" role="status" {@attach pollSonarrStatus}>
					<p class="flex items-center gap-2 text-sm">
						<span class="loading loading-sm loading-spinner"></span>
						Sonarr wird im Hintergrund synchronisiert…
						{#if sonarrSync.total > 0}
							({sonarrSync.processed} / {sonarrSync.total} Serien)
						{:else if sonarrSync.phase}
							({sonarrSync.phase})
						{/if}
					</p>
					{#if sonarrSync.total > 0}
						<progress
							class="progress w-full progress-primary"
							value={sonarrSync.processed}
							max={sonarrSync.total}
						></progress>
					{:else}
						<progress class="progress w-full progress-primary"></progress>
					{/if}
				</div>
			{:else if sonarrSync.lastSyncAt || sonarrSync.lastSyncSummary || sonarrSync.lastSyncError}
				<p class="text-sm opacity-70">
					Letzter Sync: {sonarrSync.lastSyncStatus}
					{#if sonarrSync.lastSyncSummary}
						· {sonarrSync.lastSyncSummary}{/if}
					{#if sonarrSync.lastSyncError}
						· {sonarrSync.lastSyncError}{/if}
				</p>
			{/if}
			<div class="grid gap-2">
				<h3 class="font-medium">Watchlist-Übernahme</h3>
				<p class="text-sm opacity-70">
					Der Bibliotheksabgleich läuft immer. Titel landen nur bei Personen mit „Einmalig
					übernehmen“ oder „Immer synchronisieren“ als „Möchte ich sehen“ auf der Watchlist.
					„Einmalig übernehmen“ gilt für den nächsten oder manuellen Sync und stellt danach wieder
					auf „Nicht synchronisieren“.
				</p>
				{#each data.people as person (person.id)}
					<form
						method="POST"
						action="?/sonarrWatchlist"
						class="grid gap-2 sm:grid-cols-[1fr_1fr_auto] sm:items-center"
						{@attach fromAction(enhance)}
					>
						<input type="hidden" name="userId" value={person.id} />
						<p class="flex min-w-0 flex-wrap items-center gap-2 text-sm">
							<span class="min-w-0 break-all">{person.name}</span>
							{#if person.role === 'admin'}
								<span class="badge badge-sm badge-neutral">Admin</span>
							{/if}
						</p>
						<select class="select w-full max-w-full min-w-0 select-sm" name="mode">
							<option value="none" selected={person.sonarrWatchlistSync === 'none'}>
								Nicht synchronisieren
							</option>
							<option value="once" selected={person.sonarrWatchlistSync === 'once'}>
								Einmalig übernehmen
							</option>
							<option value="always" selected={person.sonarrWatchlistSync === 'always'}>
								Immer synchronisieren
							</option>
						</select>
						<button class="btn btn-sm" type="submit">Speichern</button>
					</form>
				{/each}
			</div>
			<details class="rounded-box bg-base-200 p-3">
				<summary class="cursor-pointer text-sm font-medium">
					Optional: Custom Import-Liste für Sonarr
				</summary>
				<p class="mt-2 text-sm break-all">{data.sonarrListUrl}</p>
				<div class="mt-2 flex flex-wrap gap-2">
					<button class="btn btn-outline btn-sm" type="button" onclick={() => copySonarrList()}>
						{copiedList ? 'Kopiert' : 'URL kopieren'}
					</button>
					<form method="POST" action="?/sonarr" {@attach fromAction(enhance)}>
						<input type="hidden" name="intent" value="token" />
						<button class="btn btn-ghost btn-sm" type="submit">Token erneuern</button>
					</form>
				</div>
				<p class="mt-2 text-xs opacity-70">
					In Sonarr unter Settings → Import Lists → Custom Lists die URL eintragen. Die Liste
					enthält Serien mit dem Status „Möchte ich sehen“.
				</p>
			</details>
		</div>
	</section>

	<section class="card max-w-full min-w-0 bg-base-100 shadow-md">
		<div class="card-body min-w-0 gap-4">
			<div class="flex flex-wrap items-center gap-2">
				<h2 class="text-xl font-semibold">Radarr</h2>
				<span class={['badge', data.radarr.configured ? 'badge-success' : 'badge-ghost']}>
					{data.radarr.configured ? 'Eingerichtet' : 'Nicht eingerichtet'}
				</span>
				{#if data.radarr.envConfigured}
					<span
						class={['badge', data.radarr.envActive ? 'badge-success' : 'badge-neutral']}
						title={data.radarr.envActive
							? '.env wird gerade für die Verbindung verwendet'
							: '.env ist gesetzt, wird aber von Datenbank-Werten überschrieben'}
					>
						.env
					</span>
				{/if}
			</div>
			<p class="text-sm opacity-70">
				Filmbibliothek abgleichen und Titel mit einem Klick hinzufügen. Schlüssel:
				{data.radarr.keySource === 'db'
					? 'in der Datenbank'
					: data.radarr.keySource === 'env'
						? 'aus .env'
						: 'nicht gesetzt'}.
			</p>
			{#key `${form?.saved ?? ''}|${data.radarr.url}|${data.radarr.keySource}|${data.radarr.allowInsecureTls}|${data.radarr.syncIntervalMinutes}|${data.radarr.watchlistRemoveAction}|${data.radarr.watchedAction}`}
				<form method="POST" action="?/radarr" class="grid gap-3" {@attach fromAction(enhance)}>
					<input type="hidden" name="intent" value="save" />
					<label class="grid gap-1">
						<span class="text-sm font-medium">Radarr-Adresse</span>
						<input
							class="input w-full max-w-full min-w-0"
							name="url"
							value={data.radarr.url}
							placeholder={data.radarr.envUrl || 'http://localhost:7878'}
						/>
					</label>
					<label class="grid gap-1">
						<span class="text-sm font-medium">API-Schlüssel</span>
						<input
							class="input w-full max-w-full min-w-0"
							name="apiKey"
							type="password"
							autocomplete="off"
							placeholder={data.radarr.keySet ? 'Gesetzt, leer lassen zum Behalten' : ''}
						/>
					</label>
					<label class="flex min-w-0 cursor-pointer items-center gap-2">
						<input class="checkbox checkbox-sm" type="checkbox" name="clearKey" />
						<span class="min-w-0 text-sm">
							Datenbank-Überschreibung entfernen, damit .env wieder gilt. Es werden nur Felder
							geleert, für die .env einen Wert hat.
						</span>
					</label>
					<label class="flex min-w-0 cursor-pointer items-start gap-2">
						<input
							class="checkbox mt-0.5 checkbox-sm"
							type="checkbox"
							name="allowInsecureTls"
							checked={data.radarr.allowInsecureTls}
						/>
						<span class="grid min-w-0 gap-1">
							<span class="text-sm">Lokale / selbstsignierte HTTPS-Zertifikate erlauben</span>
							<span class="text-xs opacity-70">
								Für lokale Caddy- oder NAS-Zertifikate. Alternativ NODE_OPTIONS=--use-system-ca oder
								NODE_EXTRA_CA_CERTS.
							</span>
						</span>
					</label>
					<label class="grid gap-1">
						<span class="text-sm font-medium">Sync-Intervall</span>
						<select class="select w-full max-w-full min-w-0" name="syncIntervalMinutes">
							{#each [0, 15, 30, 60] as minutes (minutes)}
								<option value={minutes} selected={data.radarr.syncIntervalMinutes === minutes}>
									{minutes === 0 ? 'Aus' : `${minutes} Minuten`}
								</option>
							{/each}
						</select>
					</label>
					<div class="grid gap-3 rounded-box bg-base-200 p-3">
						<h3 class="font-medium">Standardwerte für 1-Klick-Hinzufügen</h3>
						<label class="grid gap-1">
							<span class="text-sm font-medium">Root-Ordner</span>
							<select class="select w-full max-w-full min-w-0" name="rootFolderPath">
								<option value="">Nicht gewählt</option>
								{#each data.radarrRootFolders as folder (folder.id)}
									<option value={folder.path} selected={data.radarr.rootFolderPath === folder.path}>
										{folder.path}
									</option>
								{/each}
							</select>
						</label>
						<label class="grid gap-1">
							<span class="text-sm font-medium">Qualitätsprofil</span>
							<select class="select w-full max-w-full min-w-0" name="qualityProfileId">
								<option value="">Nicht gewählt</option>
								{#each data.radarrQualityProfiles as profile (profile.id)}
									<option value={profile.id} selected={data.radarr.qualityProfileId === profile.id}>
										{profile.name}
									</option>
								{/each}
							</select>
						</label>
						<label class="grid gap-1">
							<span class="text-sm font-medium">Mindestverfügbarkeit</span>
							<select class="select w-full max-w-full min-w-0" name="minimumAvailability">
								<option
									value="announced"
									selected={data.radarr.minimumAvailability === 'announced'}
								>
									Angekündigt
								</option>
								<option
									value="inCinemas"
									selected={data.radarr.minimumAvailability === 'inCinemas'}
								>
									Im Kino
								</option>
								<option value="released" selected={data.radarr.minimumAvailability === 'released'}>
									Veröffentlicht
								</option>
							</select>
						</label>
						<label class="grid gap-1">
							<span class="text-sm font-medium">Beim Entfernen von der Merkliste</span>
							<select class="select w-full max-w-full min-w-0" name="watchlistRemoveAction">
								<option value="none" selected={data.radarr.watchlistRemoveAction === 'none'}>
									Nichts tun
								</option>
								<option
									value="unmonitor"
									selected={data.radarr.watchlistRemoveAction === 'unmonitor'}
								>
									Auf ‚Nicht überwacht‘ setzen
								</option>
								<option value="delete" selected={data.radarr.watchlistRemoveAction === 'delete'}>
									Aus Radarr entfernen
								</option>
							</select>
							<span class="text-xs opacity-70"> Vorhandene Dateien bleiben erhalten. </span>
						</label>
						<label class="grid gap-1">
							<span class="text-sm font-medium">Wenn als gesehen markiert</span>
							<select class="select w-full max-w-full min-w-0" name="watchedAction">
								<option value="none" selected={data.radarr.watchedAction === 'none'}>
									Nichts tun
								</option>
								<option value="unmonitor" selected={data.radarr.watchedAction === 'unmonitor'}>
									Auf „Nicht überwacht“ setzen
								</option>
							</select>
							<span class="text-xs opacity-70">
								Vorhandene Dateien bleiben erhalten. Hat jemand anderes den Film noch auf der
								Merkliste und noch nicht gesehen, bleibt er überwacht.
							</span>
						</label>
						<label class="flex min-w-0 cursor-pointer items-center gap-2">
							<input
								class="checkbox checkbox-sm"
								type="checkbox"
								name="searchOnAdd"
								checked={data.radarr.searchOnAdd}
							/>
							<span class="min-w-0 text-sm">Beim Hinzufügen sofort nach dem Film suchen</span>
						</label>
					</div>
					<button class="btn w-fit btn-primary" type="submit">Speichern</button>
				</form>
			{/key}
			<div class="flex flex-wrap gap-2">
				<form method="POST" action="?/radarr" {@attach fromAction(enhance)}>
					<input type="hidden" name="intent" value="test" />
					<button class="btn btn-outline btn-sm" type="submit">Verbindung testen</button>
				</form>
				<form
					method="POST"
					action="?/radarr"
					{@attach fromAction(enhance, () => () => {
						return async ({ result, update }) => {
							await update();
							if (result.type === 'success') {
								radarrPoll = { ...radarrSync, running: true };
								void refreshRadarrStatus();
							}
						};
					})}
				>
					<input type="hidden" name="intent" value="sync" />
					<button class="btn btn-outline btn-sm" type="submit" disabled={radarrSync.running}>
						Jetzt synchronisieren
					</button>
				</form>
			</div>
			{#if radarrSync.running}
				<div class="grid gap-2" role="status" {@attach pollRadarrStatus}>
					<p class="flex items-center gap-2 text-sm">
						<span class="loading loading-sm loading-spinner"></span>
						Radarr wird im Hintergrund synchronisiert…
						{#if radarrSync.total > 0}
							({radarrSync.processed} / {radarrSync.total} Filme)
						{:else if radarrSync.phase}
							({radarrSync.phase})
						{/if}
					</p>
					{#if radarrSync.total > 0}
						<progress
							class="progress w-full progress-primary"
							value={radarrSync.processed}
							max={radarrSync.total}
						></progress>
					{:else}
						<progress class="progress w-full progress-primary"></progress>
					{/if}
				</div>
			{:else if radarrSync.lastSyncAt || radarrSync.lastSyncSummary || radarrSync.lastSyncError}
				<p class="text-sm opacity-70">
					Letzter Sync: {radarrSync.lastSyncStatus}
					{#if radarrSync.lastSyncSummary}
						· {radarrSync.lastSyncSummary}{/if}
					{#if radarrSync.lastSyncError}
						· {radarrSync.lastSyncError}{/if}
				</p>
			{/if}
			<div class="grid gap-2">
				<h3 class="font-medium">Watchlist-Übernahme</h3>
				<p class="text-sm opacity-70">
					Der Bibliotheksabgleich läuft immer. Titel landen nur bei Personen mit „Einmalig
					übernehmen“ oder „Immer synchronisieren“ als „Möchte ich sehen“ auf der Watchlist.
					„Einmalig übernehmen“ gilt für den nächsten oder manuellen Sync und stellt danach wieder
					auf „Nicht synchronisieren“.
				</p>
				{#each data.people as person (person.id)}
					<form
						method="POST"
						action="?/radarrWatchlist"
						class="grid gap-2 sm:grid-cols-[1fr_1fr_auto] sm:items-center"
						{@attach fromAction(enhance)}
					>
						<input type="hidden" name="userId" value={person.id} />
						<p class="flex min-w-0 flex-wrap items-center gap-2 text-sm">
							<span class="min-w-0 break-all">{person.name}</span>
							{#if person.role === 'admin'}
								<span class="badge badge-sm badge-neutral">Admin</span>
							{/if}
						</p>
						<select class="select w-full max-w-full min-w-0 select-sm" name="mode">
							<option value="none" selected={person.radarrWatchlistSync === 'none'}>
								Nicht synchronisieren
							</option>
							<option value="once" selected={person.radarrWatchlistSync === 'once'}>
								Einmalig übernehmen
							</option>
							<option value="always" selected={person.radarrWatchlistSync === 'always'}>
								Immer synchronisieren
							</option>
						</select>
						<button class="btn btn-sm" type="submit">Speichern</button>
					</form>
				{/each}
			</div>
			<details class="rounded-box bg-base-200 p-3">
				<summary class="cursor-pointer text-sm font-medium">
					Optional: Custom Import-Liste für Radarr
				</summary>
				<p class="mt-2 text-sm break-all">{data.radarrListUrl}</p>
				<div class="mt-2 flex flex-wrap gap-2">
					<button class="btn btn-outline btn-sm" type="button" onclick={() => copyRadarrList()}>
						{copiedRadarrList ? 'Kopiert' : 'URL kopieren'}
					</button>
					<form method="POST" action="?/radarr" {@attach fromAction(enhance)}>
						<input type="hidden" name="intent" value="token" />
						<button class="btn btn-ghost btn-sm" type="submit">Token erneuern</button>
					</form>
				</div>
				<p class="mt-2 text-xs opacity-70">
					In Radarr unter Settings → Import Lists → Custom Lists die URL eintragen. Die Liste
					enthält Filme mit dem Status „Möchte ich sehen“.
				</p>
			</details>
		</div>
	</section>

	<section class="card max-w-full min-w-0 bg-base-100 shadow-md">
		<div class="card-body min-w-0 gap-4">
			<div class="flex flex-wrap items-center gap-2">
				<h2 class="text-xl font-semibold">Trakt.tv</h2>
				<span class={['badge', data.trakt.configured ? 'badge-success' : 'badge-ghost']}>
					{data.trakt.configured ? 'Konfiguriert' : 'Nicht konfiguriert'}
				</span>
				{#if data.trakt.envConfigured}
					<span
						class={['badge', data.trakt.envActive ? 'badge-success' : 'badge-neutral']}
						title={data.trakt.envActive
							? '.env wird gerade für die Verbindung verwendet'
							: '.env ist gesetzt, wird aber von Datenbank-Werten überschrieben'}
					>
						.env
					</span>
				{/if}
			</div>
			<p class="text-sm opacity-70">
				App-Zugang für den Trakt-Import. Client ID:
				{data.trakt.idSource === 'db'
					? 'in der Datenbank'
					: data.trakt.idSource === 'env'
						? 'aus .env'
						: 'nicht gesetzt'}.
			</p>
			{#key `${form?.saved ?? ''}|${data.trakt.clientId}|${data.trakt.idSource}`}
				<form method="POST" action="?/trakt" class="grid gap-3" {@attach fromAction(enhance)}>
					<label class="grid gap-1">
						<span class="text-sm font-medium">Client ID</span>
						<input
							class="input w-full max-w-full min-w-0"
							name="clientId"
							value={data.trakt.clientId}
							placeholder={data.trakt.envClientId}
							autocomplete="off"
						/>
					</label>
					<label class="flex min-w-0 cursor-pointer items-center gap-2">
						<input class="checkbox checkbox-sm" type="checkbox" name="clearKey" />
						<span class="min-w-0 text-sm">
							Datenbank-Überschreibung entfernen, damit .env wieder gilt. Es werden nur Felder
							geleert, für die .env einen Wert hat.
						</span>
					</label>
					<button class="btn w-fit btn-primary" type="submit">Speichern</button>
				</form>
			{/key}
			<div class="rounded-box bg-base-200 p-3 text-sm">
				<p>
					Lege unter
					<a
						class="link break-all"
						href="https://trakt.tv/oauth/applications/new"
						target="_blank"
						rel="noopener noreferrer"
					>
						trakt.tv/oauth/applications/new
					</a>
					eine kostenlose API-App an. Name: <span class="font-medium">Shelf</span>. Redirect URI:
					<span class="font-mono break-all">{data.traktRedirectUri}</span>. Kein Client Secret
					nötig.
				</p>
				<button
					class="btn mt-2 btn-outline btn-sm"
					type="button"
					onclick={() => copyTraktRedirect()}
				>
					{copiedTraktRedirect ? 'Kopiert' : 'Redirect URI kopieren'}
				</button>
			</div>
		</div>
	</section>

	<section class="grid max-w-full min-w-0 gap-3">
		<h2 class="px-1 text-xl font-semibold">Personen</h2>
		{#each data.people as person (person.id)}
			<article class="card max-w-full min-w-0 bg-base-100 shadow-md">
				<div class="card-body min-w-0 gap-4">
					<div>
						<p class="font-medium">{person.name}</p>
						<p class="text-sm break-all opacity-70">{person.email}</p>
					</div>
					{#if person.id === data.selfId}
						<p class="text-sm">
							Das bist du. Rolle: {person.role === 'admin' ? 'Admin' : 'Mitglied'}.
						</p>
					{:else}
						<form
							method="POST"
							action="?/rolle"
							class="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end"
							{@attach fromAction(enhance)}
						>
							<input type="hidden" name="userId" value={person.id} />
							<label class="grid gap-1">
								<span class="text-sm font-medium">Rolle</span>
								<select class="select w-full max-w-full min-w-0" name="role">
									<option value="user" selected={person.role !== 'admin'}>Mitglied</option>
									<option value="admin" selected={person.role === 'admin'}>Admin</option>
								</select>
							</label>
							<button class="btn" type="submit">Rolle speichern</button>
						</form>
						<form
							method="POST"
							action="?/passwort"
							class="grid gap-3"
							{@attach fromAction(enhance)}
						>
							<input type="hidden" name="userId" value={person.id} />
							<div class="grid gap-3 sm:grid-cols-2">
								<label class="grid gap-1">
									<span class="text-sm font-medium">Neues Passwort</span>
									<input
										class="input w-full max-w-full min-w-0"
										name="password"
										type="password"
										autocomplete="new-password"
										required
									/>
								</label>
								<label class="grid gap-1">
									<span class="text-sm font-medium">Passwort wiederholen</span>
									<input
										class="input w-full max-w-full min-w-0"
										name="passwordAgain"
										type="password"
										autocomplete="new-password"
										required
									/>
								</label>
							</div>
							<button class="btn w-full sm:w-auto" type="submit">Passwort setzen</button>
						</form>
					{/if}
				</div>
			</article>
		{/each}
	</section>

	<form
		method="POST"
		action="?/anlegen"
		class="card max-w-full min-w-0 bg-base-100 shadow-md"
		{@attach fromAction(enhance)}
	>
		<div class="card-body min-w-0 gap-4">
			<h2 class="text-xl font-semibold">Person anlegen</h2>
			<label class="grid gap-1">
				<span class="text-sm font-medium">E-Mail</span>
				<input
					class="input w-full max-w-full min-w-0"
					name="email"
					type="email"
					autocomplete="off"
					required
					value={form?.email ?? ''}
				/>
			</label>
			<label class="grid gap-1">
				<span class="text-sm font-medium">Name</span>
				<input class="input w-full max-w-full min-w-0" name="name" autocomplete="off" />
			</label>
			<div class="grid gap-3 sm:grid-cols-2">
				<label class="grid gap-1">
					<span class="text-sm font-medium">Passwort</span>
					<input
						class="input w-full max-w-full min-w-0"
						name="password"
						type="password"
						autocomplete="new-password"
						required
					/>
				</label>
				<label class="grid gap-1">
					<span class="text-sm font-medium">Passwort wiederholen</span>
					<input
						class="input w-full max-w-full min-w-0"
						name="passwordAgain"
						type="password"
						autocomplete="new-password"
						required
					/>
				</label>
			</div>
			<label class="grid gap-1">
				<span class="text-sm font-medium">Rolle</span>
				<select class="select w-full max-w-full min-w-0" name="role">
					<option value="user">Mitglied</option>
					<option value="admin">Admin</option>
				</select>
			</label>
			<button class="btn w-full btn-primary sm:w-auto" type="submit">Person anlegen</button>
		</div>
	</form>
</main>
