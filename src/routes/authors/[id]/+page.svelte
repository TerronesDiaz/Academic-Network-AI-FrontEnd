<script lang="ts">
	import { page } from '$app/stores';
	import { browser } from '$app/environment';
	import { goto } from '$app/navigation';
	import { untrack } from 'svelte';
	import { MediaQuery } from 'svelte/reactivity';
	import { auth } from '$lib/auth';
	import { getAuthor, getAuthorPublications, getAuthorCoauthors, getAuthorIndicatorHistory, getClientAuthorAttention } from '$lib/api/client';
	import type { Author, AuthorPublication, ClientAttentionSummary, Coauthor } from '$lib/api/types';
	import { role } from '$lib/role';
	import ClientAttention from '$lib/components/ClientAttention.svelte';
	import SortHeader from '$lib/components/SortHeader.svelte';
	import StatusMessage from '$lib/components/StatusMessage.svelte';
	import LoadingNotice from '$lib/components/LoadingNotice.svelte';
	import HelpHint from '$lib/components/HelpHint.svelte';
	import DataScroll from '$lib/components/DataScroll.svelte';
	import { displayName, titleAbbreviatedAtSource } from '$lib/names';
	import * as m from '$lib/paraglide/messages.js';
	import { formatCount, formatDate, formatNumber } from '$lib/i18n/format';
	import { userError } from '$lib/i18n/errors';
	import { handleTabKeydown } from '$lib/tabs';
	import { pathWithQuery, positiveInt, resolveBack, withBack } from '$lib/navigation';

	type PubSortKey = 'title' | 'publication_year' | 'venue' | 'citations_count' | 'author_position';
	type TabName = 'publications' | 'coauthors' | 'indicators';

	// The publications tab loads this many rows at a time; "Cargar más" appends the next page in the same order.
	// Phones load shorter batches so the stacked list stays quick to scroll through.
	const narrowScreen = new MediaQuery('width < 40rem', false);
	let pubPage = $derived(narrowScreen.current ? 25 : 100);
	// Restoring a long list on return stops here; the reader can keep loading from that point.
	const MAX_RESTORE = 2000;
	const DEFAULT_SORT_KEY: PubSortKey = 'publication_year';
	const DEFAULT_SORT_DIR = 'desc';

	// The researcher every response must belong to; responses for a previous researcher are discarded.
	let authorId = $state(Number($page.params.id));
	let author = $state<Author | null>(null);
	let authorLoading = $state(true);
	let authorError = $state('');

	let publications = $state<AuthorPublication[]>([]);
	let pubTotal = $state(0);
	let pubLoading = $state(true);
	let pubError = $state('');
	let pubLoadingMore = $state(false);
	let pubMoreError = $state('');
	// When returning asked for more rows than MAX_RESTORE, how many were restored (0: nothing to announce).
	let restoreCapped = $state(0);
	// Only the latest publications request (first page, new sort or next page) may update rows, error and loading.
	let pubSeq = 0;

	let coauthors = $state<Coauthor[]>([]);
	let coLoading = $state(true);
	let coError = $state('');

	let indicatorHistory = $state<Record<string, unknown>[]>([]);
	let historyError = $state('');

	let activeTab = $state<TabName>('publications');
	let pubSortKey = $state<PubSortKey>('publication_year');
	let pubSortDir = $state<'asc' | 'desc'>('desc');
	let attention = $state<ClientAttentionSummary | null>(null);
	let clientView = $derived($role.clientView);

	let backUrl = $state('/authors');
	let backLabel = $state(m.common_back_to({ target: m.authors_title() }));

	$effect(() => {
		// The stored way back keeps the origin's full address (filters, sort, page, tab) so returning restores it.
		const back = resolveBack($page.url);
		if (back) {
			backUrl = back.from;
			backLabel = back.label ? m.common_back_to({ target: back.label }) : m.common_back();
		} else {
			backUrl = '/authors';
			backLabel = m.common_back_to({ target: m.authors_title() });
		}
	});

	$effect(() => {
		if (browser && !$auth) goto('/login');
	});

	async function loadAuthor(id: number) {
		authorLoading = true;
		authorError = '';
		try {
			const data = await getAuthor(id);
			if (id !== authorId) return;
			author = data;
		} catch (e) {
			if (id !== authorId) return;
			authorError = userError(e, m.author_load_error());
		} finally {
			if (id === authorId) authorLoading = false;
		}
	}

	/** Loads the first page (or the next one when `append`); true when the response was applied. */
	async function fetchPublications(id: number = authorId, append = false): Promise<boolean> {
		const seq = ++pubSeq;
		const sortParam = pubSortDir === 'desc' ? `-${pubSortKey}` : pubSortKey;
		const offset = append ? publications.length : 0;
		pubMoreError = '';
		restoreCapped = 0;
		if (append) {
			pubLoadingMore = true;
		} else {
			pubLoading = true;
			pubLoadingMore = false;
			pubError = '';
		}
		const current = () => seq === pubSeq && id === authorId;
		try {
			const pubData = await getAuthorPublications(id, { sort: sortParam, limit: pubPage, offset });
			if (!current()) return false;
			if (append) {
				// Same sort and an offset equal to the rows already shown: the next page continues the order.
				const seen = new Set(publications.map((item) => item.id));
				publications = [...publications, ...pubData.items.filter((item) => !seen.has(item.id))];
			} else {
				publications = pubData.items;
			}
			pubTotal = pubData.total;
			return true;
		} catch (e) {
			if (!current()) return false;
			if (append) pubMoreError = userError(e, m.author_load_more_error());
			else pubError = userError(e, m.author_publications_load_error());
			return false;
		} finally {
			if (current()) {
				pubLoading = false;
				pubLoadingMore = false;
			}
		}
	}

	function loadMorePublications() {
		if (pubLoading || pubLoadingMore || publications.length >= pubTotal) return;
		void fetchPublications(authorId, true).then((applied) => {
			if (applied) syncUrl();
		});
	}

	/**
	 * First page, then further pages until the count the reader had loaded before leaving is shown again.
	 * A newer request (another sort, another researcher) ends the restoration.
	 */
	async function restorePublications(id: number, target: number) {
		if (!(await fetchPublications(id))) return;
		const goal = Math.min(target, MAX_RESTORE);
		while (id === authorId && publications.length < goal && publications.length < pubTotal) {
			const before = publications.length;
			if (!(await fetchPublications(id, true)) || publications.length === before) return;
		}
		// The reader had more rows loaded than are restored at once: say so instead of cutting silently.
		if (id === authorId && target > MAX_RESTORE && publications.length < pubTotal && publications.length < target) {
			restoreCapped = publications.length;
		}
	}

	/**
	 * Keeps the open tab, the sort and how many publications are loaded in this page's URL, so links out of
	 * the page (which carry this URL as their way back) return to the same view.
	 */
	function syncUrl() {
		const url = new URL($page.url);
		if (activeTab === 'publications') url.searchParams.delete('tab');
		else url.searchParams.set('tab', activeTab);
		if (pubSortKey === DEFAULT_SORT_KEY && pubSortDir === DEFAULT_SORT_DIR) url.searchParams.delete('sort');
		else url.searchParams.set('sort', pubSortDir === 'desc' ? `-${pubSortKey}` : pubSortKey);
		if (publications.length > pubPage) url.searchParams.set('shown', String(publications.length));
		else url.searchParams.delete('shown');
		if (url.search === $page.url.search) return;
		void goto(pathWithQuery(url), { replaceState: true, keepFocus: true, noScroll: true });
	}

	function setTab(name: TabName) {
		activeTab = name;
		syncUrl();
	}

	/** Tab, sort and loaded count from the URL; anything unknown falls back to the defaults. */
	function readViewState(url: URL) {
		const tab = url.searchParams.get('tab');
		activeTab = tab && (tabNames as readonly string[]).includes(tab) ? (tab as TabName) : 'publications';
		const sort = url.searchParams.get('sort') ?? '';
		const desc = sort.startsWith('-');
		const key = desc ? sort.slice(1) : sort;
		if (pubSortCols.some((col) => col.key === key)) {
			pubSortKey = key as PubSortKey;
			pubSortDir = desc ? 'desc' : 'asc';
		} else {
			pubSortKey = DEFAULT_SORT_KEY;
			pubSortDir = DEFAULT_SORT_DIR;
		}
		return positiveInt(url.searchParams.get('shown'), pubPage);
	}

	async function fetchCoauthors(id: number = authorId) {
		coLoading = true;
		coError = '';
		try {
			const data = await getAuthorCoauthors(id);
			if (id !== authorId) return;
			coauthors = data;
		} catch (e) {
			if (id !== authorId) return;
			coError = userError(e, m.author_coauthors_load_error());
		} finally {
			if (id === authorId) coLoading = false;
		}
	}

	async function fetchHistory(id: number) {
		historyError = '';
		try {
			const data = await getAuthorIndicatorHistory(id);
			if (id === authorId) indicatorHistory = data;
		} catch (e) {
			if (id === authorId) historyError = userError(e, m.author_load_error());
		}
	}

	async function fetchAttention(id: number) {
		try {
			const data = await getClientAuthorAttention(id);
			if (id === authorId) attention = data;
		} catch {
			// Online attention is complementary; without it the section is simply not shown.
		}
	}

	// Each section loads on its own: a failed secondary request never hides what loaded fine.
	function loadAll(id: number, shown = pubPage) {
		authorId = id;
		author = null;
		publications = [];
		pubTotal = 0;
		coauthors = [];
		indicatorHistory = [];
		attention = null;
		void loadAuthor(id);
		void restorePublications(id, shown);
		void fetchCoauthors(id);
		if (clientView) void fetchAttention(id);
		else void fetchHistory(id);
	}

	// Only a change of researcher reloads the page; updating this page's own query (tab, sort, count) does not.
	let loadedId: number | null = null;
	$effect(() => {
		if (browser && $auth) {
			const id = Number($page.params.id);
			const url = $page.url;
			untrack(() => {
				if (id === loadedId) return;
				loadedId = id;
				loadAll(id, readViewState(url));
			});
		}
	});

	function togglePubSort(key: PubSortKey) {
		if (pubSortKey === key) {
			pubSortDir = pubSortDir === 'asc' ? 'desc' : 'asc';
		} else {
			pubSortKey = key;
			pubSortDir = 'asc';
		}
		void fetchPublications().then((applied) => {
			if (applied) syncUrl();
		});
	}

	const staffPubSortCols: { key: PubSortKey; label: string }[] = [
		{ key: 'title',            label: m.publications_title_column() },
		{ key: 'publication_year', label: m.publications_year() },
		{ key: 'venue',            label: m.publications_venue() },
		{ key: 'citations_count',  label: 'OpenAlex' },
	];
	// Clients see one citation source (Google Scholar) per publication.
	let pubSortCols = $derived(
		clientView
			? staffPubSortCols
					.filter((col) => col.key !== 'citations_count')
					.map((col) => (col.key === 'venue' ? { ...col, label: m.client_pub_journal() } : col))
			: staffPubSortCols
	);

	function backLabelForHere() {
		const name = displayName(author?.canonical_name);
		return clientView ? name : 'Author: ' + name;
	}

	// Links out of this page return here, keeping this page's own way back (e.g. the filtered list).
	let hereUrl = $derived(pathWithQuery($page.url));

	function fmtNum(v: unknown) {
		if (v == null) return clientView ? m.common_not_available() : '—';
		const n = Number(v);
		return isNaN(n) ? String(v) : formatNumber(n);
	}

	let tabNames = $derived<readonly TabName[]>(clientView ? ['publications', 'coauthors'] : ['publications', 'coauthors', 'indicators']);
	let pubHasMore = $derived(!pubLoading && !pubError && publications.length < pubTotal);
