<script lang="ts">
	import TitleDetail from '#lib/components/TitleDetail.svelte';
	import type { PageProps } from './$types';

	let { data, form, params }: PageProps = $props();
</script>

{#key params.id}
	<TitleDetail
		title={data.title}
		watchStatus={data.watchStatus}
		rating={data.rating}
		listed={data.listed}
		configured={data.configured}
		unavailable={data.unavailable}
		seasonWatched={data.seasonWatched}
		episodeWatched={data.episodeWatched}
		listedOnWatchlist={data.listedOnWatchlist}
		manualStatus={data.manualStatus}
		jellyfinHref={data.jellyfinHref}
		sonarr={data.sonarr}
		message={form?.message}
		messageOk={form?.ok === true}
		noticeOk={form?.noticeOk !== false}
	/>
{/key}
