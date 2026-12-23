const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export type NewAccount = {
	email: string;
	name: string;
	password: string;
	role: 'admin' | 'user';
};

export function readAccount(form: FormData, withRole: boolean): NewAccount | { error: string } {
	const email = String(form.get('email') ?? '')
		.trim()
		.toLowerCase();
	const nameInput = String(form.get('name') ?? '').trim();
	const password = String(form.get('password') ?? '');
	const passwordAgain = String(form.get('passwordAgain') ?? '');
	const role = String(form.get('role') ?? 'user');

	if (!emailPattern.test(email) || email.length > 200) {
		return { error: 'Die E-Mail-Adresse ist ungültig.' };
	}
	if (nameInput.length > 80) {
		return { error: 'Der Name ist zu lang.' };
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

	return {
		email,
		name: nameInput || email,
		password,
		role: role === 'admin' ? 'admin' : 'user'
	};
}

export function readPassword(form: FormData): { password: string } | { error: string } {
	const password = String(form.get('password') ?? '');
	const passwordAgain = String(form.get('passwordAgain') ?? '');
	if (password.length < 8) return { error: 'Das Passwort braucht mindestens 8 Zeichen.' };
	if (password !== passwordAgain) return { error: 'Die Passwörter stimmen nicht überein.' };
	return { password };
}

export function isInputError<T extends object>(
	value: T | { error: string }
): value is { error: string } {
	return 'error' in value;
}
