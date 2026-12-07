<script lang="ts">
	import * as m from '$lib/paraglide/messages.js';
	import HelpHint from './HelpHint.svelte';

	/**
	 * Sortable column header: the state lives in aria-sort on the <th>, the action in a real button so it
	 * can be reached and activated with the keyboard.
	 */
	let {
		label,
		active,
		direction,
		onsort,
		help,
		class: className = ''
	}: {
		label: string;
		active: boolean;
		direction: 'asc' | 'desc';
		onsort: () => void;
		help?: string;
		class?: string;
	} = $props();
</script>

<th scope="col" class={className} aria-sort={active ? (direction === 'asc' ? 'ascending' : 'descending') : 'none'}>
	<button
		type="button"
		class="inline-flex items-center gap-1 uppercase tracking-wide hover:text-gray-900 {active ? 'text-indigo-700' : ''}"
		onclick={onsort}
		title={m.common_sort_by({ column: label })}
	>
		{label}{#if active}<span aria-hidden="true">{direction === 'asc' ? '↑' : '↓'}</span>{/if}
	</button>{#if help}<HelpHint text={help} />{/if}
</th>
