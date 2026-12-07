<script lang="ts">
	import { goto } from '$app/navigation';
	import { onMount } from 'svelte';
	import { auth } from '$lib/auth';
	import {
		getNextValidationGroup,
		getRepairStatus,
		getValidationWorkflow,
		refreshRepairs
	} from '$lib/api/client';
	import type { RepairRunStatus, ValidationGroup, ValidationWorkflow } from '$lib/api/types';
	import * as m from '$lib/paraglide/messages.js';
	import { userError } from '$lib/i18n/errors';
	import { formatCount } from '$lib/i18n/format';
	import { role } from '$lib/role';

	let isAdmin = $derived($role.view === 'administrador');

	// Review statuses in working terms; unknown values fall back to a neutral label instead of the raw code.
	function statusLabel(value: unknown): string {
		const key = String(value ?? '');
		const labels: Record<string, () => string> = {
			abstained: m.repair_status_abstained,
			resolved: m.repair_status_resolved,
			repaired: m.repair_status_resolved,
			confirmed: m.repair_status_confirmed,
			matched: m.repair_status_confirmed,
			rejected: m.repair_status_rejected,
			source_rejected: m.repair_status_rejected,
			conflict: m.repair_status_conflict,
			pending: m.repair_status_pending,
			unmatched: m.repair_status_unmatched,
			not_found: m.repair_status_unmatched,
			profile_signature: m.repair_status_profile
		};
		return labels[key]?.() ?? (isAdmin && key ? key.replaceAll('_', ' ') : m.repair_status_other());
	}

	let workflow = $state<ValidationWorkflow | null>(null);
	let repair = $state<RepairRunStatus | null>(null);
	let group = $state<ValidationGroup | null>(null);
	// Exactly one of these at a time: a failed load never shows zero counts or "no cases".
	let loadState = $state<'loading' | 'error' | 'ready'>('loading');
	let running = $state(false);
	let error = $state('');
	let actionError = $state('');

	onMount(() => {
		if (!$auth) {
			goto('/login');
			return;
		}
		void load();
	});

	let loadSequence = 0;

	async function load() {
		const sequence = ++loadSequence;
		loadState = 'loading';
		error = '';
		try {
			const [nextWorkflow, nextRepair, nextGroup] = await Promise.all([
				getValidationWorkflow(),
				getRepairStatus(),
				getNextValidationGroup({ phase: 'abstention', status: 'abstained' })
			]);
			if (sequence !== loadSequence) return;
			workflow = nextWorkflow;
			repair = nextRepair;
			group = nextGroup;
			loadState = 'ready';
		} catch (value) {
			if (sequence !== loadSequence) return;
			workflow = null;
			repair = null;
			group = null;
			error = userError(value, m.abstentions_load_error());
			loadState = 'error';
		}
	}

	async function runCascade() {
		// The repair cascade rebuilds data and is reserved for administrators.
		if (running || $role.view !== 'administrador') return;
		running = true;
		actionError = '';
		try {
			await refreshRepairs({ scope: 'residual', apply_decisions: true });
			await load();
		} catch (value) {
			actionError = userError(value, m.abstentions_run_error());
		} finally {
			running = false;
		}
	}

	/** A counter from the repair statistics, or "No disponible" when the API did not report it. */
	function count(key: string): string {
		const value = repair?.stats?.[key];
		const n = typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN;
		return Number.isFinite(n) ? formatCount(n) : m.common_not_available();
	}
</script>

<svelte:head><title>{m.abstentions_title()} · AcademicNetwork</title></svelte:head>

<div class="app-page max-w-6xl">
	<a href="/validation" class="mb-4 inline-flex text-sm text-gray-500 hover:text-indigo-700">{m.validation_back()}</a>
	<header class="page-header">
		<div>
			<p class="page-kicker">{m.abstentions_kicker()}</p>
			<h1 class="page-heading">{m.abstentions_title()}</h1>
			<p class="page-description">{m.abstentions_help()}</p>
		</div>
		{#if $role.view === 'administrador'}<button onclick={runCascade} disabled={running || loadState === 'loading'} class="btn-primary">{running ? m.abstentions_running() : m.abstentions_run()}</button>{/if}
	</header>

	{#if actionError}<div class="notice-neutral" role="alert">{actionError}</div>{/if}
	{#if loadState === 'loading'}
		<div aria-busy="true"><p class="sr-only" role="status">{m.common_loading()}</p><div class="surface h-40 animate-pulse" aria-hidden="true"></div></div>
	{:else if loadState === 'error'}
		<div class="notice-neutral flex flex-wrap items-center justify-between gap-3" role="alert">
			<span>{error}</span>
			<button class="btn-secondary" onclick={() => void load()}>{m.common_retry()}</button>
		</div>
	{:else}
		<section class="metric-strip">
			<div class="metric-cell"><p class="metric-label">{m.abstentions_repaired()}</p><p class="metric-value">{count('resolved')}</p></div>
			<div class="metric-cell"><p class="metric-label">{m.abstentions_profile_signatures()}</p><p class="metric-value">{count('profile_signatures')}</p></div>
			<div class="metric-cell"><p class="metric-label">{m.abstentions_rejected_sources()}</p><p class="metric-value">{count('source_rejected')}</p></div>
			<div class="metric-cell"><p class="metric-label">{m.abstentions_count()}</p><p class="metric-value">{count('abstained')}</p></div>
		</section>

		<p class="mt-3 text-xs text-gray-500">{#if isAdmin}{repair?.repair_version ?? 'repair-cascade-v1'} · {/if}{#if workflow?.abstention_groups != null && workflow?.abstention_occurrences != null}{m.abstentions_summary({ groups: formatCount(workflow.abstention_groups), occurrences: formatCount(workflow.abstention_occurrences) })}{/if}</p>

		{#if group}
			<section class="surface p-6">
				<div class="flex flex-wrap items-start justify-between gap-3">
					<div><p class="text-xs font-semibold uppercase text-amber-700">{m.abstentions_example()}</p><h2 class="mt-1 text-xl font-bold">{group.display_signature}</h2></div>
					<span class="rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-800">{statusLabel(group.repair_status ?? 'abstained')}</span>
				</div>
				{#if group.representative_entry.source_context?.publication}
					<a class="mt-4 block font-semibold text-indigo-800 hover:underline" href={`/publications/${group.representative_entry.source_context.publication.id}`}>{group.representative_entry.source_context.publication.title}</a>
				{/if}
				<div class="mt-5 grid gap-2 md:grid-cols-2">
					{#each group.repair_evidence as evidence}
						<div class="rounded-lg border border-gray-200 p-3 text-xs"><p class="font-semibold text-gray-900">{String(evidence.source ?? '').replaceAll('_', ' ')}</p><p class="mt-1 text-gray-600">{#if isAdmin}{String(evidence.evidence_family ?? '')} · {/if}{statusLabel(evidence.status)}</p>{#if evidence.endpoint}<a class="mt-1 block truncate text-indigo-700 hover:underline" href={String(evidence.endpoint)} target="_blank" rel="noreferrer">{m.abstentions_open_source()}</a>{/if}</div>
					{/each}
				</div>
			</section>
		{:else}
			<section class="empty-state"><h2 class="font-semibold">{m.abstentions_empty()}</h2></section>
		{/if}
	{/if}
</div>
