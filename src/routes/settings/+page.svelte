<script lang="ts">
	import { applyTheme, themeLabels, themePreferences, themePreference } from '#lib/theme.js';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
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
