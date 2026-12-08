const usernamePattern = /^[A-Za-z0-9._]{3,30}$/;

export type NewUser = {
	username: string;
	name: string;
	password: string;
	role: 'admin' | 'user';
};

export function readNewUser(form: FormData, withRole: boolean): NewUser | { error: string } {
	const username = String(form.get('username') ?? '').trim();
	const name = String(form.get('name') ?? '').trim();
	const password = String(form.get('password') ?? '');
	const passwordAgain = String(form.get('passwordAgain') ?? '');
	const role = String(form.get('role') ?? 'user');

	if (!usernamePattern.test(username)) {
		return { error: 'Der Benutzername hat 3 bis 30 Zeichen: Buchstaben, Ziffern, Punkt oder Unterstrich.' };
	}
	if (name.length < 1 || name.length > 80) {
		return { error: 'Der Name fehlt oder ist zu lang.' };
	}
	if (password.length < 8) {
		return { error: 'Das Passwort braucht mindestens 8 Zeichen.' };
	}
	if (password !== passwordAgain) {
		return { error: 'Die Passwörter stimmen nicht überein.' };
	}
	if (withRole && role !== 'admin' && role !== 'user') {
		return { error: 'Die Rolle ist ungültig.' };
	}

	return { username, name, password, role: role === 'admin' ? 'admin' : 'user' };
}

export function isInputError(value: NewUser | { error: string }): value is { error: string } {
	return 'error' in value;
}
