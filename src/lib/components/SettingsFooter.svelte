<script lang="ts">
	let { version }: { version: string } = $props();
</script>

<footer class="px-1 pt-1 pb-2 text-center text-xs text-base-content/55">
	<p class="flex flex-wrap items-center justify-center gap-x-2 gap-y-1">
		<span>Shelf {version}</span>
		<span aria-hidden="true">·</span>
		<a
			class="link link-hover"
			href="https://github.com/RalfKit/Shelf"
			target="_blank"
			rel="noopener noreferrer"
		>
			GitHub
		</a>
	</p>
</footer>
