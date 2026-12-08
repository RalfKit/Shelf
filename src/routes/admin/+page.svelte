<script lang="ts">
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
</script>

<svelte:head>
	<title>Haushalt · Shelf</title>
</svelte:head>

<main class="mx-auto grid max-w-3xl gap-6 p-6">
	<section class="card bg-base-100 shadow-xl">
		<div class="card-body">
			<h1 class="card-title text-3xl">Haushalt</h1>
			<div class="overflow-x-auto">
				<table class="table">
					<thead>
						<tr>
							<th>Name</th>
							<th>Benutzername</th>
							<th>Rolle</th>
						</tr>
					</thead>
					<tbody>
						{#each data.people as person (person.id)}
							<tr>
								<td>{person.name}</td>
								<td>{person.username}</td>
								<td>{person.role === 'admin' ? 'Admin' : 'Mitglied'}</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		</div>
	</section>

	<form method="POST" class="card bg-base-100 shadow-xl">
		<div class="card-body gap-4">
			<h2 class="card-title">Person anlegen</h2>
			{#if form?.message}
				<p class="alert alert-error" role="alert">{form.message}</p>
			{/if}
			<label class="floating-label">
				<span>Name</span>
				<input class="input w-full" name="name" autocomplete="off" required value={form?.name ?? ''} />
			</label>
			<label class="floating-label">
				<span>Benutzername</span>
				<input class="input w-full" name="username" autocomplete="off" required value={form?.username ?? ''} />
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
					<option value="user" selected={form?.role !== 'admin'}>Mitglied</option>
					<option value="admin" selected={form?.role === 'admin'}>Admin</option>
				</select>
			</label>
			<button class="btn btn-primary" type="submit">Anlegen</button>
		</div>
	</form>
</main>
