const trailingYear = /^(.*\S)\s*\((\d{4})\)$/;

export function parseTrailingSearchYear(query: string, now = new Date()) {
	const match = query.trim().match(trailingYear);
	if (!match) return null;

	const title = match[1].trim();
	const year = Number(match[2]);
	if (!title || year < 1870 || year > now.getFullYear() + 1) return null;
	return { title, year: match[2] };
}
