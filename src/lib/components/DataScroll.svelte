<script lang="ts">
	import type { Snippet } from 'svelte';
	import * as m from '$lib/paraglide/messages.js';

	/**
	 * Horizontal scroll container for a table. When the table is wider than the screen, a visible line says that
	 * more columns lie to the side and a fade marks the edge that still hides content, so a partial view is never
	 * read as the whole table.
	 */
	let { children, class: className = '' }: { children: Snippet; class?: string } = $props();

	let box = $state<HTMLDivElement | undefined>(undefined);
	let overflow = $state(false);
	let atEnd = $state(false);

	function measure() {
		if (!box) return;
		overflow = box.scrollWidth > box.clientWidth + 1;
		atEnd = box.scrollLeft + box.clientWidth >= box.scrollWidth - 1;
	}

	$effect(() => {
		if (!box) return;
		measure();
		const observer = new ResizeObserver(measure);
		observer.observe(box);
		if (box.firstElementChild) observer.observe(box.firstElementChild);
		return () => observer.disconnect();
	});
</script>

{#if overflow}
	<p class="border-b border-gray-100 px-4 py-1.5 text-xs text-gray-500">{m.common_scroll_hint()}</p>
{/if}
<div class="relative">
	<div bind:this={box} class="data-scroll {className}" onscroll={measure}>
		{@render children()}
	</div>
	{#if overflow && !atEnd}
		<div class="pointer-events-none absolute inset-y-0 right-0 w-8 bg-gradient-to-l from-white to-transparent" aria-hidden="true"></div>
	{/if}
</div>
