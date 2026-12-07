<script lang="ts">
	import { browser } from '$app/environment';
	import { goto } from '$app/navigation';
	import { page } from '$app/stores';
	import { untrack } from 'svelte';
	import { positiveInt, withBack } from '$lib/navigation';
	import { auth } from '$lib/auth';
	import { role } from '$lib/role';
	import { listAuthors } from '$lib/api/client';
	import type { Author } from '$lib/api/types';
	import * as m from '$lib/paraglide/messages.js';
	import { userError } from '$lib/i18n/errors';
	import { formatCount, formatNumber } from '$lib/i18n/format';
	import SortHeader from '$lib/components/SortHeader.svelte';
	import StatusMessage from '$lib/components/StatusMessage.svelte';
	import LoadingNotice from '$lib/components/LoadingNotice.svelte';
	import DataScroll from '$lib/components/DataScroll.svelte';
	import { displayName } from '$lib/names';

	type AuthorSortKey = 'canonical_name' | 'affiliation' | 'email_domain' | 'base_citations' | 'openalex_citations' | 'is_active';

	const backendField: Record<AuthorSortKey, string> = {
		canonical_name: 'canonical_name',
		affiliation: 'affiliation',
		email_domain: 'email_domain',
		base_citations: 'base_citations',
		openalex_citations: 'openalex_citations',
		is_active: 'base_citations',
	};

	let authors = $state<Author[]>([]);
	let total = $state(0);
	// What the user is typing, and what the current results were fetched with (applied on submit).
	let search = $state('');
	let appliedSearch = $state('');
	let limit = $state(50);
	let offset = $state(0);
	let loading = $state(true);
	let error = $state('');
	const DEFAULT_SORT: AuthorSortKey = 'base_citations';
	const DEFAULT_DIR = 'desc';
	let sortKey = $state<AuthorSortKey>(DEFAULT_SORT);
	let sortDir = $state<'asc' | 'desc'>(DEFAULT_DIR);
	// Only the latest request may update the table.
	let requestSeq = 0;
	// Query string the current results were loaded for; the URL is the source of truth for search, sort and page.
	let loadedQuery: string | null = null;

	$effect(() => {
		if (browser && !$auth) goto('/login');
	});

	async function fetchAuthors() {
		const seq = ++requestSeq;
		loading = true;
		error = '';
		try {
			const field = backendField[sortKey];
			const sortParam = sortDir === 'desc' ? `-${field}` : field;
			// The simplified views list the same researchers the home page counts: active, with at least one
			// publication. Administrators see every author record.
			const data = await listAuthors({
				search: appliedSearch || undefined,
				sort: sortParam,
				limit,
				offset,
				...(clientView ? { active_only: true, with_publications: true } : {})
			});
			if (seq !== requestSeq) return;
			if (data.items.length === 0 && offset > 0 && data.total > 0) {
				// A remembered page beyond the end (the list shrank): show the last page instead.
				offset = Math.max(0, (Math.ceil(data.total / limit) - 1) * limit);
				syncUrl();
				return;
			}
			authors = data.items;
			total = data.total;
		} catch (e) {
			if (seq !== requestSeq) return;
			authors = [];
			total = 0;
			error = userError(e, m.authors_load_error());
		} finally {
			if (seq === requestSeq) loading = false;
		}
	}

	function queryParams(): URLSearchParams {
		const params = new URLSearchParams();
		if (appliedSearch) params.set('q', appliedSearch);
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
		return query ? `/authors?${query}` : '/authors';
	}

	// The full address of the current results; detail pages use it as their way back.
	let listUrl = $derived(listUrlFor(queryParams()));

	function applyUrl(url: URL) {
		const params = url.searchParams;
		appliedSearch = (params.get('q') ?? '').trim();
		search = appliedSearch;
		const requested = params.get('sort') as AuthorSortKey | null;
		const allowed = requested && requested in backendField && !(clientView && clientHidden.has(requested));
		sortKey = allowed ? requested : DEFAULT_SORT;
		const dir = params.get('dir');
		sortDir = dir === 'asc' || dir === 'desc' ? dir : DEFAULT_DIR;
		offset = (positiveInt(params.get('page'), 1) - 1) * limit;
	}

	/** Writes the current search, sort and page into the address bar and loads the matching results. */
	function syncUrl() {
		const params = queryParams();
		loadedQuery = params.toString();
		void fetchAuthors();
		void goto(listUrlFor(params), { replaceState: true, keepFocus: true, noScroll: true });
	}

	// Loads whatever the URL describes: the first visit, a "Volver" from a detail page, or a menu link.
	// Typing in the search box never triggers a request by itself.
	$effect(() => {
		if (!browser || !$auth) return;
		const url = $page.url;
		untrack(() => {
			const query = new URLSearchParams(url.search).toString();
			if (query === loadedQuery) return;
			applyUrl(url);
			loadedQuery = queryParams().toString();
			void fetchAuthors();
		});
	});

	function searchAuthors() {
		appliedSearch = search.trim();
		offset = 0;
		syncUrl();
	}

	function toggleSort(key: AuthorSortKey) {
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

	let clientView = $derived($role.clientView);
	// Clients do not see contact domains, internal activity flags or a second citation source.
	const clientHidden = new Set<AuthorSortKey>(['email_domain', 'is_active', 'openalex_citations']);

	const staffCols: { key: AuthorSortKey; label: string }[] = [
		{ key: 'canonical_name',     label: m.authors_name() },
		{ key: 'affiliation',        label: m.authors_affiliation() },
		{ key: 'email_domain',       label: m.authors_email() },
		{ key: 'base_citations',     label: 'Scholar' },
		{ key: 'openalex_citations', label: 'OpenAlex' },
		{ key: 'is_active',          label: m.authors_status() },
	];
	let sortableCols = $derived(
		clientView
			? staffCols
					.filter((col) => !clientHidden.has(col.key))
					.map((col) => (col.key === 'base_citations' ? { ...col, label: m.client_kpi_citations() } : col))
			: staffCols
	);
	let pageCount = $derived(Math.ceil(total / limit) || 1);
</script>

<svelte:head><title>{m.authors_title()} · AcademicNetwork</title></svelte:head>

<div class="app-page">
	<header class="page-header">
		<div>
			<h1 class="page-heading">{m.authors_title()}</h1>
			{#if clientView}<p class="page-description">{m.client_authors_universe()}</p>{/if}
		</div>
	</header>
	<form class="toolbar" role="search" aria-label={m.authors_search_label()} onsubmit={(e) => { e.preventDefault(); searchAuthors(); }}>
			<label for="author-search" class="sr-only">{m.authors_search_help()}</label>
			<input
				id="author-search"
				type="search"
				placeholder={m.authors_search_placeholder()}
				bind:value={search}
				class="min-w-64 rounded-md border px-3 py-2 text-sm"
			/>
			<button
				type="submit"
				class="btn-primary"
			>{m.common_search()}</button>
	</form>

	{#if loading}
		<div class="surface p-8" aria-busy="true">
			<LoadingNotice />
			<div class="animate-pulse" aria-hidden="true">
				{#each Array(6) as _}
					<div class="flex gap-4 py-3 border-b border-gray-100">
						<div class="h-4 bg-gray-200 rounded w-1/4"></div>
						<div class="h-4 bg-gray-100 rounded w-1/4"></div>
						<div class="h-4 bg-gray-100 rounded w-1/6"></div>
						<div class="h-4 bg-gray-100 rounded w-16"></div>
						<div class="h-4 bg-gray-100 rounded w-20"></div>
					</div>
				{/each}
			</div>
		</div>
	{:else if error}
		<StatusMessage message={error} onretry={() => void fetchAuthors()} />
	{:else if authors.length === 0}
		<div class="empty-state">
			<p class="text-gray-600 text-lg font-medium">{m.authors_empty()}</p>
			<p class="text-gray-500 text-sm mt-1">{m.authors_empty_help()}</p>
		</div>
	{:else}
		<p class="text-sm text-gray-600 mb-3" role="status">{(clientView ? m.authors_showing : m.authors_showing_records)({ shown: formatNumber(authors.length), total: formatNumber(total) })}</p>
		<div class="data-shell">
			<DataScroll>
				<table class="data-table stacked-rows" aria-label={m.authors_list()}>
					<thead class="bg-gray-50">
						<tr>
							{#each sortableCols as col}
								<SortHeader label={col.label} active={sortKey === col.key} direction={sortDir} onsort={() => toggleSort(col.key)} class={col.key === 'base_citations' || col.key === 'openalex_citations' ? 'num' : col.key === 'affiliation' ? 'hidden sm:table-cell' : ''} />
							{/each}
						</tr>
					</thead>
					<tbody class="bg-white divide-y divide-gray-100">
						{#each authors as author (author.id)}
							<tr class="hover:bg-gray-50 focus-within:bg-gray-50">
								<th scope="row" class="font-medium">
									<a href={withBack(`/authors/${author.id}`, listUrl, m.authors_title())} class="text-indigo-700 hover:underline">{displayName(author.canonical_name)}</a>
								</th>
								<td class="hidden text-gray-700 sm:table-cell">{author.affiliation || (clientView ? m.common_not_available() : '—')}</td>
								{#if !clientView}<td class="text-gray-700">{author.email_domain || '—'}</td>{/if}
								<td class="num text-gray-700" data-label={clientView ? m.client_kpi_citations() : 'Scholar'}>{clientView ? formatCount(author.base_citations) : formatNumber(author.base_citations)}</td>
								{#if !clientView}
									<td class="num text-gray-700" data-label="OpenAlex">{author.openalex_citations == null ? '—' : formatNumber(author.openalex_citations)}</td>
									<td>
										<span class="inline-flex text-xs font-medium px-2 py-0.5 rounded-full {author.is_active ? 'bg-green-100 text-green-800' : 'bg-gray-100 text-gray-600'}">
											{author.is_active ? m.authors_active() : m.authors_inactive()}
										</span>
									</td>
								{/if}
							</tr>
						{/each}
					</tbody>
				</table>
			</DataScroll>
		</div>
		<div class="flex items-center justify-between mt-4">
			<button
				onclick={() => goToPage(offset - limit)}
				disabled={offset === 0}
				class="btn-secondary"
			>{m.common_previous()}</button>
			<span class="text-sm text-gray-600">{m.common_page_of({ page: formatNumber(Math.floor(offset / limit) + 1), total: formatNumber(pageCount) })}</span>
			<button
				onclick={() => goToPage(offset + limit)}
				disabled={offset + limit >= total}
				class="btn-secondary"
			>{m.common_next()}</button>
		</div>
	{/if}
</div>
