<script lang="ts">
	import type { PageProps } from './$types';

	let { form }: PageProps = $props();
</script>

<svelte:head>
	<title>Ersteinrichtung · Shelf</title>
</svelte:head>

<main class="grid min-h-screen place-items-center p-4 sm:p-6">
	<form method="POST" class="card w-full max-w-md bg-base-100 shadow-md">
		<div class="card-body gap-4">
			<div>
				<h1 class="text-2xl font-semibold">Shelf einrichten</h1>
				<p class="mt-1 text-sm opacity-70">Lege den ersten Account an. Er wird Administrator.</p>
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
				<span class="text-sm font-medium">Name</span>
				<input class="input w-full" name="name" autocomplete="name" value={form?.name ?? ''} />
			</label>
			<label class="grid gap-1">
				<span class="text-sm font-medium">Passwort</span>
				<input
					class="input w-full"
					name="password"
					type="password"
					autocomplete="new-password"
					required
				/>
			</label>
			<label class="grid gap-1">
				<span class="text-sm font-medium">Passwort wiederholen</span>
				<input
					class="input w-full"
					name="passwordAgain"
					type="password"
					autocomplete="new-password"
					required
				/>
			</label>
			<button class="btn btn-primary" type="submit">Admin anlegen</button>
		</div>
	</form>
</main>
