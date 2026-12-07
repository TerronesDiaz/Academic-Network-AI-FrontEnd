<script lang="ts">
	import { browser } from '$app/environment';
	import { goto } from '$app/navigation';
	import { tick } from 'svelte';
	import { auth } from '$lib/auth';
	import { role } from '$lib/role';
	import { getNetwork, getNetworkStats } from '$lib/api/client';
	import type { NetworkNode, NetworkEdge, NetworkStats } from '$lib/api/types';
	import * as m from '$lib/paraglide/messages.js';
	import { compareLocalized, formatDate, formatNumber } from '$lib/i18n/format';
	import { userError } from '$lib/i18n/errors';
	import SortHeader from '$lib/components/SortHeader.svelte';
	import StatusMessage from '$lib/components/StatusMessage.svelte';
	import LoadingNotice from '$lib/components/LoadingNotice.svelte';
	import DataScroll from '$lib/components/DataScroll.svelte';
	import { displayName } from '$lib/names';

	let clientView = $derived($role.clientView);
	let fromLabel = $derived(clientView ? encodeURIComponent(m.nav_client_network()) : 'Network');

	let nodes = $state<NetworkNode[]>([]);
	let edges = $state<NetworkEdge[]>([]);
	let stats = $state<NetworkStats | null>(null);
	let loading = $state(true);
	let error = $state('');

	$effect(() => {
		if (browser && !$auth) goto('/login');
	});

	async function fetchData() {
		loading = true;
		error = '';
		try {
			// The simplified views list the same researchers the home page counts (with at least one publication).
			const [netData, statsData] = await Promise.all([getNetwork({ withPublications: clientView }), getNetworkStats()]);
			nodes = netData.nodes;
			edges = netData.edges;
			stats = statsData;
		} catch (e) {
			nodes = [];
			edges = [];
			stats = null;
			error = userError(e, m.network_load_error());
		} finally {
			loading = false;
		}
	}

	$effect(() => {
		if (browser && $auth) fetchData();
	});

	let canvasEl: HTMLCanvasElement = $state(undefined as unknown as HTMLCanvasElement);
	let hoveredNode: NetworkNode | null = $state(null);
	let selectedNode: NetworkNode | null = $state(null);
	let searchQuery = $state('');

	type NodeSortKey = 'label' | 'publications' | 'h_index' | 'pagerank' | 'scholar_citations' | 'openalex_citations';
	let nodeSortKey = $state<NodeSortKey>('publications');
	let nodeSortDir = $state<'asc' | 'desc'>('desc');

	function toggleNodeSort(key: NodeSortKey) {
		if (nodeSortKey === key) {
			nodeSortDir = nodeSortDir === 'asc' ? 'desc' : 'asc';
		} else {
			nodeSortKey = key;
			nodeSortDir = 'desc';
		}
		nodeOffset = 0;
	}

	// The list shows one page at a time with its range, so every row is visible and none is cut by a scroll box.
	const NODE_PAGE = 50;
	let nodeOffset = $state(0);
	let nodeListHeading = $state<HTMLHeadingElement | undefined>(undefined);

	function goToNodePage(offset: number) {
		nodeOffset = Math.max(0, offset);
		nodeListHeading?.scrollIntoView({ block: 'start' });
	}

	const staffNodeCols: { key: NodeSortKey; label: string }[] = [
		{ key: 'label', label: m.authors_name() },
		{ key: 'publications', label: m.publications_title() },
		{ key: 'scholar_citations', label: 'Scholar' },
		{ key: 'openalex_citations', label: 'OpenAlex' },
		{ key: 'h_index', label: 'H-Index' },
		{ key: 'pagerank', label: 'PageRank' }
	];
	// Simplified view: publications and Google Scholar citations only. The network h-index is computed from
	// the local catalogue, a different source from the Google Scholar h-index shown elsewhere, so it is left out.
	const clientNodeCols: { key: NodeSortKey; label: string }[] = [
		{ key: 'label', label: m.authors_name() },
		{ key: 'publications', label: m.client_col_publications() },
		{ key: 'scholar_citations', label: m.client_kpi_citations() }
	];
	let nodeCols = $derived(clientView ? clientNodeCols : staffNodeCols);

	// One filtered set feeds both the table and the drawing.
	let normalizedQuery = $derived(searchQuery.trim().toLocaleLowerCase());
	let filteredNodes = $derived(
		normalizedQuery ? nodes.filter((n) => n.label.toLocaleLowerCase().includes(normalizedQuery)) : nodes
	);
	// Names written entirely in capitals are shown in title case; sorting and search keep the stored name.
	let labelOf = $derived(new Map(nodes.map((node) => [node.id, displayName(node.label)])));

	let sortedNodes = $derived(
		[...filteredNodes].sort((a, b) => {
			let cmp = 0;
			if (nodeSortKey === 'label') cmp = compareLocalized(a.label, b.label);
			else if (nodeSortKey === 'publications') cmp = a.publications - b.publications;
			else if (nodeSortKey === 'h_index') cmp = a.h_index - b.h_index;
			else if (nodeSortKey === 'pagerank') cmp = a.pagerank - b.pagerank;
			else if (nodeSortKey === 'scholar_citations') cmp = a.scholar_citations - b.scholar_citations;
			else if (nodeSortKey === 'openalex_citations') cmp = a.openalex_citations - b.openalex_citations;
			return nodeSortDir === 'asc' ? cmp : -cmp;
		})
	);
	let pageNodes = $derived(sortedNodes.slice(nodeOffset, nodeOffset + NODE_PAGE));

	$effect(() => {
		if (!canvasEl || nodes.length === 0) return;
		renderNetwork();
	});

	// Accessible alternative to the drawing: the selected researcher's collaborators as a plain list, with the
	// number of publications they share (the weight of each collaboration link).
	let nodeById = $derived(new Map(nodes.map((node) => [node.id, node])));
	let collaborators = $derived.by(() => {
		if (!selectedNode) return [];
		const id = selectedNode.id;
		const shared = new Map<number, number>();
		for (const edge of edges) {
			const other = edge.source === id ? edge.target : edge.target === id ? edge.source : null;
			if (other === null || other === id) continue;
			const weight = Number.isFinite(edge.weight) && edge.weight > 0 ? edge.weight : 1;
			shared.set(other, (shared.get(other) ?? 0) + weight);
		}
		return [...shared]
			.flatMap(([otherId, count]) => {
				const node = nodeById.get(otherId);
				return node ? [{ node, count }] : [];
			})
			.sort((a, b) => b.count - a.count || compareLocalized(a.node.label, b.node.label));
	});
	let collaboratorsHeading = $state<HTMLHeadingElement | undefined>(undefined);

	async function showCollaborators(node: NetworkNode) {
		selectedNode = node;
		if (canvasEl) renderNetwork();
		await tick();
		collaboratorsHeading?.focus();
	}

	function closeCollaborators() {
		const id = selectedNode?.id;
		selectedNode = null;
		if (canvasEl) renderNetwork();
		if (id != null) document.getElementById(`collaborators-button-${id}`)?.focus();
	}

	function renderNetwork() {
		const ctx = canvasEl.getContext('2d');
		if (!ctx) return;
		const W = canvasEl.width;
		const H = canvasEl.height;
		ctx.clearRect(0, 0, W, H);

		
		const filteredIds = new Set(filteredNodes.map((n) => n.id));

		const cx = W / 2;
		const cy = H / 2;
		const radius = Math.min(W, H) * 0.42;

		const positions = new Map<number, { x: number; y: number }>();
		filteredNodes.forEach((node, i) => {
			const angle = (2 * Math.PI * i) / filteredNodes.length - Math.PI / 2;
			positions.set(node.id, {
				x: cx + radius * Math.cos(angle),
				y: cy + radius * Math.sin(angle)
			});
		});

		const maxPubs = Math.max(...filteredNodes.map((n) => n.publications), 1);

		ctx.strokeStyle = 'rgba(99, 102, 241, 0.15)';
		ctx.lineWidth = 1;
		for (const edge of edges) {
			if (filteredIds.has(edge.source) && filteredIds.has(edge.target)) {
				const a = positions.get(edge.source);
				const b = positions.get(edge.target);
				if (a && b) {
					ctx.beginPath();
					ctx.moveTo(a.x, a.y);
					ctx.lineTo(b.x, b.y);
					ctx.stroke();
				}
			}
		}

		for (const node of filteredNodes) {
			const pos = positions.get(node.id);
			if (!pos) continue;
			const r = Math.max(4, 4 + 12 * (node.publications / maxPubs));
			const isHovered = hoveredNode?.id === node.id;
			const isSelected = selectedNode?.id === node.id;
			const isActive = isHovered || isSelected;
			ctx.beginPath();
			ctx.arc(pos.x, pos.y, r, 0, 2 * Math.PI);
			ctx.fillStyle = isActive ? '#4f46e5' : '#818cf8';
			ctx.fill();
			if (isActive) {
				ctx.strokeStyle = '#3730a3';
				ctx.lineWidth = 2;
				ctx.stroke();
			}
		}

		if (selectedNode && positions.has(selectedNode.id)) {
			const p = positions.get(selectedNode.id)!;
			ctx.strokeStyle = '#1e40af';
			ctx.lineWidth = 2.5;
			const r = Math.max(4, 4 + 12 * (selectedNode.publications / maxPubs));
			ctx.beginPath();
			ctx.arc(p.x, p.y, r + 3, 0, 2 * Math.PI);
			ctx.stroke();
		}

		const labelNode = selectedNode ?? hoveredNode;
		if (labelNode && positions.has(labelNode.id)) {
			const pos = positions.get(labelNode.id)!;
			ctx.fillStyle = '#1e1b4b';
			ctx.font = 'bold 12px sans-serif';
			ctx.textAlign = 'center';
			const label = labelOf.get(labelNode.id) ?? labelNode.label;
			ctx.fillText(label.length > 25 ? label.slice(0, 25) + '...' : label, pos.x, pos.y - 18);
		}
	}

	function handleMouseMove(e: MouseEvent) {
		if (!canvasEl || nodes.length === 0) return;
		const rect = canvasEl.getBoundingClientRect();
		const scaleX = canvasEl.width / rect.width;
		const scaleY = canvasEl.height / rect.height;
		const mx = (e.clientX - rect.left) * scaleX;
		const my = (e.clientY - rect.top) * scaleY;
		const W = canvasEl.width;
		const H = canvasEl.height;
		const cx = W / 2;
		const cy = H / 2;
		const radius = Math.min(W, H) * 0.42;

		
		const maxPubs = Math.max(...filteredNodes.map((n) => n.publications), 1);

		let found: NetworkNode | null = null;
		for (const node of filteredNodes) {
			const i = filteredNodes.indexOf(node);
			const angle = (2 * Math.PI * i) / filteredNodes.length - Math.PI / 2;
			const px = cx + radius * Math.cos(angle);
			const py = cy + radius * Math.sin(angle);
			const r = Math.max(4, 4 + 12 * (node.publications / maxPubs));
			if (Math.hypot(mx - px, my - py) < r + 4) {
				found = node;
				break;
			}
		}
		hoveredNode = found;
		renderNetwork();
	}

	function handleCanvasClick(e: MouseEvent) {
		if (!canvasEl || nodes.length === 0) return;
		const rect = canvasEl.getBoundingClientRect();
		const scaleX = canvasEl.width / rect.width;
		const scaleY = canvasEl.height / rect.height;
		const mx = (e.clientX - rect.left) * scaleX;
		const my = (e.clientY - rect.top) * scaleY;
		const W = canvasEl.width;
		const H = canvasEl.height;
		const cx = W / 2;
		const cy = H / 2;
		const radius = Math.min(W, H) * 0.42;

		
		const maxPubs = Math.max(...filteredNodes.map((n) => n.publications), 1);

		let found: NetworkNode | null = null;
		for (const node of filteredNodes) {
			const i = filteredNodes.indexOf(node);
			const angle = (2 * Math.PI * i) / filteredNodes.length - Math.PI / 2;
			const px = cx + radius * Math.cos(angle);
			const py = cy + radius * Math.sin(angle);
			const r = Math.max(4, 4 + 12 * (node.publications / maxPubs));
			if (Math.hypot(mx - px, my - py) < r + 4) {
				found = node;
				break;
			}
		}
		selectedNode = found;
		renderNetwork();
	}

	</script>

