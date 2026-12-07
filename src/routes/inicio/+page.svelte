<script lang="ts">
	import { browser } from '$app/environment';
	import { auth } from '$lib/auth';
	import { role } from '$lib/role';
	import { getActiveProject, getClientSummary, listProductProjects } from '$lib/api/client';
	import type { ClientSummary } from '$lib/api/types';
	import ClientAttention from '$lib/components/ClientAttention.svelte';
	import * as m from '$lib/paraglide/messages.js';
	import { formatCount, formatDate } from '$lib/i18n/format';
	import { userError } from '$lib/i18n/errors';
	import StatusMessage from '$lib/components/StatusMessage.svelte';
	import LoadingNotice from '$lib/components/LoadingNotice.svelte';
	import HelpHint from '$lib/components/HelpHint.svelte';
	import DataScroll from '$lib/components/DataScroll.svelte';
	import { displayName } from '$lib/names';

	// Number of most recent years drawn in the chart; older years stay in the totals.
	const CHART_YEARS = 25;
	// Cut-off of the preliminary results, used when the summary does not say when the indicators were computed.
	const PRELIMINARY_CUTOFF = '2026-11-18';

	let summary = $state<ClientSummary | null>(null);
	let projectName = $state('');
	let loading = $state(true);
	let error = $state('');

	async function fetchData() {
		loading = true;
		error = '';
		try {
			const [data, projects] = await Promise.all([
				getClientSummary(),
				$role.scope === 'confirmed' ? Promise.resolve([]) : listProductProjects().catch(() => [])
			]);
			summary = data;
			// Only the confirmed active project names the page; never guess one from the list.
			const activeId = getActiveProject();
			projectName = $role.scope === 'confirmed'
				? $role.projectName
				: (activeId ? projects.find((p) => p.id === activeId)?.name ?? '' : '');
		} catch (e) {
			summary = null;
			error = userError(e, m.client_home_load_error());
		} finally {
			loading = false;
		}
	}

	$effect(() => {
		if (browser && $auth) fetchData();
	});

	function count(value: number | null | undefined, digits = 0) {
		return formatCount(value, digits);
	}

	let years = $derived(
		[...(summary?.publicaciones_por_anio ?? [])].sort((a, b) => a.year - b.year).slice(-CHART_YEARS)
	);
	let maxYear = $derived(Math.max(1, ...years.map((y) => y.publications)));
	let topResearchers = $derived((summary?.top_investigadores ?? []).slice(0, 10));
	// The current year is still running: its bar is drawn lighter and labelled as partial.
	let currentYear = $derived(summary?.anio_en_curso ?? new Date().getFullYear());

	function longDate(value: string | null | undefined) {
		return value ? formatDate(value, { dateStyle: 'long' }) : '';
	}

	function barLabel(year: number, publications: number) {
		const values = { year, count: count(publications) };
		return year === currentYear ? m.client_per_year_bar_partial(values) : m.client_per_year_bar(values);
	}
</script>

<svelte:head><title>{m.nav_client_home()} · AcademicNetwork</title></svelte:head>

