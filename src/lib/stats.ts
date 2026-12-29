export const statsViews = ['months', 'years'] as const;
export type StatsView = (typeof statsViews)[number];

export type StatsSelection = {
	view: StatsView;
	year: '12m' | number;
};

export function parseStatsSelection(params: URLSearchParams): StatsSelection {
	const viewParam = params.get('view');
	const yearParam = params.get('year');
	const periodParam = params.get('period');

	if (viewParam === 'years' || (!viewParam && (periodParam === 'years' || periodParam === 'all'))) {
		return { view: 'years', year: '12m' };
	}

	if (yearParam === '12m' || periodParam === '12m' || (!yearParam && !periodParam)) {
		return { view: 'months', year: '12m' };
	}

	if (yearParam && /^[1-9]\d{3}$/.test(yearParam)) {
		return { view: 'months', year: Number(yearParam) };
	}

	return { view: 'months', year: '12m' };
}

export function statsSearchParams(selection: StatsSelection) {
	const params = new URLSearchParams();
	if (selection.view === 'years') {
		params.set('view', 'years');
		return params;
	}
	if (selection.year !== '12m') {
		params.set('view', 'months');
		params.set('year', String(selection.year));
	}
	return params;
}

export function statsHref(selection: StatsSelection) {
	const params = statsSearchParams(selection);
	const query = params.toString();
	return query ? `/stats?${query}` : '/stats';
}

export function statsPeriodLabel(selection: StatsSelection) {
	if (selection.view === 'years') return 'Alle Jahre';
	if (selection.year === '12m') return 'Letzte 12 Monate';
	return `Jahr ${selection.year}`;
}

export function formatCount(value: number) {
	return new Intl.NumberFormat('de-DE').format(value);
}

export function formatWatchedDuration(totalMinutes: number) {
	const minutes = Math.max(0, Math.round(totalMinutes));
	if (minutes < 60) return `${formatCount(minutes)} Min.`;

	const hoursTotal = Math.floor(minutes / 60);
	const restMinutes = minutes % 60;
	if (hoursTotal < 24) {
		return restMinutes === 0
			? `${formatCount(hoursTotal)} Std.`
			: `${formatCount(hoursTotal)} Std. ${formatCount(restMinutes)} Min.`;
	}

	const days = Math.floor(hoursTotal / 24);
	const hours = hoursTotal % 24;
	const dayLabel = days === 1 ? '1 Tag' : `${formatCount(days)} Tage`;
	if (hours === 0) return dayLabel;
	return `${dayLabel} ${formatCount(hours)} Std.`;
}

export function monthKey(date: Date) {
	return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function addUtcMonths(date: Date, months: number) {
	return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + months, 1));
}

export function monthKeysBetween(startKey: string, endKey: string) {
	const keys: string[] = [];
	let year = Number(startKey.slice(0, 4));
	let month = Number(startKey.slice(5, 7));
	const endYear = Number(endKey.slice(0, 4));
	const endMonth = Number(endKey.slice(5, 7));
	while (year < endYear || (year === endYear && month <= endMonth)) {
		keys.push(`${year}-${String(month).padStart(2, '0')}`);
		month += 1;
		if (month > 12) {
			month = 1;
			year += 1;
		}
	}
	return keys;
}

export function yearKeysBetween(startYear: number, endYear: number) {
	const keys: string[] = [];
	for (let year = startYear; year <= endYear; year += 1) keys.push(String(year));
	return keys;
}

export function formatMonthLabel(key: string) {
	const date = new Date(`${key}-01T00:00:00Z`);
	if (Number.isNaN(date.getTime())) return key;
	return new Intl.DateTimeFormat('de-DE', { month: 'short', timeZone: 'UTC' }).format(date);
}

export function formatMonthYearLabel(key: string) {
	const date = new Date(`${key}-01T00:00:00Z`);
	if (Number.isNaN(date.getTime())) return key;
	return new Intl.DateTimeFormat('de-DE', {
		month: 'short',
		year: '2-digit',
		timeZone: 'UTC'
	}).format(date);
}
