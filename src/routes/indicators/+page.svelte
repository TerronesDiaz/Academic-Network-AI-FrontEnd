<script lang="ts">
	import { browser } from '$app/environment';
	import { goto } from '$app/navigation';
	import { untrack } from 'svelte';
	import { auth } from '$lib/auth';
	import { role } from '$lib/role';
	import { listIndicators, getIndicatorSummary, getClientSummary } from '$lib/api/client';
	import type { ClientSummary, IndicatorRow, IndicatorSummary } from '$lib/api/types';
	import * as m from '$lib/paraglide/messages.js';
	import { formatDate, formatNumber } from '$lib/i18n/format';
	import { userError } from '$lib/i18n/errors';
	import { handleTabKeydown } from '$lib/tabs';
	import StatusMessage from '$lib/components/StatusMessage.svelte';
	import LoadingNotice from '$lib/components/LoadingNotice.svelte';
	import HelpHint from '$lib/components/HelpHint.svelte';
	import DataScroll from '$lib/components/DataScroll.svelte';
	import { displayName } from '$lib/names';

	let indicators = $state<IndicatorRow[]>([]);
	let summary = $state<IndicatorSummary | null>(null);
	let total = $state(0);
	let limit = $state(100);
	let offset = $state(0);
	// The general summary, the ranking and the full table load independently: a failure of one keeps the others
	// visible, and each offers its own retry.
	let summaryLoading = $state(true);
	let summaryError = $state('');
	let tableLoading = $state(false);
	let tableError = $state('');
	let summarySeq = 0;
	let tableSeq = 0;
	let clientSeq = 0;
	let activeTab = $state<'summary' | 'table'>('summary');
	let clientView = $derived($role.clientView);
	// The simplified views read the same summary as their home page, so researchers, publications and the
	// Google Scholar ranking show the same figures on both pages.
	let clientSummary = $state<ClientSummary | null>(null);
	let clientError = $state('');
	let clientLoading = $state(false);

	type IndicatorSortKey = 'canonical_name' | 'total_publications' | 'total_citations' | 'h_index' | 'i10_index' | 'pagerank' | 'betweenness_centrality' | 'clustering_coeff';

	const backendField: Record<IndicatorSortKey, string> = {
		canonical_name: 'canonical_name',
		total_publications: 'total_publications',
		total_citations: 'total_citations',
		h_index: 'h_index',
		i10_index: 'i10_index',
		pagerank: 'pagerank',
		betweenness_centrality: 'betweenness_centrality',
		clustering_coeff: 'clustering_coeff',
	};

	let sortKey = $state<IndicatorSortKey>('h_index');
	let sortDir = $state<'asc' | 'desc'>('desc');

	function toggleSort(key: IndicatorSortKey) {
		if (sortKey === key) {
			sortDir = sortDir === 'asc' ? 'desc' : 'asc';
		} else {
			sortKey = key;
			sortDir = 'desc';
		}
		offset = 0;
		void fetchTable();
	}

	function sortIndicator(key: IndicatorSortKey) {
		if (sortKey !== key) return '';
		return sortDir === 'asc' ? ' \u2191' : ' \u2193';
	}

	$effect(() => {
		if (browser && !$auth) goto('/login');
	});

	function fetchData() {
		if (clientView) {
			void fetchClientSummary();
			return;
		}
		void fetchSummary();
		void fetchTable();
	}

	/** General summary and the H-index ranking it contains (administrators). */
	async function fetchSummary() {
		const seq = ++summarySeq;
		summaryLoading = true;
		summaryError = '';
		try {
			const data = await getIndicatorSummary({ top_n: 10 });
			if (seq !== summarySeq) return;
			summary = data;
		} catch (e) {
			if (seq !== summarySeq) return;
			summary = null;
			summaryError = userError(e, m.indicators_summary_load_error());
		} finally {
			if (seq === summarySeq) summaryLoading = false;
		}
	}

	/** One page of the full indicators table (administrators). */
	async function fetchTable() {
		const seq = ++tableSeq;
		tableLoading = true;
		tableError = '';
		try {
			const sortParam = sortDir === 'desc' ? `-${backendField[sortKey]}` : backendField[sortKey];
			const data = await listIndicators({ limit, offset, sort: sortParam });
			if (seq !== tableSeq) return;
			indicators = data.items;
			total = data.total;
		} catch (e) {
			if (seq !== tableSeq) return;
			tableError = userError(e, m.indicators_table_load_error());
		} finally {
			if (seq === tableSeq) tableLoading = false;
		}
	}

	async function fetchClientSummary() {
		const seq = ++clientSeq;
		clientLoading = true;
		clientError = '';
		try {
			const data = await getClientSummary();
			if (seq !== clientSeq) return;
			clientSummary = data;
		} catch (e) {
			if (seq !== clientSeq) return;
			clientSummary = null;
			clientError = userError(e, m.indicators_summary_load_error());
		} finally {
			if (seq === clientSeq) clientLoading = false;
		}
	}

	$effect(() => {
		// Initial load only; sorting and paging call fetchData explicitly.
		if (browser && $auth) untrack(() => fetchData());
	});

	const tabNames = ['summary', 'table'] as const;

	// The simplified view says "No disponible" for a missing value; the internal tables keep the compact dash.
	function missing() {
		return clientView ? m.common_not_available() : '—';
	}

	function fmtNum(v: unknown, digits = 0) {
		if (v == null) return missing();
		const n = Number(v);
		return isNaN(n) ? String(v) : formatNumber(n, { maximumFractionDigits: digits });
	}

	function fmtCell(value: unknown) {
		if (value == null) return missing();
		if (typeof value === 'number') return formatNumber(value);
		return String(value);
	}

	const displayColumns = [
		'author_name',
		'total_publications',
		'h_index',
		'scholar_h_index',
		'openalex_h_index',
		'i10_index',
		'scholar_i10_index',
		'openalex_i10_index',
		'scholar_citations',
		'openalex_citations',
		'pagerank',
		'betweenness_centrality',
		'clustering_coeff'
	];

	const columnLabels: Record<string, string> = {
		author_name: m.authors_name(),
		total_publications: m.publications_title(),
		h_index: m.indicators_h_computed(),
		scholar_h_index: m.indicators_scholar_h_short(),
		openalex_h_index: m.indicators_openalex_h_short(),
		i10_index: 'i10',
		scholar_i10_index: m.indicators_scholar_i10_short(),
		openalex_i10_index: m.indicators_openalex_i10_short(),
		scholar_citations: m.indicators_scholar_citations_short(),
		openalex_citations: m.indicators_openalex_citations_short(),
		pagerank: 'PageRank',
		betweenness_centrality: m.indicators_betweenness(),
		clustering_coeff: m.indicators_clustering(),
	};

	const columnSortKey: Record<string, IndicatorSortKey | null> = {
		author_name: 'canonical_name',
		total_publications: 'total_publications',
		h_index: 'h_index',
		scholar_h_index: null,
		openalex_h_index: null,
		i10_index: 'i10_index',
		scholar_i10_index: null,
		openalex_i10_index: null,
		scholar_citations: null,
		openalex_citations: null,
		pagerank: 'pagerank',
		betweenness_centrality: 'betweenness_centrality',
		clustering_coeff: 'clustering_coeff',
	};

	const networkColumns = new Set(['pagerank', 'betweenness_centrality', 'clustering_coeff']);

	function fmtCol(col: string, value: unknown) {
		if (value == null) return missing();
		if (typeof value === 'number' && networkColumns.has(col)) {
			return formatNumber(value, { minimumFractionDigits: 4, maximumFractionDigits: 4 });
		}
		return fmtCell(value);
	}

	function num(row: IndicatorRow, key: string) {
		const value = (row as Record<string, unknown>)[key];
		return typeof value === 'number' ? value : null;
	}

	let clientTop = $derived((clientSummary?.top_investigadores ?? []).slice(0, 10));
	let clientMaxH = $derived(Math.max(1, ...clientTop.map((row) => row.indice_h ?? 0)));

	function longDate(value: string | null | undefined) {
		return value ? formatDate(value, { dateStyle: 'long' }) : '';
	}
	let topMaxH = $derived(Math.max(1, ...(summary?.top_h_index ?? []).map((row) => num(row, 'h_index') ?? 0)));