<svelte:head><title>{clientView ? m.nav_client_network() : m.nav_network()} · AcademicNetwork</title></svelte:head>

<div class="app-page">
	<header class="page-header">
		<h1 class="page-heading">{clientView ? m.client_network_title() : m.network_title()}</h1>
		<div>
			<label for="net-filter" class="sr-only">{m.network_filter()}</label>
			<input
				id="net-filter"
				type="search"
				placeholder={m.network_filter_placeholder()}
				bind:value={searchQuery}
				oninput={() => (nodeOffset = 0)}
				disabled={loading || !!error || nodes.length === 0}
				class="min-w-56 rounded-md border px-3 py-2 text-sm"
			/>
		</div>
	</header>

	{#if loading}
		<div class="space-y-4" aria-busy="true">
			<LoadingNotice />
			<div class="grid grid-cols-2 sm:grid-cols-5 gap-4 mb-6 animate-pulse" aria-hidden="true">
				{#each Array(5) as _}
					<div class="bg-white rounded-lg shadow p-4">
						<div class="h-8 bg-gray-200 rounded w-12 mx-auto"></div>
						<div class="h-3 bg-gray-100 rounded w-16 mx-auto mt-2"></div>
					</div>
				{/each}
			</div>
		</div>
	{:else if error}
		<StatusMessage message={error} onretry={() => void fetchData()} />
	{:else if stats && clientView}
		<section class="space-y-2" aria-label={m.client_network_title()}>
			<dl class="metric-strip lg:grid-cols-3">
				<div class="metric-cell">
					<dt class="metric-label">{m.client_network_connected()}</dt>
					<dd class="metric-value">{formatNumber(stats.connected_researchers)}</dd>
					<dd class="metric-hint">{m.client_network_connected_help()}</dd>
				</div>
				<div class="metric-cell">
					<dt class="metric-label">{m.client_network_collaborations()}</dt>
					<dd class="metric-value">{formatNumber(stats.edges)}</dd>
					<dd class="metric-hint">{m.client_network_collaborations_help()}</dd>
				</div>
				<div class="metric-cell">
					<dt class="metric-label">{m.client_network_groups()}</dt>
					<dd class="metric-value">{formatNumber(stats.collaboration_groups)}</dd>
					<dd class="metric-hint">{m.client_network_groups_help()}</dd>
				</div>
			</dl>
			<p class="text-xs text-gray-500">{stats.updated_at ? m.client_source_network({ date: formatDate(stats.updated_at, { dateStyle: 'long' }) }) : m.client_source_network_plain()}</p>
		</section>
	{/if}

	{#if !loading && stats && !clientView}
		<div class="metric-strip lg:grid-cols-5">
			<div class="metric-cell group relative cursor-help">
				<div class="metric-label">{m.network_nodes()}</div><div class="metric-value">{stats.nodes}</div>
				<div class="absolute bottom-full left-1/2 -translate-x-1/2 mb-2 hidden group-hover:block z-10">
					<div class="bg-gray-900 text-white text-xs rounded-lg px-3 py-2 w-56 text-center shadow-lg">
						{m.network_nodes_help()}
						<div class="absolute top-full left-1/2 -translate-x-1/2 border-4 border-transparent border-t-gray-900"></div>
					</div>
				</div>
			</div>
			<div class="metric-cell group relative cursor-help">
				<div class="metric-label">{m.network_edges()}</div><div class="metric-value">{stats.edges}</div>
				<div class="absolute bottom-full left-1/2 -translate-x-1/2 mb-2 hidden group-hover:block z-10">
					<div class="bg-gray-900 text-white text-xs rounded-lg px-3 py-2 w-56 text-center shadow-lg">
						{m.network_edges_help()}
						<div class="absolute top-full left-1/2 -translate-x-1/2 border-4 border-transparent border-t-gray-900"></div>
					</div>
				</div>
			</div>
			<div class="metric-cell group relative cursor-help">
				<div class="metric-label">{m.network_density()}</div><div class="metric-value">{stats.density.toFixed(4)}</div>
				<div class="absolute bottom-full left-1/2 -translate-x-1/2 mb-2 hidden group-hover:block z-10">
					<div class="bg-gray-900 text-white text-xs rounded-lg px-3 py-2 w-56 text-center shadow-lg">
						{m.network_density_help()}
						<div class="absolute top-full left-1/2 -translate-x-1/2 border-4 border-transparent border-t-gray-900"></div>
					</div>
				</div>
			</div>
			<div class="metric-cell group relative cursor-help">
				<div class="metric-label">{m.network_average_degree()}</div><div class="metric-value">{stats.average_degree.toFixed(2)}</div>
				<div class="absolute bottom-full left-1/2 -translate-x-1/2 mb-2 hidden group-hover:block z-10">
					<div class="bg-gray-900 text-white text-xs rounded-lg px-3 py-2 w-56 text-center shadow-lg">
						{m.network_degree_help()}
						<div class="absolute top-full left-1/2 -translate-x-1/2 border-4 border-transparent border-t-gray-900"></div>
					</div>
				</div>
			</div>
			<div class="metric-cell group relative cursor-help">
				<div class="metric-label">{m.network_components()}</div><div class="metric-value">{stats.connected_components}</div>
				<div class="absolute bottom-full left-1/2 -translate-x-1/2 mb-2 hidden group-hover:block z-10">
					<div class="bg-gray-900 text-white text-xs rounded-lg px-3 py-2 w-56 text-center shadow-lg">
						{m.network_components_help()}
						<div class="absolute top-full left-1/2 -translate-x-1/2 border-4 border-transparent border-t-gray-900"></div>
					</div>
				</div>
			</div>
		</div>
	{/if}

	{#if !loading && !error && stats && nodes.length === 0}
		<div class="empty-state">
			<p class="text-base font-medium text-gray-700">{m.network_empty()}</p>
			<p class="mt-1">{m.network_empty_help()}</p>
		</div>
	{:else if !loading && !error && stats}
		<div class="flex flex-col gap-5">
		<details class="surface order-2" ontoggle={(event) => { if (event.currentTarget.open) setTimeout(renderNetwork); }}>
			<summary class="surface-header cursor-pointer select-none font-semibold text-gray-900">
				{m.network_visualization()}
				<span class="ml-2 font-normal text-gray-500">{m.network_visualization_help()}</span>
			</summary>
			<div class="border-b border-gray-200">
			<canvas
				bind:this={canvasEl}
				width="900"
				height="600"
				aria-label={m.network_canvas_label({ nodes: formatNumber(nodes.length), edges: formatNumber(edges.length) })}
				class="w-full"
				onmousemove={handleMouseMove}
				onclick={handleCanvasClick}
			></canvas>
		</div>

		{#if selectedNode ?? hoveredNode}
			{@const node = (selectedNode ?? hoveredNode)!}
			<div class="surface relative p-4" aria-live="polite">
				{#if selectedNode}
					<button
						onclick={() => { selectedNode = null; renderNetwork(); }}
						class="absolute top-2 right-2 text-gray-400 hover:text-gray-600 text-lg leading-none p-1 rounded focus:outline-none focus:ring-2 focus:ring-indigo-500"
						aria-label={m.network_deselect()}
					>&times;</button>
				{/if}
				<h2 class="font-semibold text-gray-900 pr-6">{labelOf.get(node.id) ?? node.label}</h2>
				<div class="mt-3 grid grid-cols-2 divide-x divide-y border-y border-gray-200 sm:grid-cols-3">
					<div class="p-3">
						<div class="text-lg font-semibold">{formatNumber(node.scholar_citations)}</div>
						<div class="text-xs text-gray-600">{clientView ? m.client_kpi_citations() : m.network_scholar_citations()}</div>
					</div>
					{#if !clientView}
						<div class="p-3">
							<div class="text-lg font-semibold">{formatNumber(node.openalex_citations)}</div>
							<div class="text-xs text-gray-600">{m.network_openalex_citations()}</div>
						</div>
					{/if}
					<div class="p-3">
						<div class="text-lg font-semibold">{formatNumber(node.publications)}</div>
						<div class="text-xs text-gray-600">{m.publications_title()}</div>
					</div>
					{#if !clientView}
						<div class="p-3">
							<div class="text-lg font-semibold">{node.h_index}</div>
							<div class="text-xs text-gray-600">{m.network_computed_h()}</div>
						</div>
						<div class="p-3">
							<div class="text-lg font-semibold">{node.openalex_h_index}</div>
							<div class="text-xs text-gray-600">{m.network_openalex_h()}</div>
						</div>
						<div class="p-3">
							<div class="text-lg font-semibold">{node.pagerank.toFixed(6)}</div>
							<div class="text-xs text-gray-600">PageRank</div>
						</div>
					{/if}
				</div>
				<a href="/authors/{node.id}?from=/network&fromLabel={fromLabel}" class="text-sm text-indigo-600 hover:underline mt-3 inline-block focus:outline-none focus:ring-2 focus:ring-indigo-500 rounded">{m.network_view_author()}</a>
			</div>
		{/if}
		</details>

		<section class="surface order-1" aria-labelledby="node-list-heading">
			<div class="surface-header flex flex-wrap items-baseline justify-between gap-2">
				<h2 id="node-list-heading" bind:this={nodeListHeading} class="scroll-mt-4 text-lg font-semibold text-gray-900">{m.network_node_list()}</h2>
				<p class="text-sm text-gray-600" role="status">
					{normalizedQuery
						? m.network_matches({ count: formatNumber(filteredNodes.length), total: formatNumber(nodes.length) })
						: (clientView ? m.client_network_list_total : m.network_total_researchers)({ count: formatNumber(nodes.length) })}
				</p>
			</div>
			{#if filteredNodes.length === 0}
				<p class="px-5 py-8 text-center text-sm text-gray-600">{m.network_no_matches({ query: searchQuery.trim() })}</p>
			{:else}
				<DataScroll>
					<table class="data-table stacked-rows" aria-label={m.network_node_details()}>
						<thead class="bg-gray-50">
							<tr>
								{#each nodeCols as col}
									<SortHeader label={col.label} active={nodeSortKey === col.key} direction={nodeSortDir} onsort={() => toggleNodeSort(col.key)} class={col.key === 'label' ? '' : 'num'} help={clientView && col.key === 'publications' ? m.client_help_researcher_publications() : undefined} />
								{/each}
								<th scope="col" class="hidden sm:table-cell">{m.network_collaborators_column()}</th>
							</tr>
						</thead>
						<tbody class="bg-white divide-y divide-gray-100">
							{#each pageNodes as node (node.id)}
								<tr class="hover:bg-gray-50 focus-within:bg-gray-50">
									<th scope="row" class="font-normal sm:py-2">
										<a href="/authors/{node.id}?from=/network&fromLabel={fromLabel}" class="text-indigo-700 hover:underline">{labelOf.get(node.id) ?? node.label}</a>
									</th>
									<td class="num text-gray-700 sm:py-2" data-label={clientView ? m.client_col_publications() : m.publications_title()}>{formatNumber(node.publications)}</td>
									<td class="num text-gray-700 sm:py-2" data-label={clientView ? m.client_kpi_citations() : 'Scholar'}>{formatNumber(node.scholar_citations)}</td>
									{#if !clientView}<td class="num text-gray-700 sm:py-2" data-label="OpenAlex">{formatNumber(node.openalex_citations)}</td>{/if}
									{#if !clientView}<td class="num text-gray-700 sm:py-2" data-label="H-Index">{node.h_index}</td>{/if}
									{#if !clientView}<td class="num text-gray-700 sm:py-2" data-label="PageRank">{node.pagerank.toFixed(6)}</td>{/if}
									<td class="sm:py-2">
										<button
											id="collaborators-button-{node.id}"
											type="button"
											class="btn-link max-sm:whitespace-nowrap max-sm:text-xs"
											aria-label={m.network_show_collaborators_of({ name: labelOf.get(node.id) ?? node.label })}
											aria-expanded={selectedNode?.id === node.id}
											aria-controls="collaborators-panel"
											onclick={() => void showCollaborators(node)}
										>{m.network_show_collaborators()}</button>
									</td>
								</tr>
							{/each}
						</tbody>
					</table>
				</DataScroll>
				<div class="flex flex-wrap items-center justify-between gap-3 border-t border-gray-200 px-5 py-3">
					<p class="text-sm text-gray-600">{m.network_showing_range({ from: formatNumber(nodeOffset + 1), to: formatNumber(nodeOffset + pageNodes.length), total: formatNumber(filteredNodes.length) })}</p>
					{#if filteredNodes.length > NODE_PAGE}
						<div class="flex gap-2">
							<button type="button" onclick={() => goToNodePage(nodeOffset - NODE_PAGE)} disabled={nodeOffset === 0} class="btn-secondary">{m.common_previous()}</button>
							<button type="button" onclick={() => goToNodePage(nodeOffset + NODE_PAGE)} disabled={nodeOffset + NODE_PAGE >= filteredNodes.length} class="btn-secondary">{m.common_next()}</button>
						</div>
					{/if}
				</div>
			{/if}
		</section>

		<section id="collaborators-panel" class="surface order-1" aria-labelledby="collaborators-heading" hidden={!selectedNode}>
			{#if selectedNode}
				<div class="surface-header flex flex-wrap items-start justify-between gap-2">
					<div>
						<h2 id="collaborators-heading" bind:this={collaboratorsHeading} tabindex="-1" class="text-lg font-semibold text-gray-900 focus:outline-none">{m.network_collaborators_title({ name: labelOf.get(selectedNode.id) ?? selectedNode.label })}</h2>
						<p class="mt-1 text-sm text-gray-600">{m.network_collaborators_help()}</p>
					</div>
					<button type="button" class="btn-secondary" onclick={closeCollaborators}>{m.network_collaborators_close()}</button>
				</div>
				{#if collaborators.length === 0}
					<p class="px-5 py-6 text-sm text-gray-600">{m.network_collaborators_empty()}</p>
				{:else}
					<ul class="max-h-96 divide-y divide-gray-100 overflow-y-auto">
						{#each collaborators as item (item.node.id)}
							<li class="flex flex-wrap items-baseline justify-between gap-2 px-5 py-2 text-sm">
								<a href="/authors/{item.node.id}?from=/network&fromLabel={fromLabel}" class="font-medium text-indigo-700 hover:underline">{labelOf.get(item.node.id) ?? item.node.label}</a>
								<span class="text-gray-600">{m.network_collaborator_shared({ count: formatNumber(item.count) })}</span>
							</li>
						{/each}
					</ul>
				{/if}
			{/if}
		</section>
		</div>
	{/if}
</div>
