<script lang="ts">
	import type { PageProps } from './$types';

	let { form }: PageProps = $props();
</script>

<svelte:head>
	<title>Ersteinrichtung · Shelf</title>
</svelte:head>

<main class="grid min-h-screen place-items-center bg-base-200 p-6">
	<form method="POST" class="card w-full max-w-md bg-base-100 shadow-xl">
		<div class="card-body gap-4">
			<h1 class="card-title text-3xl">Shelf einrichten</h1>
			<p>Lege den ersten Account an. Er wird Administrator und kann danach weitere Personen anlegen.</p>
			{#if form?.message}
				<p class="alert alert-error" role="alert">{form.message}</p>
			{/if}
			<label class="floating-label">
				<span>Name</span>
				<input class="input w-full" name="name" autocomplete="name" required value={form?.name ?? ''} />
			</label>
			<label class="floating-label">
				<span>Benutzername</span>
				<input class="input w-full" name="username" autocomplete="username" required value={form?.username ?? ''} />
			</label>
			<label class="floating-label">
				<span>Passwort</span>
				<input class="input w-full" name="password" type="password" autocomplete="new-password" required />
			</label>
			<label class="floating-label">
				<span>Passwort wiederholen</span>
				<input class="input w-full" name="passwordAgain" type="password" autocomplete="new-password" required />
			</label>
			<button class="btn btn-primary" type="submit">Admin anlegen</button>
		</div>
	</form>
</main>
