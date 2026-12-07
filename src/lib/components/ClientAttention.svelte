<script lang="ts">
	import type { ClientAttentionSummary } from '$lib/api/types';
	import * as m from '$lib/paraglide/messages.js';
	import { formatCount, formatDate } from '$lib/i18n/format';
	import HelpHint from './HelpHint.svelte';
	import { page } from '$app/stores';
	import { pathWithQuery, withBack } from '$lib/navigation';

	// `backLabel` names the page that shows this section, so the publication's "Volver" returns to it.
	let {
		summary,
		headingId = 'client-attention-heading',
		backLabel = ''
	}: { summary: ClientAttentionSummary; headingId?: string; backLabel?: string } = $props();

	let hereUrl = $derived(pathWithQuery($page.url));

	function count(value: number | null | undefined) {
		return formatCount(value);
	}

	function score(value: number | null | undefined) {
		return formatCount(value, 1);
	}
</script>

<section class="surface" aria-labelledby={headingId}>
	<div class="surface-header">
		<h2 id={headingId} class="section-title">{m.client_attention_title()}</h2>
		<p class="section-description">{m.client_attention_description()}</p>
	</div>
	<div class="surface-body space-y-5">
		<dl class="metric-strip lg:grid-cols-3">
			<div class="metric-cell"><dt class="metric-label">{m.client_attention_publications()}</dt><dd class="metric-value">{count(summary.publicaciones_con_atencion)}</dd></div>
			<div class="metric-cell"><dt class="metric-label">{m.client_attention_mentions()}<HelpHint text={m.client_help_mentions()} /></dt><dd class="metric-value">{count(summary.menciones)}</dd></div>
			<div class="metric-cell"><dt class="metric-label">{m.client_attention_readers()}</dt><dd class="metric-value">{count(summary.lectores_mendeley)}</dd></div>
		</dl>

		{#if summary.destacadas.length}
			<div>
				<h3 class="mb-1 text-sm font-semibold text-gray-900">{m.client_attention_featured()}<HelpHint text={m.client_help_altmetric()} /></h3>
				<p class="mb-2 text-xs text-gray-500">{m.client_help_altmetric_short()}</p>
				<!-- Each publication is one block: the title takes the full width and its figures go below it on
				     phones (beside it from the small breakpoint up), so long titles never shrink into a narrow column. -->
				<ul class="divide-y divide-gray-100 border-y border-gray-100">
					{#each summary.destacadas as item (item.publicacion_id)}
						<li class="py-2.5 sm:flex sm:items-baseline sm:justify-between sm:gap-4">
							<a href={withBack(`/publications/${item.publicacion_id}`, hereUrl, backLabel || undefined)} class="block text-sm font-medium text-indigo-700 hover:underline sm:min-w-0 sm:flex-1">
								{item.titulo || m.client_untitled()}{#if item.anio} <span class="font-normal text-gray-500">({item.anio})</span>{/if}
							</a>
							<span class="mt-1 block text-xs tabular-nums text-gray-600 sm:mt-0 sm:shrink-0">{m.client_attention_item({ score: score(item.puntaje), count: count(item.menciones) })}</span>
						</li>
					{/each}
				</ul>
			</div>
		{/if}

		<p class="text-xs text-gray-500">
			{summary.recuperado_el ? m.client_attention_source({ date: formatDate(summary.recuperado_el, { dateStyle: 'long' }) }) : m.client_attention_source_plain()}
		</p>
	</div>
</section>
