export type JellyfinConnection = {
	url: string;
	apiKey: string;
};

export type JellyfinServerInfo = {
	id: string;
	name: string;
	version: string;
};

export type JellyfinUser = {
	id: string;
	name: string;
};

export type JellyfinLibraryItem = {
	mediaType: 'movie' | 'tv';
	tmdbId: number;
	jellyfinItemId: string;
};

export type JellyfinPlayedItem = {
	mediaType: 'movie' | 'tv';
	tmdbId: number;
	seasonNumber: number | null;
	episodeNumber: number | null;
	lastPlayedAt: string | null;
};

type JellyfinItem = {
	Id?: string;
	Name?: string;
	Type?: string;
	SeriesId?: string;
	ParentIndexNumber?: number;
	IndexNumber?: number;
	IndexNumberEnd?: number;
	ProviderIds?: Record<string, string>;
	UserData?: { LastPlayedDate?: string | null; Played?: boolean };
};

function normalizeUrl(url: string) {
	return url.trim().replace(/\/+$/, '');
}

function tmdbIdFrom(item: JellyfinItem) {
	const raw = item.ProviderIds?.Tmdb ?? item.ProviderIds?.tmdb;
	if (!raw || !/^[1-9]\d{0,9}$/.test(raw)) return null;
	return Number(raw);
}

async function jellyfinGet<T>(config: JellyfinConnection, path: string, params?: Record<string, string>) {
	const url = new URL(`${normalizeUrl(config.url)}${path}`);
	for (const [key, value] of Object.entries(params ?? {})) url.searchParams.set(key, value);
	const response = await fetch(url, {
		headers: {
			Authorization: `MediaBrowser Token="${config.apiKey}", Client="Shelf", Device="Shelf Server", DeviceId="shelf-server", Version="1.0.0"`
		},
		signal: AbortSignal.timeout(20000)
	});
	if (!response.ok) throw new Error(`Jellyfin antwortete mit ${response.status}.`);
	return (await response.json()) as T;
}

async function jellyfinItems(config: JellyfinConnection, path: string, params: Record<string, string>) {
	const items: JellyfinItem[] = [];
	let start = 0;
	const limit = 200;
	while (true) {
		const page = await jellyfinGet<{ Items?: JellyfinItem[]; TotalRecordCount?: number }>(config, path, {
			...params,
			StartIndex: String(start),
			Limit: String(limit)
		});
		const batch = page.Items ?? [];
		items.push(...batch);
		start += batch.length;
		if (batch.length < limit || (page.TotalRecordCount !== undefined && start >= page.TotalRecordCount)) break;
	}
	return items;
}

export async function testJellyfinConnection(config: JellyfinConnection): Promise<JellyfinServerInfo> {
	const info = await jellyfinGet<{ Id?: string; ServerName?: string; Version?: string }>(config, '/System/Info');
	if (!info.Id || !info.ServerName) throw new Error('Jellyfin hat keine Serverdaten geliefert.');
	return { id: info.Id, name: info.ServerName, version: info.Version ?? '' };
}

export async function getJellyfinUsers(config: JellyfinConnection): Promise<JellyfinUser[]> {
	const users = await jellyfinGet<{ Id?: string; Name?: string }[]>(config, '/Users');
	return users.flatMap((entry) => (entry.Id && entry.Name ? [{ id: entry.Id, name: entry.Name }] : []));
}

export async function getJellyfinLibraryItems(config: JellyfinConnection): Promise<JellyfinLibraryItem[]> {
	const items = await jellyfinItems(config, '/Items', {
		Recursive: 'true',
		IncludeItemTypes: 'Movie,Series',
		Fields: 'ProviderIds'
	});
	const library: JellyfinLibraryItem[] = [];
	for (const item of items) {
		const tmdbId = tmdbIdFrom(item);
		if (!item.Id || !tmdbId) continue;
		if (item.Type === 'Movie') library.push({ mediaType: 'movie', tmdbId, jellyfinItemId: item.Id });
		if (item.Type === 'Series') library.push({ mediaType: 'tv', tmdbId, jellyfinItemId: item.Id });
	}
	return library;
}

export async function getJellyfinPlayedItems(
	config: JellyfinConnection,
	jellyfinUserId: string
): Promise<JellyfinPlayedItem[]> {
	const series = await jellyfinItems(config, `/Users/${jellyfinUserId}/Items`, {
		Recursive: 'true',
		IncludeItemTypes: 'Series',
		Fields: 'ProviderIds'
	});
	const seriesTmdb = new Map<string, number>();
	for (const item of series) {
		const tmdbId = tmdbIdFrom(item);
		if (item.Id && tmdbId) seriesTmdb.set(item.Id, tmdbId);
	}

	const movies = await jellyfinItems(config, `/Users/${jellyfinUserId}/Items`, {
		Recursive: 'true',
		IncludeItemTypes: 'Movie',
		Filters: 'IsPlayed',
		Fields: 'ProviderIds,UserData'
	});
	const episodes = await jellyfinItems(config, `/Users/${jellyfinUserId}/Items`, {
		Recursive: 'true',
		IncludeItemTypes: 'Episode',
		Filters: 'IsPlayed',
		Fields: 'ProviderIds,UserData'
	});

	const played: JellyfinPlayedItem[] = [];
	for (const movie of movies) {
		const tmdbId = tmdbIdFrom(movie);
		if (!tmdbId) continue;
		played.push({
			mediaType: 'movie',
			tmdbId,
			seasonNumber: null,
			episodeNumber: null,
			lastPlayedAt: movie.UserData?.LastPlayedDate ?? null
		});
	}

	for (const episode of episodes) {
		const tmdbId = episode.SeriesId ? seriesTmdb.get(episode.SeriesId) : undefined;
		const seasonNumber = episode.ParentIndexNumber;
		const start = episode.IndexNumber;
		if (!tmdbId || seasonNumber === undefined || start === undefined) continue;
		const end = episode.IndexNumberEnd && episode.IndexNumberEnd >= start ? episode.IndexNumberEnd : start;
		for (let episodeNumber = start; episodeNumber <= end; episodeNumber += 1) {
			played.push({
				mediaType: 'tv',
				tmdbId,
				seasonNumber,
				episodeNumber,
				lastPlayedAt: episode.UserData?.LastPlayedDate ?? null
			});
		}
	}

	return played;
}
