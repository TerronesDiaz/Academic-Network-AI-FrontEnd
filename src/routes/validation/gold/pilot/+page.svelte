<script lang="ts">
	import { goto } from '$app/navigation';
	import { role } from '$lib/role';
	import * as m from '$lib/paraglide/messages.js';
	import PilotWorkspace from './PilotWorkspace.svelte';

	// The paid model benchmark is reserved for administrators; the page itself refuses every other view,
	// in addition to the route guard in the layout.
	let isAdmin = $derived($role.status === 'ready' && $role.view === 'administrador');

	$effect(() => {
		if ($role.status === 'ready' && $role.view !== 'administrador') void goto('/inicio', { replaceState: true });
	});
</script>

{#if isAdmin}
	<PilotWorkspace />
{:else}
	<p class="sr-only" role="status">{m.redirecting()}</p>
{/if}
