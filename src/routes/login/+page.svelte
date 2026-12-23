<script lang="ts">
	import { resolve } from '$app/paths';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
</script>

<svelte:head>
	<title>Anmelden · Shelf</title>
</svelte:head>

<main class="grid min-h-screen place-items-center p-4 sm:p-6">
	<form method="POST" class="card w-full max-w-md bg-base-100 shadow-md">
		<div class="card-body gap-4">
			<div>
				<h1 class="text-2xl font-semibold">Shelf</h1>
				<p class="mt-1 text-sm opacity-70">Melde dich mit E-Mail und Passwort an.</p>
			</div>
			{#if form?.message}
				<p class="alert alert-error" role="alert">{form.message}</p>
			{/if}
			<label class="grid gap-1">
				<span class="text-sm font-medium">E-Mail</span>
				<input
					class="input w-full"
					name="email"
					type="email"
					autocomplete="email"
					required
					value={form?.email ?? ''}
				/>
			</label>
			<label class="grid gap-1">
				<span class="text-sm font-medium">Passwort</span>
				<input
					class="input w-full"
					name="password"
					type="password"
					autocomplete="current-password"
					required
				/>
			</label>
			<button class="btn btn-primary" type="submit">Anmelden</button>
			{#if data.openRegistration}
				<p class="text-center text-sm">
					Noch kein Konto? <a class="link" href={resolve('/register')}>Registrieren</a>
				</p>
			{/if}
		</div>
	</form>
</main>
