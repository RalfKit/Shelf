export function metadataLanguageFromHeader(header: string | null): 'de' | 'en' {
	if (!header) return 'de';

	const tags = header
		.split(',')
		.map((part) => {
			const [tag, ...params] = part.trim().split(';');
			const qParam = params.find((param) => param.trim().startsWith('q='));
			const q = qParam ? Number(qParam.split('=')[1]) : 1;
			return { tag: tag.toLowerCase(), q: Number.isFinite(q) ? q : 0 };
		})
		.sort((a, b) => b.q - a.q);

	for (const { tag } of tags) {
		if (tag.startsWith('de')) return 'de';
		if (tag.startsWith('en')) return 'en';
	}

	return 'de';
}
