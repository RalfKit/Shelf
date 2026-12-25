import { kindFor, type MediaType } from '#lib/media.js';
import { findTitle, upsertTitle, type MetadataLanguage } from './catalog.js';
import { titles } from './db/schema.js';
import { getTitle, tmdbLanguage } from './tmdb.js';

export function titleKey(mediaType: MediaType, tmdbId: number) {
	return `${mediaType}-${tmdbId}`;
}

export async function ensureImportedTitle(
	mediaType: MediaType,
	tmdbId: number,
	language: MetadataLanguage,
	stored: Map<string, typeof titles.$inferSelect>
) {
	const key = titleKey(mediaType, tmdbId);
	const existing = stored.get(key) ?? (await findTitle(kindFor(mediaType), tmdbId));
	if (existing && (mediaType === 'movie' || existing.episodeCount !== null)) {
		stored.set(key, existing);
		return existing.id;
	}
	const remote = await getTitle(mediaType, tmdbId, tmdbLanguage(language));
	if (!remote.ok) return existing?.id ?? null;
	const id = await upsertTitle(remote.title, language);
	const saved = await findTitle(kindFor(mediaType), tmdbId);
	if (saved) stored.set(key, saved);
	return id;
}
