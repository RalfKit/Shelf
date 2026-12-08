<script lang="ts">
	import type { PageProps } from './$types';

	let { form }: PageProps = $props();
</script>

<svelte:head>
	<title>Registrieren · Shelf</title>
</svelte:head>

<main class="grid min-h-screen place-items-center bg-base-200 p-6">
	<form method="POST" class="card w-full max-w-md bg-base-100 shadow-xl">
		<div class="card-body gap-4">
			<h1 class="card-title text-3xl">Konto anlegen</h1>
			<p>Die E-Mail dient nur zur Anmeldung. Es wird keine Mail verschickt.</p>
			{#if form?.message}
				<p class="alert alert-error" role="alert">{form.message}</p>
			{/if}
			<label class="floating-label">
				<span>E-Mail</span>
				<input class="input w-full" name="email" type="email" autocomplete="email" required value={form?.email ?? ''} />
			</label>
			<label class="floating-label">
				<span>Name</span>
				<input class="input w-full" name="name" autocomplete="name" value={form?.name ?? ''} />
			</label>
			<label class="floating-label">
				<span>Passwort</span>
				<input class="input w-full" name="password" type="password" autocomplete="new-password" required />
			</label>
			<label class="floating-label">
				<span>Passwort wiederholen</span>
				<input class="input w-full" name="passwordAgain" type="password" autocomplete="new-password" required />
			</label>
			<button class="btn btn-primary" type="submit">Registrieren</button>
			<a class="link text-center" href="/anmelden">Zur Anmeldung</a>
		</div>
	</form>
</main>
