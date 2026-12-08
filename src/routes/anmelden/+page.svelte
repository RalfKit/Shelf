<script lang="ts">
	import type { PageProps } from './$types';

	let { form }: PageProps = $props();
</script>

<svelte:head>
	<title>Anmelden · Shelf</title>
</svelte:head>

<main class="grid min-h-screen place-items-center bg-base-200 p-6">
	<form method="POST" class="card w-full max-w-md bg-base-100 shadow-xl">
		<div class="card-body gap-4">
			<h1 class="card-title text-3xl">Shelf</h1>
			<p>Melde dich mit Benutzername und Passwort an.</p>
			{#if form?.message}
				<p class="alert alert-error" role="alert">{form.message}</p>
			{/if}
			<label class="floating-label">
				<span>Benutzername</span>
				<input
					class="input w-full"
					name="username"
					autocomplete="username"
					required
					value={form?.username ?? ''}
				/>
			</label>
			<label class="floating-label">
				<span>Passwort</span>
				<input class="input w-full" name="password" type="password" autocomplete="current-password" required />
			</label>
			<button class="btn btn-primary" type="submit">Anmelden</button>
		</div>
	</form>
</main>
