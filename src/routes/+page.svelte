<script lang="ts">
	import { browser } from '$app/environment';
	import { goto } from '$app/navigation';
	import { auth } from '$lib/auth';
	import { role, homeFor } from '$lib/role';
	import * as m from '$lib/paraglide/messages.js';

	$effect(() => {
		if (!browser) return;
		if (!$auth) goto('/login');
		else if ($role.status === 'ready') goto(homeFor($role));
	});
</script>

<svelte:head><title>AcademicNetwork</title></svelte:head>

<p class="sr-only">{m.redirecting()}</p>
