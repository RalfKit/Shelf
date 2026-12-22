<script lang="ts">
  import { mediaLabel, type MediaType } from "#lib/media.js";
  import type { Snippet } from "svelte";

  let {
    href,
    title,
    year,
    mediaType,
    posterUrl,
    current = false,
    action,
    footer,
  }: {
    href: string;
    title: string;
    year: string | null;
    mediaType: MediaType;
    posterUrl: string | null;
    current?: boolean;
    action?: Snippet;
    footer?: Snippet;
  } = $props();
</script>

<li
  class={[
    "group relative overflow-hidden rounded-box bg-base-100 shadow-md",
    current && "ring-2 ring-primary",
  ]}
>
  <a class="block" {href}>
    <div class="aspect-2/3 bg-base-300">
      {#if posterUrl}
        <img
          class="h-full w-full object-cover"
          src={posterUrl}
          alt=""
          loading="lazy"
        />
      {:else}
        <div
          class="grid h-full place-items-center px-2 text-center text-xs opacity-60"
        >
          Kein Poster
        </div>
      {/if}
    </div>
    <div class="p-2 sm:p-3">
      <h2 class="line-clamp-2 text-sm font-semibold leading-tight sm:text-base">
        {title}
      </h2>
      <p
        class="mt-1 flex flex-wrap items-center gap-1.5 text-xs opacity-70 sm:text-sm"
      >
        {#if year}<span>{year}</span>{/if}
        <span class="badge badge-outline badge-sm">
          {mediaLabel(mediaType)}
        </span>
      </p>
    </div>
  </a>
  {#if action}
    <div class="absolute top-2 right-2 z-10">
      {@render action()}
    </div>
  {/if}
  {#if footer}
    <div class="px-2 pb-2 sm:px-3 sm:pb-3">
      {@render footer()}
    </div>
  {/if}
</li>
