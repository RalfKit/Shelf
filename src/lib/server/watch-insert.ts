export function shouldSkipWatchInsert(
	existing: { watchedAt: string | null }[],
	watchedAt: string | null
) {
	if (watchedAt == null) return existing.some((row) => row.watchedAt == null);
	return existing.some((row) => row.watchedAt === watchedAt);
}
