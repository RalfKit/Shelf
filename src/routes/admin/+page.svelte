<script lang="ts">
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
</script>

<svelte:head>
	<title>Verwaltung · Shelf</title>
</svelte:head>

<main class="mx-auto grid max-w-4xl gap-6 p-6">
	<section class="card bg-base-100 shadow-xl">
		<div class="card-body gap-4">
			<h1 class="card-title text-3xl">Verwaltung</h1>
			<a class="link" href="/konto">Zurück zum Konto</a>
			{#if form?.message}
				<p class="alert alert-error" role="alert">{form.message}</p>
			{/if}
			<form method="POST" action="?/registrierung" class="flex items-center gap-3">
				<label class="label cursor-pointer gap-3">
					<input class="toggle" type="checkbox" name="open" checked={data.openRegistration} />
					<span>Offene Registrierung</span>
				</label>
				<button class="btn btn-primary btn-sm" type="submit">Speichern</button>
			</form>
		</div>
	</section>

	<section class="card bg-base-100 shadow-xl">
		<div class="card-body">
			<h2 class="card-title">Personen</h2>
			<div class="overflow-x-auto">
				<table class="table">
					<thead>
						<tr>
							<th>Name</th>
							<th>E-Mail</th>
							<th>Rolle</th>
							<th>Passwort</th>
						</tr>
					</thead>
					<tbody>
						{#each data.people as person (person.id)}
							<tr>
								<td>{person.name}</td>
								<td>{person.email}</td>
								<td>
									{#if person.id === data.selfId}
										{person.role === 'admin' ? 'Admin' : 'Mitglied'}
									{:else}
										<form method="POST" action="?/rolle" class="flex gap-2">
											<input type="hidden" name="userId" value={person.id} />
											<select class="select select-sm" name="role">
												<option value="user" selected={person.role !== 'admin'}>Mitglied</option>
												<option value="admin" selected={person.role === 'admin'}>Admin</option>
											</select>
											<button class="btn btn-sm" type="submit">Speichern</button>
										</form>
									{/if}
								</td>
								<td>
									{#if person.id !== data.selfId}
										<form method="POST" action="?/passwort" class="flex flex-wrap gap-2">
											<input type="hidden" name="userId" value={person.id} />
											<input class="input input-sm" name="password" type="password" autocomplete="new-password" required />
											<input class="input input-sm" name="passwordAgain" type="password" autocomplete="new-password" required />
											<button class="btn btn-sm" type="submit">Setzen</button>
										</form>
									{/if}
								</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		</div>
	</section>

	<form method="POST" action="?/anlegen" class="card bg-base-100 shadow-xl">
		<div class="card-body gap-4">
			<h2 class="card-title">Person anlegen</h2>
			<label class="floating-label">
				<span>E-Mail</span>
				<input class="input w-full" name="email" type="email" autocomplete="off" required value={form?.email ?? ''} />
			</label>
			<label class="floating-label">
				<span>Name</span>
				<input class="input w-full" name="name" autocomplete="off" />
			</label>
			<label class="floating-label">
				<span>Passwort</span>
				<input class="input w-full" name="password" type="password" autocomplete="new-password" required />
			</label>
			<label class="floating-label">
				<span>Passwort wiederholen</span>
				<input class="input w-full" name="passwordAgain" type="password" autocomplete="new-password" required />
			</label>
			<label class="floating-label">
				<span>Rolle</span>
				<select class="select w-full" name="role">
					<option value="user">Mitglied</option>
					<option value="admin">Admin</option>
				</select>
			</label>
			<button class="btn btn-primary" type="submit">Anlegen</button>
		</div>
	</form>
</main>
