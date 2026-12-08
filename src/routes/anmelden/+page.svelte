<script lang="ts">
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
</script>

<svelte:head>
	<title>Anmelden · Shelf</title>
</svelte:head>

<main class="grid min-h-screen place-items-center bg-base-200 p-6">
	<form method="POST" class="card w-full max-w-md bg-base-100 shadow-xl">
		<div class="card-body gap-4">
			<h1 class="card-title text-3xl">Shelf</h1>
			<p>Melde dich mit E-Mail und Passwort an.</p>
			{#if form?.message}
				<p class="alert alert-error" role="alert">{form.message}</p>
			{/if}
			<label class="floating-label">
				<span>E-Mail</span>
				<input
					class="input w-full"
					name="email"
					type="email"
					autocomplete="email"
					required
					value={form?.email ?? ''}
				/>
			</label>
			<label class="floating-label">
				<span>Passwort</span>
				<input class="input w-full" name="password" type="password" autocomplete="current-password" required />
			</label>
			<button class="btn btn-primary" type="submit">Anmelden</button>
			{#if data.openRegistration}
				<a class="link text-center" href="/registrieren">Konto anlegen</a>
			{/if}
		</div>
	</form>
</main>
