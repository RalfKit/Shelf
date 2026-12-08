<script lang="ts">
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
</script>

<svelte:head>
	<title>Admin · Shelf</title>
</svelte:head>

<main class="mx-auto grid w-full max-w-3xl gap-6 p-4 sm:p-6">
	<section class="card bg-base-100 shadow-md">
		<div class="card-body gap-4">
			<div>
				<h1 class="text-2xl font-semibold">Admin</h1>
				<p class="mt-1 text-sm opacity-70">Personen und die Registrierung für diesen Haushalt.</p>
			</div>
			{#if form?.message}
				<p class="alert alert-error" role="alert">{form.message}</p>
			{/if}
			<form method="POST" action="?/registrierung" class="flex flex-wrap items-center justify-between gap-3">
				<label class="flex cursor-pointer items-center gap-3">
					<input class="toggle" type="checkbox" name="open" checked={data.openRegistration} />
					<span>Offene Registrierung</span>
				</label>
				<button class="btn btn-primary btn-sm" type="submit">Speichern</button>
			</form>
			<p class="text-sm opacity-70">
				{data.openRegistration
					? 'Neue Personen können sich selbst ein Konto anlegen.'
					: 'Neue Personen können sich nicht selbst registrieren.'}
			</p>
		</div>
	</section>

	<section class="grid gap-3">
		<h2 class="px-1 text-xl font-semibold">Personen</h2>
		{#each data.people as person (person.id)}
			<article class="card bg-base-100 shadow-md">
				<div class="card-body gap-4">
					<div>
						<p class="font-medium">{person.name}</p>
						<p class="break-all text-sm opacity-70">{person.email}</p>
					</div>
					{#if person.id === data.selfId}
						<p class="text-sm">Das bist du. Rolle: {person.role === 'admin' ? 'Admin' : 'Mitglied'}.</p>
					{:else}
						<form method="POST" action="?/rolle" class="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
							<input type="hidden" name="userId" value={person.id} />
							<label class="grid gap-1">
								<span class="text-sm font-medium">Rolle</span>
								<select class="select w-full" name="role">
									<option value="user" selected={person.role !== 'admin'}>Mitglied</option>
									<option value="admin" selected={person.role === 'admin'}>Admin</option>
								</select>
							</label>
							<button class="btn" type="submit">Rolle speichern</button>
						</form>
						<form method="POST" action="?/passwort" class="grid gap-3">
							<input type="hidden" name="userId" value={person.id} />
							<div class="grid gap-3 sm:grid-cols-2">
								<label class="grid gap-1">
									<span class="text-sm font-medium">Neues Passwort</span>
									<input class="input w-full" name="password" type="password" autocomplete="new-password" required />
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
							</div>
							<button class="btn w-full sm:w-auto" type="submit">Passwort setzen</button>
						</form>
					{/if}
				</div>
			</article>
		{/each}
	</section>

	<form method="POST" action="?/anlegen" class="card bg-base-100 shadow-md">
		<div class="card-body gap-4">
			<h2 class="text-xl font-semibold">Person anlegen</h2>
			<label class="grid gap-1">
				<span class="text-sm font-medium">E-Mail</span>
				<input class="input w-full" name="email" type="email" autocomplete="off" required value={form?.email ?? ''} />
			</label>
			<label class="grid gap-1">
				<span class="text-sm font-medium">Name</span>
				<input class="input w-full" name="name" autocomplete="off" />
			</label>
			<div class="grid gap-3 sm:grid-cols-2">
				<label class="grid gap-1">
					<span class="text-sm font-medium">Passwort</span>
					<input class="input w-full" name="password" type="password" autocomplete="new-password" required />
				</label>
				<label class="grid gap-1">
					<span class="text-sm font-medium">Passwort wiederholen</span>
					<input class="input w-full" name="passwordAgain" type="password" autocomplete="new-password" required />
				</label>
			</div>
			<label class="grid gap-1">
				<span class="text-sm font-medium">Rolle</span>
				<select class="select w-full" name="role">
					<option value="user">Mitglied</option>
					<option value="admin">Admin</option>
				</select>
			</label>
			<button class="btn btn-primary w-full sm:w-auto" type="submit">Person anlegen</button>
		</div>
	</form>
</main>
