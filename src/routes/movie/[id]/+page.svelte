<script lang="ts">
	import TitleDetail from '#lib/components/TitleDetail.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
</script>

<TitleDetail
	title={data.title}
	watchStatus={data.watchStatus}
	rating={data.rating}
	listed={data.listed}
	watchCount={data.watchCount}
	lastWatchedAt={data.lastWatchedAt}
	listedOnWatchlist={data.listedOnWatchlist}
	manualStatus={data.manualStatus}
	jellyfinHref={data.jellyfinHref}
	radarr={data.radarr}
	configured={data.configured}
	unavailable={data.unavailable}
	message={form?.message}
	messageOk={form?.ok === true}
	noticeOk={form?.noticeOk !== false}
/>
