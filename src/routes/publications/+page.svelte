<script lang="ts">
	import { titleAbbreviatedAtSource } from '$lib/names';
	import { browser } from '$app/environment';
	import { goto } from '$app/navigation';
	import { page } from '$app/stores';
	import { untrack } from 'svelte';
	import { positiveInt, withBack } from '$lib/navigation';
	import { auth } from '$lib/auth';
	import { listPublications } from '$lib/api/client';
	import type { PublicationItem } from '$lib/api/types';
	import * as m from '$lib/paraglide/messages.js';
	import { userError } from '$lib/i18n/errors';
	import { role } from '$lib/role';
	import { formatCount, formatNumber } from '$lib/i18n/format';
	import SortHeader from '$lib/components/SortHeader.svelte';
	import StatusMessage from '$lib/components/StatusMessage.svelte';
	import LoadingNotice from '$lib/components/LoadingNotice.svelte';
	import DataScroll from '$lib/components/DataScroll.svelte';

	type PubSortKey = 'title' | 'publication_year' | 'venue' | 'document_type' | 'citations_count' | 'scholar_citations';

	let publications = $state<PublicationItem[]>([]);
	let total = $state(0);
	// Filters as typed, and the filters the current results were fetched with (applied on submit).
	let search = $state('');
	let year = $state('');
	// Formal validation message for the year filter ('' when the value is valid or empty).
	let yearError = $state('');

	/** The year as a positive whole number in text form, '' when empty, or null when it is not valid. */
	function normalizeYear(value: unknown): string | null {
		const text = String(value ?? '').trim();
		if (!text) return '';
		if (!/^\d{1,4}$/.test(text)) return null;
		const n = Number(text);
		return Number.isSafeInteger(n) && n > 0 ? String(n) : null;
	}
	let type = $state('');
	let applied = $state({ search: '', year: '', type: '' });
	let limit = $state(50);
	let offset = $state(0);
	let loading = $state(true);
	let error = $state('');
	const DEFAULT_SORT: PubSortKey = 'publication_year';
	const DEFAULT_DIR = 'desc';
	const SORT_KEYS: readonly PubSortKey[] = ['title', 'publication_year', 'venue', 'document_type', 'citations_count', 'scholar_citations'];
	const CLIENT_SORT_KEYS: readonly PubSortKey[] = ['title', 'publication_year', 'venue', 'scholar_citations'];
	const DOCUMENT_TYPES = ['article', 'book', 'book-chapter', 'conference-paper', 'proceedings', 'preprint', 'report', 'thesis', 'other'];
	let sortKey = $state<PubSortKey>(DEFAULT_SORT);
	let sortDir = $state<'asc' | 'desc'>(DEFAULT_DIR);
	// Only the latest request may update the table.
	let requestSeq = 0;
	// Query string the current results were loaded for; the URL is the source of truth for filters, sort and page.
	let loadedQuery: string | null = null;

	$effect(() => {
		if (browser && !$auth) goto('/login');
	});

	async function fetchPublications() {
		const seq = ++requestSeq;
		loading = true;
		error = '';
		try {
			const sortParam = sortDir === 'desc' ? `-${sortKey}` : sortKey;
			const data = await listPublications({
				search: applied.search || undefined,
				year: applied.year ? Number(applied.year) : undefined,
				type: applied.type || undefined,
				sort: sortParam,
				limit,
				offset
			});
			if (seq !== requestSeq) return;
			if (data.items.length === 0 && offset > 0 && data.total > 0) {
				// A remembered page beyond the end (the list shrank): show the last page instead.
				offset = Math.max(0, (Math.ceil(data.total / limit) - 1) * limit);
				syncUrl();
				return;
			}
			publications = data.items;
			total = data.total;
		} catch (e) {
			if (seq !== requestSeq) return;
			publications = [];
			total = 0;
			error = userError(e, m.publications_load_error());
		} finally {
			if (seq === requestSeq) loading = false;
		}
	}

	function queryParams(): URLSearchParams {
		const params = new URLSearchParams();
		if (applied.search) params.set('q', applied.search);
		if (applied.year) params.set('year', applied.year);
		if (applied.type) params.set('type', applied.type);
		if (sortKey !== DEFAULT_SORT || sortDir !== DEFAULT_DIR) {
			params.set('sort', sortKey);
			params.set('dir', sortDir);
		}
		const pageNumber = Math.floor(offset / limit) + 1;
		if (pageNumber > 1) params.set('page', String(pageNumber));
		return params;
	}

	function listUrlFor(params: URLSearchParams): string {
		const query = params.toString();
		return query ? `/publications?${query}` : '/publications';
	}

	// The full address of the current results; detail pages use it as their way back.
	let listUrl = $derived(listUrlFor(queryParams()));

	function applyUrl(url: URL) {
		const params = url.searchParams;
		const yearParam = normalizeYear(params.get('year'));
		const typeParam = params.get('type') ?? '';
		// An invalid year in the address is not applied, and the reader is told why.
		yearError = yearParam === null ? m.publications_year_invalid() : '';
		applied = {
			search: (params.get('q') ?? '').trim(),
			year: yearParam ?? '',
			type: DOCUMENT_TYPES.includes(typeParam) ? typeParam : ''
		};
		search = applied.search;
		year = applied.year;
		type = applied.type;
		const requested = params.get('sort') as PubSortKey | null;
		const allowedKeys = clientView ? CLIENT_SORT_KEYS : SORT_KEYS;
		sortKey = requested && allowedKeys.includes(requested) ? requested : DEFAULT_SORT;
		const dir = params.get('dir');
		sortDir = dir === 'asc' || dir === 'desc' ? dir : DEFAULT_DIR;
		offset = (positiveInt(params.get('page'), 1) - 1) * limit;
	}

	/** Writes the current filters, sort and page into the address bar and loads the matching results. */
	function syncUrl() {
		const params = queryParams();
		loadedQuery = params.toString();
		void fetchPublications();
		void goto(listUrlFor(params), { replaceState: true, keepFocus: true, noScroll: true });
	}

	// Loads whatever the URL describes: the first visit, a "Volver" from a detail page, or a menu link.
	// Editing the filters never triggers a request by itself.
	$effect(() => {
		if (!browser || !$auth) return;
		const url = $page.url;
		untrack(() => {
			const query = new URLSearchParams(url.search).toString();
			if (query === loadedQuery) return;
			applyUrl(url);
			loadedQuery = queryParams().toString();
			void fetchPublications();
		});
	});

	function searchPublications() {
		const validYear = normalizeYear(year);
		if (validYear === null) {
			yearError = m.publications_year_invalid();
			document.getElementById('pub-year')?.focus();
			return;
		}
		yearError = '';
		year = validYear;
		applied = { search: search.trim(), year: validYear, type };
		offset = 0;
		syncUrl();
	}

	function toggleSort(key: PubSortKey) {
		if (sortKey === key) {
			sortDir = sortDir === 'asc' ? 'desc' : 'asc';
		} else {
			sortKey = key;
			sortDir = 'asc';
		}
		offset = 0;
		syncUrl();
	}

	function goToPage(nextOffset: number) {
		offset = Math.max(0, nextOffset);
		syncUrl();
	}

	const staffCols: { key: PubSortKey; label: string }[] = [
		{ key: 'title',              label: m.publications_title_column() },
		{ key: 'publication_year',   label: m.publications_year() },
		{ key: 'venue',              label: m.publications_venue() },
		{ key: 'document_type',      label: m.publications_type() },
		{ key: 'citations_count',    label: 'OpenAlex' },
		{ key: 'scholar_citations',  label: 'Scholar' },
	];
	// Client view: one citations column, always Google Scholar (shown and sorted by the same field), and no document type.
	const clientCols: { key: PubSortKey; label: string }[] = [
		{ key: 'title',              label: m.publications_title_column() },
		{ key: 'publication_year',   label: m.publications_year() },
		{ key: 'venue',              label: m.client_pub_journal() },
		{ key: 'scholar_citations',  label: m.client_kpi_citations() },
	];
	let clientView = $derived($role.clientView);
	let sortableCols = $derived(clientView ? clientCols : staffCols);

	const documentTypeLabels: Record<string, string> = {
		article: m.publications_article(), book: m.publications_book(),
		'book-chapter': m.publications_book_chapter(), 'conference-paper': m.publications_conference_paper(),
		proceedings: m.publications_proceedings(), preprint: m.publications_preprint(),
		report: m.publications_report(), thesis: m.publications_thesis(), other: m.publications_other()
	};
	let pageCount = $derived(Math.ceil(total / limit) || 1);
