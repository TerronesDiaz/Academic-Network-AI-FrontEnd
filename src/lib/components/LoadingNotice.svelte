<script lang="ts">
	import * as m from '$lib/paraglide/messages.js';

	/** Announces a loading region to assistive technology; the visual skeleton stays decorative. */
	let { label }: { label?: string } = $props();
</script>

<p class="sr-only" role="status" aria-live="polite">{label ?? m.common_loading()}</p>
