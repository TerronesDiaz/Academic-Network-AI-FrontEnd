<script lang="ts">
	import * as m from '$lib/paraglide/messages.js';

	/**
	 * Neutral notice for data that could not be loaded: plain message, optional retry, no alarm colours.
	 * Used instead of an empty state so a failed request is never presented as "no results".
	 */
	let { message, onretry, compact = false }: { message: string; onretry?: () => void; compact?: boolean } = $props();
</script>

<div class="notice-neutral flex flex-wrap items-center justify-between gap-3 {compact ? '' : 'py-4'}" role="alert">
	<p>{message}</p>
	{#if onretry}
		<button type="button" class="btn-secondary" onclick={onretry}>{m.common_retry()}</button>
	{/if}
</div>