</script>

<svelte:head><title>{m.publications_title()} · AcademicNetwork</title></svelte:head>

<div class="app-page">
	<header class="page-header"><h1 class="page-heading">{m.publications_title()}</h1></header>
	<form class="toolbar" role="search" aria-label={m.publications_search_label()} onsubmit={(e) => { e.preventDefault(); searchPublications(); }}>
			<label for="pub-search" class="sr-only">{m.publications_search_help()}</label>
			<input
				id="pub-search"
				type="search"
				placeholder={m.publications_search_placeholder()}
				bind:value={search}
				class="min-w-64 rounded-md border px-3 py-2 text-sm"
			/>
			<label for="pub-year" class="sr-only">{m.publications_year()}</label>
			<input
				id="pub-year"
				type="text"
				inputmode="numeric"
				autocomplete="off"
				maxlength="4"
				placeholder={m.publications_year()}
				bind:value={year}
				aria-invalid={yearError ? 'true' : undefined}
				aria-describedby={yearError ? 'pub-year-error' : undefined}
				class="w-24 rounded-md border px-3 py-2 text-sm {yearError ? 'border-red-500' : ''}"
			/>
			<label for="pub-type" class="sr-only">{m.publications_type()}</label>
			<select
				id="pub-type"
				bind:value={type}
				class="rounded-md border px-3 py-2 text-sm"
			>
				<option value="">{m.publications_all_types()}</option>
				<option value="article">{m.publications_article()}</option>
				<option value="book">{m.publications_book()}</option>
				<option value="book-chapter">{m.publications_book_chapter()}</option>
				<option value="conference-paper">{m.publications_conference_paper()}</option>
				<option value="proceedings">{m.publications_proceedings()}</option>
				<option value="preprint">{m.publications_preprint()}</option>
				<option value="report">{m.publications_report()}</option>
				<option value="thesis">{m.publications_thesis()}</option>
				<option value="other">{m.publications_other()}</option>
			</select>
			<button type="submit" class="btn-primary">{m.common_search()}</button>
	</form>
	{#if yearError}<p id="pub-year-error" class="-mt-2 mb-3 text-sm text-red-700" role="alert">{yearError}</p>{/if}

	{#if loading}
		<div class="surface p-8" aria-busy="true">
			<LoadingNotice />
			<div class="animate-pulse" aria-hidden="true">
				{#each Array(6) as _}
					<div class="flex gap-4 py-3 border-b border-gray-100">
						<div class="h-4 bg-gray-200 rounded w-2/5"></div>
						<div class="h-4 bg-gray-100 rounded w-12"></div>
						<div class="h-4 bg-gray-100 rounded w-1/4"></div>
						<div class="h-4 bg-gray-100 rounded w-16"></div>
					</div>
				{/each}
			</div>
		</div>
	{:else if error}
		<StatusMessage message={error} onretry={() => void fetchPublications()} />
	{:else if publications.length === 0}
		<div class="empty-state">
			<p class="text-gray-600 text-lg font-medium">{m.publications_empty()}</p>
			<p class="text-gray-500 text-sm mt-1">{m.publications_empty_help()}</p>
		</div>
	{:else}
		<p class="text-sm text-gray-600 mb-3" role="status">{m.publications_showing({ shown: formatNumber(publications.length), total: formatNumber(total) })}</p>
		<div class="data-shell">
			<DataScroll>
				<table class="data-table stacked-rows" aria-label={m.publications_list()}>
					<thead class="bg-gray-50">
						<tr>
							{#each sortableCols as col}
								<SortHeader label={col.label} active={sortKey === col.key} direction={sortDir} onsort={() => toggleSort(col.key)} class={col.key === 'citations_count' || col.key === 'scholar_citations' ? 'num' : col.key === 'title' ? 'sm:min-w-48' : ''} />
							{/each}
						</tr>
					</thead>
					<tbody class="bg-white divide-y divide-gray-100">
						{#each publications as pub (pub.id)}
							<tr class="hover:bg-gray-50 focus-within:bg-gray-50">
								<th scope="row" class="font-normal max-w-lg">
									<a href={withBack(`/publications/${pub.id}`, listUrl, m.publications_title())} class="block text-gray-900 hover:text-indigo-700 hover:underline sm:line-clamp-3" title={pub.title}>{pub.title}</a>{#if titleAbbreviatedAtSource(pub.title)}<span class="mt-0.5 block text-xs text-gray-500">{m.title_abbreviated_at_source()}</span>{/if}
								</th>
								<td class="text-gray-600">{pub.publication_year ?? (clientView ? m.common_not_available() : '—')}</td>
								<td class="text-gray-600 sm:max-w-xs sm:truncate" title={pub.venue ?? undefined}>{pub.venue || (clientView ? m.common_not_available() : '—')}</td>
								{#if clientView}
									<td class="num text-gray-600" data-label={m.client_kpi_citations()}>{formatCount(pub.scholar_citations)}</td>
								{:else}
									<td class="text-gray-600">{pub.document_type ? (documentTypeLabels[pub.document_type] ?? pub.document_type) : '—'}</td>
									<td class="num text-gray-600" data-label="OpenAlex">{formatNumber(pub.openalex_citations ?? pub.citations_count)}</td>
									<td class="num text-gray-600" data-label="Scholar">{pub.scholar_citations == null ? '—' : formatNumber(pub.scholar_citations)}</td>
								{/if}
							</tr>
						{/each}
					</tbody>
				</table>
			</DataScroll>
		</div>
		<div class="flex items-center justify-between mt-4">
			<button onclick={() => goToPage(offset - limit)} disabled={offset === 0} class="btn-secondary">{m.common_previous()}</button>
			<span class="text-sm text-gray-600">{m.common_page_of({ page: formatNumber(Math.floor(offset / limit) + 1), total: formatNumber(pageCount) })}</span>
			<button onclick={() => goToPage(offset + limit)} disabled={offset + limit >= total} class="btn-secondary">{m.common_next()}</button>
		</div>
	{/if}
</div>