<div class="app-page" aria-busy={loading}>
	<header class="page-header">
		<div>
			<p class="page-kicker">AcademicNetwork</p>
			<h1 class="page-heading">{projectName || m.client_home_title()}</h1>
			<p class="page-description">{m.client_home_description()}</p>
		</div>
	</header>

	{#if loading}
		<LoadingNotice />
		<div class="metric-strip animate-pulse lg:grid-cols-5" aria-hidden="true">
			{#each Array(5) as _}
				<div class="metric-cell">
					<div class="mb-2 h-3 w-24 rounded bg-gray-100"></div>
					<div class="h-7 w-16 rounded bg-gray-200"></div>
				</div>
			{/each}
		</div>
	{:else if error}
		<StatusMessage message={error} onretry={() => void fetchData()} />
	{:else if summary}
		<p class="notice-neutral" role="note">{m.client_preliminary_note({ date: longDate(summary.indicadores_calculados_el ?? PRELIMINARY_CUTOFF) })}</p>
		<section class="space-y-2" aria-label={m.client_home_title()}>
			<dl class="metric-strip lg:grid-cols-5">
				<div class="metric-cell"><dt class="metric-label">{m.client_kpi_researchers()}<HelpHint text={m.client_help_researchers()} /></dt><dd class="metric-value">{count(summary.investigadores)}</dd></div>
				<div class="metric-cell"><dt class="metric-label">{m.client_kpi_publications()}<HelpHint text={m.client_help_publications()} /></dt><dd class="metric-value">{count(summary.publicaciones)}</dd></div>
				<div class="metric-cell"><dt class="metric-label">{m.client_kpi_citations()}</dt><dd class="metric-value">{count(summary.citas_scholar)}</dd></div>
				<div class="metric-cell">
					<dt class="metric-label">{m.client_kpi_median_h()}<HelpHint text={`${m.client_help_median()} ${m.client_help_h_index()}`} /></dt>
					<dd class="metric-value">{count(summary.indice_h_mediano, 1)}</dd>
					<dd class="metric-hint">{m.client_kpi_median_h_hint()}</dd>
				</div>
				<div class="metric-cell">
					<dt class="metric-label">{m.client_kpi_collaborations()}</dt>
					<dd class="metric-value">{count(summary.colaboraciones)}</dd>
					<dd class="metric-hint">{m.client_kpi_collaborations_hint({ count: count(summary.investigadores_conectados) })}</dd>
				</div>
			</dl>
			<div class="space-y-0.5 text-xs text-gray-500">
				{#if summary.indicadores_calculados_el}<p>{m.client_source_indicators({ date: longDate(summary.indicadores_calculados_el) })}</p>{/if}
				<p>{summary.scholar_recuperado_el ? m.client_source_scholar({ date: longDate(summary.scholar_recuperado_el) }) : m.client_source_scholar_plain()}</p>
				<p>{summary.colaboracion_actualizada_el ? m.client_source_network({ date: longDate(summary.colaboracion_actualizada_el) }) : m.client_source_network_plain()}</p>
			</div>
		</section>

		<section class="surface" aria-labelledby="per-year-heading">
			<div class="surface-header">
				<h2 id="per-year-heading" class="section-title">{m.client_per_year_title()}</h2>
				{#if years.length}
					<p class="section-description">{m.client_per_year_range({ from: years[0].year, to: years[years.length - 1].year })}</p>
				{/if}
			</div>
			<div class="surface-body">
				{#if years.length === 0}
					<p class="text-sm text-gray-600">{m.client_per_year_empty()}</p>
				{:else}
					<!-- Wide screens: one column per year. Phones and tablets: one row per year, so every year stays readable without
					     scrolling sideways. Both drawings are decorative; the table below carries the data. -->
					<div class="hidden h-56 items-end gap-1 md:flex" aria-hidden="true">
						{#each years as item (item.year)}
							<div class="flex h-full min-w-0 flex-1 flex-col items-center justify-end" title={barLabel(item.year, item.publications)}>
								<span class="mb-1 text-[10px] tabular-nums text-gray-600">{count(item.publications)}</span>
								<span class="block w-full max-w-10 rounded-t {item.year === currentYear ? 'border border-dashed border-indigo-500 bg-indigo-200' : 'bg-indigo-500'}" style="height: {(item.publications / maxYear) * 80}%"></span>
								<span class="mt-1 text-[10px] tabular-nums {item.year === currentYear ? 'font-semibold text-indigo-800' : 'text-gray-500'}">{item.year}{item.year === currentYear ? '*' : ''}</span>
							</div>
						{/each}
					</div>
					<ul class="space-y-1 md:hidden" aria-hidden="true">
						{#each years as item (item.year)}
							<li class="grid grid-cols-[3.25rem_minmax(0,1fr)_3.5rem] items-center gap-2 text-xs">
								<span class="tabular-nums {item.year === currentYear ? 'font-semibold text-indigo-800' : 'text-gray-600'}">{item.year}{item.year === currentYear ? '*' : ''}</span>
								<span class="data-bar"><span style="width: {(item.publications / maxYear) * 100}%; opacity: {item.year === currentYear ? 0.45 : 1}"></span></span>
								<span class="text-right tabular-nums text-gray-700">{count(item.publications)}</span>
							</li>
						{/each}
					</ul>
					{#if years.some((item) => item.year === currentYear)}
						<p class="mt-3 text-xs text-gray-500">{m.client_per_year_partial({ year: currentYear })}</p>
					{/if}
					<p class="mt-1 text-xs text-gray-500">{m.client_source_catalogue()}</p>
					<table class="sr-only">
						<caption>{m.client_per_year_title()}</caption>
						<thead><tr><th scope="col">{m.client_col_year()}</th><th scope="col">{m.client_col_publications()}</th></tr></thead>
						<tbody>
							{#each years as item (item.year)}
								<tr><th scope="row">{item.year === currentYear ? m.client_per_year_partial_year({ year: item.year }) : item.year}</th><td>{count(item.publications)}</td></tr>
							{/each}
						</tbody>
					</table>
				{/if}
			</div>
		</section>

		<section class="surface" aria-labelledby="top-researchers-heading">
			<div class="surface-header">
				<h2 id="top-researchers-heading" class="section-title">{m.client_top_title()}</h2>
				<p class="section-description">{m.client_top_description()}</p>
			</div>
			{#if topResearchers.length === 0}
				<p class="empty-state border-0">{m.client_top_empty()}</p>
			{:else}
				<DataScroll>
					<table class="data-table stacked-rows" aria-label={m.client_top_title()}>
						<thead>
							<tr>
								<th class="w-10" scope="col">#</th>
								<th scope="col">{m.client_col_researcher()}</th>
								<th class="num" scope="col">{m.client_col_h()}<HelpHint text={m.client_help_h_index()} /></th>
								<th class="num" scope="col">{m.client_col_citations()}</th>
								<th class="num" scope="col">{m.client_col_publications()}<HelpHint text={m.client_help_researcher_publications()} /></th>
							</tr>
						</thead>
						<tbody>
							{#each topResearchers as researcher, i (researcher.id)}
								<tr>
									<td class="stacked-rank tabular-nums text-gray-500">{i + 1}</td>
									<th class="font-normal" scope="row">
										<a href="/authors/{researcher.id}?from=/inicio&fromLabel={encodeURIComponent(m.nav_client_home())}" class="font-medium text-indigo-700 hover:underline">{displayName(researcher.nombre)}</a>
									</th>
									<td class="num font-semibold text-gray-950" data-label={m.client_col_h()}>{count(researcher.indice_h)}</td>
									<td class="num text-gray-700" data-label={m.client_col_citations()}>{count(researcher.citas)}</td>
									<td class="num text-gray-700" data-label={m.client_col_publications()}>{count(researcher.publicaciones)}</td>
								</tr>
							{/each}
						</tbody>
					</table>
				</DataScroll>
			{/if}
		</section>

		{#if summary.atencion.publicaciones_con_atencion > 0}
			<ClientAttention summary={summary.atencion} backLabel={m.nav_client_home()} />
		{/if}
	{/if}
</div>
