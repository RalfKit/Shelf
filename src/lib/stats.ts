export const statsPeriods = ['12m', 'years', 'all'] as const;
export type StatsPeriod = (typeof statsPeriods)[number];

export const statsPeriodLabels: Record<StatsPeriod, string> = {
	'12m': 'Letzte 12 Monate',
	years: 'Nach Jahren',
	all: 'Gesamter Zeitraum'
};

export function parseStatsPeriod(value: string | null | undefined): StatsPeriod {
	return statsPeriods.includes(value as StatsPeriod) ? (value as StatsPeriod) : '12m';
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