</script>

<svelte:head><title>{author?.canonical_name ? `${displayName(author.canonical_name)} · AcademicNetwork` : `${m.authors_title()} · AcademicNetwork`}</title></svelte:head>

<div class="app-page">
	<nav class="mb-6">
		<button onclick={() => goto(backUrl)} class="text-sm text-indigo-600 hover:underline focus:outline-none focus:ring-2 focus:ring-indigo-500 rounded">&larr; {backLabel}</button>
	</nav>

	{#if authorLoading}
		<div class="space-y-4" aria-busy="true">
			<LoadingNotice />
			<div class="surface animate-pulse p-6" aria-hidden="true">
				<div class="h-8 bg-gray-200 rounded w-1/3 mb-4"></div>
				<div class="h-5 bg-gray-100 rounded w-1/4"></div>
			</div>
		</div>
	{:else if authorError}
		<StatusMessage message={authorError} onretry={() => loadAll(authorId, Math.max(pubPage, publications.length))} />
	{:else if author}
		<div class="surface p-6">
			<div class="flex flex-col gap-4">
				<div>
					<h1 class="text-2xl font-bold text-gray-900">{displayName(author.canonical_name)}</h1>
					<p class="text-gray-600 mt-1">{author.affiliation || m.author_no_affiliation()}</p>
					{#if !clientView}
						<p class="text-gray-600 text-sm">
							{#if author.email_domain}{'@'}{author.email_domain} &middot; {/if}
							<span class="inline-flex text-xs font-medium px-2 py-0.5 rounded-full {author.is_active ? 'bg-green-100 text-green-800' : 'bg-gray-100 text-gray-600'}">{author.is_active ? m.authors_active() : m.authors_inactive()}</span>
						</p>
					{/if}
					{#if author.profile_url}
						<a href={author.profile_url} target="_blank" rel="noopener noreferrer" class="text-sm text-indigo-600 hover:underline mt-1 inline-block focus:outline-none focus:ring-2 focus:ring-indigo-500 rounded" aria-label={m.author_scholar_profile_new_tab()}>{m.author_scholar_profile()}</a>
					{/if}
				</div>

				{#if clientView}
					<div>
						<dl class="metric-strip">
							<div class="metric-cell"><dt class="metric-label">{m.client_author_unique_publications()}<HelpHint text={m.client_help_researcher_publications()} /></dt><dd class="metric-value">{formatCount(author.canonical_publications)}</dd></div>
							<div class="metric-cell"><dt class="metric-label">{m.client_kpi_citations()}</dt><dd class="metric-value">{formatCount(author.base_citations)}</dd></div>
							<div class="metric-cell"><dt class="metric-label">{m.client_author_h()}<HelpHint text={m.client_help_h_index()} /></dt><dd class="metric-value">{formatCount(author.scholar_metrics?.h_index_all)}</dd></div>
							<div class="metric-cell"><dt class="metric-label">{m.client_author_i10()}<HelpHint text={m.client_help_i10_index()} /></dt><dd class="metric-value">{formatCount(author.scholar_metrics?.i10_index_all)}</dd></div>
						</dl>
						<p class="mt-2 text-xs text-gray-500">
							{author.scholar_metrics?.captured_at ? m.client_author_metrics_source_at({ date: formatDate(author.scholar_metrics.captured_at, { dateStyle: 'long' }) }) : m.client_author_metrics_source()}
							{#if author.scholar_metrics}{m.client_author_scholar_profile_publications({ count: formatNumber(author.scholar_metrics.publications_count) })}{/if}
						</p>
					</div>
				{:else}
				<div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
					<div class="border-l-2 border-gray-300 pl-4">
						<h3 class="text-sm font-semibold text-gray-900 mb-3">Google Scholar</h3>
						<div class="grid grid-cols-2 sm:grid-cols-4 gap-3">
							<div class="text-center">
								<div class="text-2xl font-semibold tabular-nums text-gray-950">{fmtNum(author.base_citations)}</div>
								<div class="text-xs text-gray-600">{m.author_citations()}</div>
							</div>
							{#if author.scholar_metrics}
								<div class="text-center">
									<div class="text-2xl font-semibold tabular-nums text-gray-950">{author.scholar_metrics.h_index_all}</div>
									<div class="text-xs text-gray-600">H-Index</div>
								</div>
								<div class="text-center">
									<div class="text-2xl font-semibold tabular-nums text-gray-950">{author.scholar_metrics.i10_index_all}</div>
									<div class="text-xs text-gray-600">I10-Index</div>
								</div>
								<div class="text-center">
									<div class="text-2xl font-semibold tabular-nums text-gray-950">{author.scholar_metrics.publications_count}</div>
									<div class="text-xs text-gray-600">{m.author_publications_count()}</div>
								</div>
							{/if}
						</div>
						{#if author.scholar_metrics}
							<div class="mt-3 pt-3 border-t border-gray-200 grid grid-cols-2 gap-2 text-xs text-gray-600">
								<div>{m.author_citations_since({ count: formatNumber(author.scholar_metrics.citations_since_2021) })}</div>
								<div>{m.author_h_since({ count: author.scholar_metrics.h_index_since_2021 })}</div>
								<div>{m.author_i10_since({ count: author.scholar_metrics.i10_index_since_2021 })}</div>
							</div>
						{/if}
					</div>

					<div class="border-l-2 border-gray-300 pl-4">
						<h3 class="text-sm font-semibold text-gray-900 mb-3">OpenAlex</h3>
						{#if author.openalex_metrics && author.openalex_metrics.publications_count > 0}
							<div class="grid grid-cols-2 sm:grid-cols-4 gap-3">
								<div class="text-center">
									<div class="text-2xl font-semibold tabular-nums text-gray-950">{fmtNum(author.openalex_metrics.total_citations)}</div>
									<div class="text-xs text-gray-600">{m.author_citations()}</div>
								</div>
								<div class="text-center">
									<div class="text-2xl font-semibold tabular-nums text-gray-950">{author.openalex_metrics.h_index}</div>
									<div class="text-xs text-gray-600">H-Index</div>
								</div>
								<div class="text-center">
									<div class="text-2xl font-semibold tabular-nums text-gray-950">{author.openalex_metrics.i10_index}</div>
									<div class="text-xs text-gray-600">I10-Index</div>
								</div>
								<div class="text-center">
									<div class="text-2xl font-semibold tabular-nums text-gray-950">{author.openalex_metrics.publications_count}</div>
									<div class="text-xs text-gray-600">{m.author_publications_count()}</div>
								</div>
							</div>
							<div class="mt-3 pt-3 border-t border-emerald-200 grid grid-cols-2 gap-2 text-xs text-gray-600">
								<div>{m.author_citations_since({ count: formatNumber(author.openalex_metrics.citations_since_2021) })}</div>
								<div>{m.author_h_since({ count: author.openalex_metrics.h_index_since_2021 })}</div>
								<div>{m.author_i10_since({ count: author.openalex_metrics.i10_index_since_2021 })}</div>
								<div>{m.author_publications_since({ count: author.openalex_metrics.publications_since_2021 })}</div>
							</div>
						{:else}
							<div class="text-center py-4 text-gray-500 text-sm">
								{m.author_no_openalex()}
							</div>
						{/if}
					</div>
				</div>
				{/if}
			</div>
		</div>

		{#if clientView && attention && attention.publicaciones_con_atencion > 0}
			<ClientAttention summary={attention} backLabel={backLabelForHere()} />
		{/if}

		<div class="tabs overflow-x-auto" role="tablist" aria-label={m.author_detail_views()}>
			{#each tabNames as name (name)}
				<button
					id="author-tab-{name}"
					role="tab"
					type="button"
					aria-selected={activeTab === name}
					aria-controls="author-panel-{name}"
					tabindex={activeTab === name ? 0 : -1}
					class="tab whitespace-nowrap {activeTab === name ? 'tab-active' : ''}"
					onclick={() => setTab(name)}
					onkeydown={(event) => void handleTabKeydown(event, tabNames, activeTab, (next) => setTab(next), 'author')}
				>
					{#if name === 'publications'}
						{m.author_records_tab({ count: pubLoading || pubError ? '…' : formatNumber(pubTotal) })}
					{:else if name === 'coauthors'}
						{m.author_coauthors_tab({ count: coLoading || coError ? '…' : formatNumber(coauthors.length) })}
					{:else}
						{m.author_indicators_tab()}
					{/if}
				</button>
			{/each}
		</div>

		{#if activeTab === 'publications'}
			<div class="data-shell" role="tabpanel" id="author-panel-publications" aria-labelledby="author-tab-publications" tabindex="0" aria-busy={pubLoading}>
				{#if pubLoading}
					<div class="p-8"><LoadingNotice /><div class="h-24 animate-pulse rounded bg-gray-100" aria-hidden="true"></div></div>
				{:else if pubError}
					<div class="p-4"><StatusMessage message={pubError} onretry={() => void fetchPublications()} compact /></div>
				{:else if publications.length === 0}
					<p class="p-12 text-center text-gray-500">{m.publications_empty()}</p>
				{:else}
					<p class="border-b border-gray-200 px-4 py-2 text-xs text-gray-600">
						{m.author_publications_scope()}
						{#if author.canonical_publications != null && pubTotal > author.canonical_publications}{m.author_publications_records_note({ records: formatNumber(pubTotal), unique: formatNumber(author.canonical_publications) })}{/if}
					</p>
					{#if pubTotal > Math.min(pubPage, publications.length)}
						<p class="border-b border-gray-200 px-4 py-2 text-sm text-gray-600" role="status">{m.author_records_showing({ shown: formatNumber(publications.length), total: formatNumber(pubTotal) })}</p>
					{/if}
					{#if restoreCapped}
						<p class="notice-neutral border-b border-gray-200" role="status">{m.author_restore_capped({ count: formatNumber(restoreCapped) })}</p>
					{/if}
					<DataScroll>
						<table class="data-table stacked-rows" aria-label={m.author_publications_list()}>
							<thead class="bg-gray-50">
								<tr>
									{#each pubSortCols as col}
										<SortHeader label={col.label} active={pubSortKey === col.key} direction={pubSortDir} onsort={() => togglePubSort(col.key)} class={col.key === 'citations_count' ? 'num' : col.key === 'title' ? 'sm:min-w-48' : ''} />
									{/each}
									<th scope="col" class="num">{clientView ? m.client_kpi_citations() : 'Scholar'}</th>
								</tr>
							</thead>
							<tbody class="bg-white divide-y divide-gray-100">
								{#each publications as pub (pub.id)}
									<tr class="hover:bg-gray-50 focus-within:bg-gray-50">
										<th scope="row" class="font-normal max-w-md">
											<a href={withBack(`/publications/${pub.id}`, hereUrl, backLabelForHere())} class="block text-gray-900 hover:text-indigo-700 hover:underline sm:line-clamp-3" title={pub.title}>{pub.title}</a>{#if titleAbbreviatedAtSource(pub.title)}<span class="mt-0.5 block text-xs text-gray-500">{m.title_abbreviated_at_source()}</span>{/if}
										</th>
										<td class="text-gray-600">{pub.publication_year ?? (clientView ? m.common_not_available() : '—')}</td>
										<td class="text-gray-600 sm:max-w-xs sm:truncate" title={pub.venue ?? undefined}>{pub.venue || (clientView ? m.common_not_available() : '—')}</td>
										{#if !clientView}<td class="num text-gray-600" data-label="OpenAlex">{formatNumber(pub.openalex_citations ?? pub.citations_count)}</td>{/if}
										<td class="num text-gray-600" data-label={clientView ? m.client_kpi_citations() : 'Scholar'}>{clientView ? formatCount(pub.scholar_citations) : pub.scholar_citations == null ? '—' : formatNumber(pub.scholar_citations)}</td>
									</tr>
								{/each}
							</tbody>
						</table>
					</DataScroll>
					{#if pubHasMore || pubMoreError}
						<div class="flex flex-col items-center gap-2 border-t border-gray-200 px-4 py-3" aria-busy={pubLoadingMore}>
							{#if pubMoreError}
								<p class="text-sm text-gray-700" role="alert">{pubMoreError}</p>
							{/if}
							{#if pubHasMore}
								<button type="button" class="btn-secondary" onclick={loadMorePublications} disabled={pubLoadingMore}>
									{pubLoadingMore ? m.author_loading_more() : pubMoreError ? m.common_retry() : m.author_load_more()}
								</button>
							{/if}
						</div>
					{/if}
				{/if}
			</div>
		{:else if activeTab === 'coauthors'}
			<div class="data-shell" role="tabpanel" id="author-panel-coauthors" aria-labelledby="author-tab-coauthors" tabindex="0" aria-busy={coLoading}>
				{#if coLoading}
					<div class="p-8"><LoadingNotice /><div class="h-24 animate-pulse rounded bg-gray-100" aria-hidden="true"></div></div>
				{:else if coError}
					<div class="p-4"><StatusMessage message={coError} onretry={() => void fetchCoauthors()} compact /></div>
				{:else if coauthors.length === 0}
					<p class="p-12 text-center text-gray-500">{m.author_coauthors_empty()}</p>
				{:else}
					<DataScroll>
						<table class="data-table" aria-label={m.author_coauthors_list()}>
							<thead class="bg-gray-50">
								<tr>
									<th scope="col">{m.authors_name()}</th>
									<th scope="col" class="num">{m.author_shared_publications()}</th>
								</tr>
							</thead>
							<tbody class="bg-white divide-y divide-gray-100">
								{#each coauthors as co (co.author_id)}
									<tr class="hover:bg-gray-50 focus-within:bg-gray-50">
										<th scope="row" class="px-4 py-3 text-sm font-medium">
											<a href={withBack(`/authors/${co.author_id}`, hereUrl, backLabelForHere())} class="text-indigo-700 hover:underline">{displayName(co.canonical_name)}</a>
										</th>
										<td class="num px-4 py-3 text-sm text-gray-700">{formatNumber(co.shared_publications_count)}</td>
									</tr>
								{/each}
							</tbody>
						</table>
					</DataScroll>
				{/if}
			</div>
		{:else if activeTab === 'indicators' && !clientView}
			<div class="data-shell" role="tabpanel" id="author-panel-indicators" aria-labelledby="author-tab-indicators" tabindex="0">
				{#if historyError}
					<div class="p-4"><StatusMessage message={historyError} onretry={() => void fetchHistory(authorId)} compact /></div>
				{:else if indicatorHistory.length === 0}
					<p class="p-12 text-center text-gray-500">{m.author_indicator_history_empty()}</p>
				{:else}
					<DataScroll>
						<table class="data-table" aria-label={m.author_indicator_history()}>
							<thead class="bg-gray-50">
								<tr>
									{#each Object.keys(indicatorHistory[0]) as col}
										<th class="px-3 py-2 text-left text-xs font-medium text-gray-500 uppercase whitespace-nowrap">{col.replace(/_/g, ' ')}</th>
									{/each}
								</tr>
							</thead>
							<tbody class="bg-white divide-y divide-gray-100">
								{#each indicatorHistory as row}
									<tr>
										{#each Object.values(row) as val}
											<td class="px-3 py-2 text-sm text-gray-700 whitespace-nowrap">{val != null ? String(val) : '—'}</td>
										{/each}
									</tr>
								{/each}
							</tbody>
						</table>
					</DataScroll>
				{/if}
			</div>
		{/if}
	{/if}
</div>