</script>

<svelte:head><title>{m.indicators_title()} · AcademicNetwork</title></svelte:head>

<div class="app-page" aria-busy={clientView ? clientLoading : summaryLoading || tableLoading}>
	<header class="page-header">
		<h1 class="page-heading">{m.indicators_title()}</h1>
		{#if !clientView}<a href="/indicators/altmetrics" class="btn-secondary">{m.altmetrics_title()}</a>{/if}
	</header>
	{#if !clientView}
	<div class="tabs" role="tablist" aria-label={m.indicators_views()}>
		{#each tabNames as name (name)}
			<button
				id="indicators-tab-{name}"
				role="tab"
				type="button"
				aria-selected={activeTab === name}
				aria-controls="indicators-panel"
				tabindex={activeTab === name ? 0 : -1}
				class="tab {activeTab === name ? 'tab-active' : ''}"
				onclick={() => (activeTab = name)}
				onkeydown={(event) => void handleTabKeydown(event, tabNames, activeTab, (next) => (activeTab = next), 'indicators')}
			>{name === 'summary' ? m.indicators_summary() : m.indicators_all()}</button>
		{/each}
	</div>
	{/if}

	{#snippet summarySkeleton()}
		<LoadingNotice />
		<div class="metric-strip animate-pulse" aria-hidden="true">
			{#each Array(4) as _}
				<div class="metric-cell">
					<div class="mb-2 h-3 w-24 rounded bg-gray-100"></div>
					<div class="h-7 w-16 rounded bg-gray-200"></div>
				</div>
			{/each}
		</div>
	{/snippet}

	{#if clientView}
		{#if clientLoading}
			{@render summarySkeleton()}
		{:else if clientError}
			<StatusMessage message={clientError} onretry={() => void fetchClientSummary()} />
		{:else if clientSummary}
			<section class="space-y-2" aria-label={m.indicators_title()}>
				<dl class="metric-strip lg:grid-cols-5">
					<div class="metric-cell"><dt class="metric-label">{m.client_kpi_researchers()}<HelpHint text={m.client_help_researchers()} /></dt><dd class="metric-value">{fmtNum(clientSummary.investigadores)}</dd></div>
					<div class="metric-cell"><dt class="metric-label">{m.client_kpi_publications()}<HelpHint text={m.client_help_publications()} /></dt><dd class="metric-value">{fmtNum(clientSummary.publicaciones)}</dd></div>
					<div class="metric-cell">
						<dt class="metric-label">{m.client_indicators_citations()}</dt>
						<dd class="metric-value">{fmtNum(clientSummary.citas_scholar)}</dd>
					</div>
					<div class="metric-cell">
						<dt class="metric-label">{m.client_indicators_h_average()}<HelpHint text={m.client_help_h_index()} /></dt>
						<dd class="metric-value">{fmtNum(clientSummary.indice_h_promedio, 1)}</dd>
						<dd class="metric-hint">{m.client_help_average_short()}</dd>
					</div>
					<div class="metric-cell">
						<dt class="metric-label">{m.client_indicators_h_median()}<HelpHint text={m.client_help_median()} /></dt>
						<dd class="metric-value">{fmtNum(clientSummary.indice_h_mediano, 1)}</dd>
						<dd class="metric-hint">{m.client_help_median_short()}</dd>
					</div>
				</dl>
				<div class="space-y-0.5 text-xs text-gray-500">
					{#if clientSummary.indicadores_calculados_el}<p>{m.client_source_indicators({ date: longDate(clientSummary.indicadores_calculados_el) })}</p>{/if}
					<p>{clientSummary.scholar_recuperado_el ? m.client_source_scholar({ date: longDate(clientSummary.scholar_recuperado_el) }) : m.client_source_scholar_plain()}</p>
				</div>
			</section>

			<section class="surface" aria-labelledby="client-top-h-heading">
				<div class="surface-header">
					<h2 id="client-top-h-heading" class="section-title">{m.client_top_title()}</h2>
					<p class="section-description">{m.client_top_description()}</p>
				</div>
				{#if clientTop.length === 0}
					<p class="empty-state border-0">{m.client_top_empty()}</p>
				{:else}
					<DataScroll>
						<table class="data-table stacked-rows" aria-label={m.client_top_title()}>
							<thead>
								<tr>
									<th class="w-10" scope="col">#</th>
									<th scope="col">{m.client_col_researcher()}</th>
									<th class="sm:min-w-48" scope="col">{m.client_col_h()}<HelpHint text={m.client_help_h_index()} /></th>
									<th class="num" scope="col">{m.client_col_citations()}</th>
									<th class="num" scope="col">{m.client_col_publications()}<HelpHint text={m.client_help_researcher_publications()} /></th>
								</tr>
							</thead>
							<tbody>
								{#each clientTop as row, i (row.id)}
									<tr>
										<td class="stacked-rank tabular-nums text-gray-500">{i + 1}</td>
										<th class="font-normal" scope="row">
											<a href="/authors/{row.id}?from=/indicators&fromLabel={encodeURIComponent(m.indicators_title())}" class="font-medium text-indigo-700 hover:underline">{displayName(row.nombre)}</a>
										</th>
										<td data-label={m.client_col_h()}>
											<div class="contents sm:flex sm:items-center sm:gap-3">
												<span class="font-semibold tabular-nums text-gray-950 sm:w-8 sm:text-right">{fmtNum(row.indice_h)}</span>
												<div class="data-bar hidden sm:block"><span style="width: {((row.indice_h ?? 0) / clientMaxH) * 100}%"></span></div>
											</div>
										</td>
										<td class="num text-gray-700" data-label={m.client_col_citations()}>{fmtNum(row.citas)}</td>
										<td class="num text-gray-700" data-label={m.client_col_publications()}>{fmtNum(row.publicaciones)}</td>
									</tr>
								{/each}
							</tbody>
						</table>
					</DataScroll>
				{/if}
			</section>
		{/if}
	{:else}
		<div id="indicators-panel" role="tabpanel" aria-labelledby="indicators-tab-{activeTab}" class="space-y-5">
		{#if activeTab === 'summary' && summaryLoading}
			{@render summarySkeleton()}
		{:else if activeTab === 'summary' && summaryError}
			<StatusMessage message={summaryError} onretry={() => void fetchSummary()} />
		{:else if activeTab === 'summary' && summary}
			<div class="grid gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
				<dl class="metric-strip sm:grid-cols-2 lg:grid-cols-2">
					<div class="metric-cell"><dt class="metric-label">{m.indicators_researchers_with_indicators()}</dt><dd class="metric-value">{fmtNum(summary.authors)}</dd></div>
					<div class="metric-cell"><dt class="metric-label">{m.indicators_total_publications()}</dt><dd class="metric-value">{fmtNum(summary.distinct_publications)}</dd></div>
					<div class="metric-cell">
						<dt class="metric-label">{m.indicators_publication_sum()}<HelpHint text={m.indicators_publication_sum_help()} /></dt>
						<dd class="metric-value">{fmtNum(summary.total_publications)}</dd>
					</div>
				</dl>

				<div class="data-shell">
					<table class="data-table">
						<caption class="sr-only">{m.indicators_summary()}</caption>
						<thead>
							<tr>
								<th scope="col"><span class="sr-only">{m.indicators_general()}</span></th>
								<th class="num" scope="col">Google Scholar</th>
								<th class="num" scope="col">OpenAlex</th>
							</tr>
						</thead>
						<tbody>
							<tr>
								<th class="font-medium text-gray-700" scope="row">{m.indicators_citations()}</th>
								<td class="num text-lg font-semibold text-gray-950">{fmtNum(summary.total_citations_scholar)}</td>
								<td class="num text-lg font-semibold text-gray-950">{fmtNum(summary.total_citations_openalex)}</td>
							</tr>
							<tr>
								<th class="font-medium text-gray-700" scope="row">{m.indicators_h_average()}</th>
								<td class="num text-lg font-semibold text-gray-950">{fmtNum(summary.average_scholar_h_index, 1)}</td>
								<td class="num text-lg font-semibold text-gray-950">{fmtNum(summary.average_openalex_h_index, 1)}</td>
							</tr>
							<tr>
								<th class="font-medium text-gray-700" scope="row">{m.indicators_h_median()}</th>
								<td class="num text-lg font-semibold text-gray-950">{fmtNum(summary.median_scholar_h_index, 1)}</td>
								<td class="num text-lg font-semibold text-gray-950">{fmtNum(summary.median_openalex_h_index, 1)}</td>
							</tr>
						</tbody>
					</table>
				</div>
			</div>

			<section class="surface" aria-labelledby="top-h-heading">
				<div class="surface-header">
					<h2 id="top-h-heading" class="section-title">{m.indicators_top_h()}</h2>
					<p class="section-description">{m.indicators_top_h_help()}</p>
				</div>
				{#if summary.top_h_index.length === 0}
					<p class="empty-state border-0">{m.indicators_empty()}</p>
				{:else}
					<DataScroll>
						<table class="data-table" aria-label={m.indicators_top_list()}>
							<thead>
								<tr>
									<th class="w-10" scope="col">#</th>
									<th scope="col">{m.authors_name()}</th>
									<th class="min-w-48" scope="col">{m.indicators_h_computed()}</th>
									<th class="num" scope="col">{m.indicators_scholar_h_short()}</th>
									<th class="num" scope="col">{m.indicators_openalex_h_short()}</th>
									<th class="num" scope="col">{m.indicators_scholar_citations_short()}</th>
									<th class="num" scope="col">{m.indicators_openalex_citations_short()}</th>
									<th class="num" scope="col">{m.publications_title()}</th>
								</tr>
							</thead>
							<tbody>
								{#each summary.top_h_index as row, i}
									{@const h = num(row, 'h_index')}
									<tr>
										<td class="tabular-nums text-gray-500">{i + 1}</td>
										<th class="font-normal" scope="row">
											<a href="/authors/{(row as Record<string, unknown>).author_id}?from=/indicators&fromLabel={encodeURIComponent(m.indicators_title())}" class="font-medium text-indigo-700 hover:underline">{displayName(row.author_name)}</a>
										</th>
										<td>
											<div class="flex items-center gap-3" title="{m.indicators_h_computed()}: {fmtNum(h)}">
												<span class="w-8 text-right font-semibold tabular-nums text-gray-950">{fmtNum(h)}</span>
												<div class="data-bar"><span style="width: {((h ?? 0) / topMaxH) * 100}%"></span></div>
											</div>
										</td>
										<td class="num text-gray-700">{fmtNum(num(row, 'scholar_h_index'))}</td>
										<td class="num text-gray-700">{fmtNum(num(row, 'openalex_h_index'))}</td>
										<td class="num text-gray-700">{fmtNum(num(row, 'scholar_citations'))}</td>
										<td class="num text-gray-700">{fmtNum(num(row, 'openalex_citations'))}</td>
										<td class="num text-gray-700">{fmtNum(num(row, 'total_publications'))}</td>
									</tr>
								{/each}
							</tbody>
						</table>
					</DataScroll>
				{/if}
			</section>
		{:else if activeTab === 'table'}
			{#if tableLoading && indicators.length === 0}
				<LoadingNotice />
				<div class="h-24 animate-pulse rounded bg-gray-100" aria-hidden="true"></div>
			{:else if tableError}
				<StatusMessage message={tableError} onretry={() => void fetchTable()} />
			{:else if indicators.length === 0}
				<div class="empty-state">
					<p>{m.indicators_empty()}</p>
				</div>
			{:else}
				<p class="text-sm text-gray-600">{m.indicators_showing({ shown: indicators.length, total })}</p>
				<div class="data-shell">
					<DataScroll>
						<table class="data-table" aria-label={m.indicators_all_list()}>
							<thead>
								<tr>
									{#each displayColumns as col}
										{@const sk = columnSortKey[col]}
										<th
											class="whitespace-nowrap {col === 'author_name' ? 'sticky left-0 z-10 bg-gray-50' : 'num'} {sk ? 'cursor-pointer select-none hover:text-gray-900' : ''} {sk && sortKey === sk ? 'text-indigo-700' : ''}"
											scope="col"
											aria-sort={sk && sortKey === sk ? (sortDir === 'asc' ? 'ascending' : 'descending') : undefined}
										>
											{#if sk}
												<button class="uppercase tracking-wide" onclick={() => toggleSort(sk)}>{columnLabels[col] ?? col}{sortIndicator(sk)}</button>
											{:else}
												{columnLabels[col] ?? col}
											{/if}
										</th>
									{/each}
								</tr>
							</thead>
							<tbody>
								{#each indicators as row}
									<tr class="group">
										{#each displayColumns as col}
											{@const val = (row as Record<string, unknown>)[col]}
											{#if col === 'author_name'}
												<th class="sticky left-0 z-10 whitespace-nowrap bg-white font-normal group-hover:bg-gray-50" scope="row">
													<a href="/authors/{(row as Record<string, unknown>).author_id}?from=/indicators&fromLabel={encodeURIComponent(m.indicators_title())}" class="font-medium text-indigo-700 hover:underline">{displayName(String(val ?? ''))}</a>
												</th>
											{:else}
												<td class="num {col === 'h_index' ? 'font-semibold text-gray-950' : 'text-gray-700'}">{fmtCol(col, val)}</td>
											{/if}
										{/each}
									</tr>
								{/each}
							</tbody>
						</table>
					</DataScroll>
				</div>
				<div class="flex items-center justify-between">
					<button onclick={() => { offset = Math.max(0, offset - limit); void fetchTable(); }} disabled={offset === 0 || tableLoading} class="btn-secondary">{m.common_previous()}</button>
					<span class="text-sm text-gray-600">{m.common_page_of({ page: Math.floor(offset / limit) + 1, total: Math.ceil(total / limit) || 1 })}</span>
					<button onclick={() => { offset = offset + limit; void fetchTable(); }} disabled={offset + limit >= total || tableLoading} class="btn-secondary">{m.common_next()}</button>
				</div>
			{/if}
		{/if}
		</div>
	{/if}
</div>
