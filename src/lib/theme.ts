export const themePreferences = [
	'system',
	'shelf-amber',
	'shelf-slate',
	'dim',
	'shelf-light',
	'light',
	'dark'
] as const;

export type ThemePreference = (typeof themePreferences)[number];

export const themeLabels: Record<ThemePreference, string> = {
	system: 'System (Shelf Hell / Bernstein)',
	'shelf-amber': 'Shelf Bernstein (Dunkel)',
	'shelf-slate': 'Shelf Schiefer (Dunkel)',
	dim: 'Dim (Dunkel)',
	'shelf-light': 'Shelf Hell',
	light: 'Hell (Standard)',
	dark: 'Dunkel (Standard)'
};

export function isThemePreference(value: string | null | undefined): value is ThemePreference {
	return themePreferences.includes(value as ThemePreference);
}

export function themePreference(value: string | null | undefined): ThemePreference {
	return isThemePreference(value) ? value : 'system';
}

export function applyTheme(theme: ThemePreference) {
	if (theme === 'system') delete document.documentElement.dataset.theme;
	else document.documentElement.dataset.theme = theme;
}
