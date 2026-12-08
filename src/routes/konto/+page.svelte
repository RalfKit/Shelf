<script lang="ts">
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
</script>

<svelte:head>
	<title>Konto · Shelf</title>
</svelte:head>

<main class="mx-auto grid max-w-xl gap-6 p-6">
	<section class="card bg-base-100 shadow-xl">
		<div class="card-body gap-4">
			<h1 class="card-title text-3xl">Konto</h1>
			{#if form?.saved}
				<p class="alert alert-success" role="status">{form.saved}</p>
			{:else if form?.message}
				<p class="alert alert-error" role="alert">{form.message}</p>
			{/if}
			<p>E-Mail: <span class="font-medium">{data.email}</span></p>
			{#if data.name && data.name !== data.email}
				<p>Name: {data.name}</p>
			{/if}
			<form method="POST" action="?/sprache" class="flex items-end gap-2">
				<label class="floating-label flex-1">
					<span>Sprache</span>
					<select class="select w-full" name="language">
						<option value="de" selected={data.metadataLanguage === 'de'}>Deutsch</option>
						<option value="en" selected={data.metadataLanguage === 'en'}>Englisch</option>
					</select>
				</label>
				<button class="btn btn-primary" type="submit">Speichern</button>
			</form>
			{#if data.admin}
				<a class="btn btn-outline" href="/admin">Verwaltung</a>
			{/if}
		</div>
	</section>

	<form method="POST" action="?/passwort" class="card bg-base-100 shadow-xl">
		<div class="card-body gap-4">
			<h2 class="card-title">Passwort ändern</h2>
			<label class="floating-label">
				<span>Aktuelles Passwort</span>
				<input class="input w-full" name="currentPassword" type="password" autocomplete="current-password" required />
			</label>
			<label class="floating-label">
				<span>Neues Passwort</span>
				<input class="input w-full" name="password" type="password" autocomplete="new-password" required />
			</label>
			<label class="floating-label">
				<span>Neues Passwort wiederholen</span>
				<input class="input w-full" name="passwordAgain" type="password" autocomplete="new-password" required />
			</label>
			<button class="btn btn-primary" type="submit">Passwort ändern</button>
		</div>
	</form>
</main>
