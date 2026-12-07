<script lang="ts">
	import { onMount } from 'svelte';
	import { getNextValidationGroup, getValidationWorkflow } from '$lib/api/client';
	import type { ValidationGroup, ValidationWorkflow } from '$lib/api/types';
	import * as m from '$lib/paraglide/messages.js';
	import { userError } from '$lib/i18n/errors';
	import { role } from '$lib/role';

	let workflow = $state<ValidationWorkflow | null>(null);
	let group = $state<ValidationGroup | null>(null);
	let error = $state('');
	// Exactly one of these at a time: a failed load never announces that there are no cases.
	let loadState = $state<'loading' | 'error' | 'ready'>('loading');
	let loadSequence = 0;
	const projectId = $derived(String((group?.evidence_summary.outcome as { project_id?: string } | undefined)?.project_id ?? ''));
	onMount(() => { void load(); });
	async function load() {
		const sequence = ++loadSequence;
		loadState = 'loading';
		error = '';
		try {
			const [nextWorkflow, nextGroup] = await Promise.all([
				getValidationWorkflow(),
				getNextValidationGroup({ phase: 'data_gap', status: 'pending_evidence' })
			]);
			if (sequence !== loadSequence) return;
			workflow = nextWorkflow;
			group = nextGroup;
			loadState = 'ready';
		} catch (value) {
			if (sequence !== loadSequence) return;
			workflow = null;
			group = null;
			error = userError(value, m.abstentions_load_error());
			loadState = 'error';
		}
	}
</script>

<svelte:head><title>{m.validation_acquisition_title()} · AcademicNetwork</title></svelte:head>

<div class="app-page max-w-5xl">
	<a href="/validation" class="mb-4 inline-flex text-sm text-gray-500 hover:text-indigo-700">{m.validation_back()}</a>
	<header class="page-header"><div><h1 class="page-heading">{m.validation_acquisition_title()}</h1><p class="page-description">{m.validation_acquisition_pending_help()}</p></div></header>
	{#if loadState === 'loading'}<div aria-busy="true"><p class="sr-only" role="status">{m.common_loading()}</p><div class="surface h-32 animate-pulse" aria-hidden="true"></div></div>
	{:else if loadState === 'error'}
		<div class="notice-neutral flex flex-wrap items-center justify-between gap-3" role="alert">
			<span>{error}</span>
			<button class="btn-secondary" onclick={() => void load()}>{m.common_retry()}</button>
		</div>
	{:else if workflow?.pending_evidence_occurrences}
		<div role="status" class="notice-warning">{m.validation_acquisition_pending({ count: workflow.pending_evidence_occurrences })}</div>
		{#if group}
			<section class="surface mt-4 p-6">
				<h2 class="text-xl font-semibold">{group.display_signature}</h2>
				{#each group.representative_entry.publications as publication}<p class="mt-3 font-medium">{publication.title}</p><p class="text-sm text-gray-500">{publication.publication_year ?? '—'}</p>{#if publication.doi}<a href={`https://doi.org/${publication.doi}`} target="_blank" rel="noreferrer" class="text-sm text-indigo-700 hover:underline">{publication.doi}</a>{/if}{/each}
				{#if $role.view === 'administrador'}
					<a href={projectId ? `/projects/${projectId}` : '/projects'} class="btn-primary mt-5 inline-block">{m.validation_acquisition_project()}</a>
				{:else}
					<p class="mt-5 text-sm text-gray-600">{m.validation_acquisition_validator()}</p>
				{/if}
			</section>
		{/if}
	{:else}<section class="empty-state">{m.validation_acquisition_empty()}</section>{/if}
</div>
