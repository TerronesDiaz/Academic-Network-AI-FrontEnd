<script lang="ts">
	import { goto } from '$app/navigation';
	import { getClientPublication } from '$lib/api/client';
	import type { ClientConfidence, ClientPublication } from '$lib/api/types';
	import * as m from '$lib/paraglide/messages.js';
	import { formatCount, formatDate, formatDateTime } from '$lib/i18n/format';
	import { userError } from '$lib/i18n/errors';
	import StatusMessage from './StatusMessage.svelte';
	import LoadingNotice from './LoadingNotice.svelte';
	import HelpHint from './HelpHint.svelte';
	import { pathWithQuery, withBack } from '$lib/navigation';
	import { displayName, titleAbbreviatedAtSource } from '$lib/names';
	import { page } from '$app/stores';

	let { publicationId, backUrl, backLabel }: { publicationId: number; backUrl: string; backLabel: string } = $props();

	let pub = $state<ClientPublication | null>(null);
	let loading = $state(true);
	let error = $state('');

	async function fetchData(id: number) {
		loading = true;
		error = '';
		pub = null;
		try {
			const data = await getClientPublication(id);
			// Discard a response that arrives after the user moved to another publication.
			if (id !== publicationId) return;
			pub = data;
		} catch (e) {
			if (id !== publicationId) return;
			error = userError(e, m.client_pub_load_error());
		} finally {
			if (id === publicationId) loading = false;
		}
	}

	$effect(() => {
		void fetchData(publicationId);
	});

	const confidenceLabel: Record<ClientConfidence, () => string> = {
		alta: m.client_confidence_alta,
		media: m.client_confidence_media,
		baja: m.client_confidence_baja
	};

	// Neutral shades: the level reads from the text, never from an alarm colour.
	const confidenceClass: Record<ClientConfidence, string> = {
		alta: 'badge-info',
		media: 'badge-neutral',
		baja: 'badge-neutral'
	};

	let authors = $derived(
		(pub?.autores ?? [])
			.map((author, index) => ({ author, order: author.posicion ?? index }))
			.sort((a, b) => a.order - b.order)
			.map(({ author }) => author)
	);

	let retrievedAt = $derived(formatDateTime(pub?.recuperada_el));
	let attention = $derived(pub?.atencion?.status === 'OK' ? pub.atencion : null);
	// Researcher links return to this publication, which in turn keeps its own way back to the list.
	let hereUrl = $derived(pathWithQuery($page.url));
</script>

<svelte:head><title>{pub?.titulo ? `${pub.titulo} · AcademicNetwork` : `${m.publications_title()} · AcademicNetwork`}</title></svelte:head>

<div class="app-page">
	<nav>
		<button onclick={() => goto(backUrl)} class="btn-link">&larr; {backLabel}</button>
	</nav>

	{#if loading}
		<div class="space-y-4" aria-busy="true">
			<LoadingNotice />
			<div class="surface animate-pulse p-6" aria-hidden="true">
				<div class="mb-4 h-7 w-3/4 rounded bg-gray-200"></div>
				<div class="h-5 w-1/3 rounded bg-gray-100"></div>
			</div>
		</div>
	{:else if error}
		<StatusMessage message={error} onretry={() => void fetchData(publicationId)} />
	{:else if pub}
		<article class="surface" aria-labelledby="pub-title">
			<div class="surface-body space-y-5">
				<h1 id="pub-title" class="page-heading">{pub.titulo}</h1>
				{#if titleAbbreviatedAtSource(pub.titulo)}<p class="mt-1 text-xs text-gray-500">{m.title_abbreviated_at_source()}</p>{/if}

				<div class="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,18rem)]">
					<dl class="grid grid-cols-1 gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
						<div>
							<dt class="text-gray-500">{m.client_pub_journal()}</dt>
							<dd class="font-medium text-gray-900">{pub.revista || m.common_not_available()}</dd>
						</div>
						<div>
							<dt class="text-gray-500">{m.client_pub_year()}</dt>
							<dd class="font-medium text-gray-900">{pub.anio ?? m.common_not_available()}</dd>
						</div>
						<div>
							<dt class="text-gray-500">DOI</dt>
							<dd class="font-medium break-all">
								{#if pub.doi}
									<a href="https://doi.org/{pub.doi}" target="_blank" rel="noopener noreferrer" class="text-indigo-700 hover:underline" aria-label="DOI {pub.doi} ({m.common_opens_new_tab()})">{pub.doi}</a>
								{:else}{m.common_not_available()}{/if}
							</dd>
						</div>
						{#if pub.scholar_url}
							<div>
								<dt class="text-gray-500">Google Scholar</dt>
								<dd class="font-medium">
									<a href={pub.scholar_url} target="_blank" rel="noopener noreferrer" class="text-indigo-700 hover:underline" aria-label="{m.publication_view_scholar()} ({m.common_opens_new_tab()})">{m.publication_view_scholar()}</a>
								</dd>
							</div>
						{/if}
					</dl>

					<div class="rounded-lg border border-gray-200 px-4 py-3">
						<p class="metric-label">{m.client_kpi_citations()}</p>
						<p class="metric-value">{formatCount(pub.citas_scholar)}</p>
					</div>
				</div>

				<p class="text-xs text-gray-500">
					{retrievedAt ? m.client_pub_retrieved({ date: retrievedAt }) : m.client_pub_retrieved_unavailable()}
				</p>
			</div>
		</article>

		<section class="surface" aria-labelledby="pub-authors-heading">
			<div class="surface-header">
				<h2 id="pub-authors-heading" class="section-title">{m.client_pub_authors()}</h2>
				<p class="section-description">{m.client_pub_authors_help()}</p>
			</div>
			{#if authors.length === 0}
				<p class="px-5 py-4 text-sm text-gray-600">{m.client_pub_no_authors()}</p>
			{:else}
			<ol class="divide-y divide-gray-100">
				{#each authors as author, i}
					{@const identifiedAt = formatDateTime(author.identificado_el)}
					<li class="flex gap-4 px-5 py-3">
						<span class="w-6 shrink-0 text-right text-sm tabular-nums text-gray-400">{i + 1}</span>
						<div class="min-w-0 flex-1 space-y-1">
							{#if author.identificado}
								<div class="flex flex-wrap items-center gap-2">
									<!-- The name links to the researcher profile only when one exists locally; the identification
									     data below is shown either way. -->
									{#if author.investigador_id != null}
										<a href={withBack(`/authors/${author.investigador_id}`, hereUrl, m.client_back_publication_target())} class="font-medium text-indigo-700 hover:underline">{displayName(author.nombre) || author.firma || m.client_pub_unnamed_author()}</a>
									{:else}
										<span class="font-medium text-gray-900">{displayName(author.nombre) || author.firma || m.client_pub_unnamed_author()}</span>
									{/if}
									<span class="inline-flex items-center">
										{#if author.confianza && confidenceLabel[author.confianza]}
											<span class="badge {confidenceClass[author.confianza]}">{confidenceLabel[author.confianza]()}</span>
										{:else}
											<span class="badge badge-neutral">{m.client_confidence_unavailable()}</span>
										{/if}<HelpHint text={m.client_help_confidence()} />
									</span>
									{#if author.origen === 'ranker'}
										<span class="inline-flex items-center"><span class="badge badge-neutral">{m.client_provisional()}</span><HelpHint text={m.client_help_provisional()} /></span>
									{/if}
								</div>
								<!-- Every identified author, whatever the origin: confidence, identification date and time (or that
								     it is not available) and, whenever the model was consulted, its answer. -->
								<p class="text-xs text-gray-600">{identifiedAt ? m.client_identified_at({ date: identifiedAt }) : m.client_identified_unavailable()}</p>
								{#if author.respuesta_modelo}
									<details class="text-sm">
										<summary class="cursor-pointer text-xs font-medium text-indigo-700">{m.client_model_answer()}</summary>
										<p class="mt-1 whitespace-pre-line border-l-2 border-gray-200 pl-3 text-gray-700">{author.respuesta_modelo}</p>
									</details>
								{/if}
							{:else}
								<span class="text-gray-500">{displayName(author.nombre) || author.firma || m.client_pub_unnamed_author()}</span>
							{/if}
						</div>
					</li>
				{/each}
			</ol>
			{/if}
		</section>

		{#if attention}
			<section class="surface" aria-labelledby="pub-attention-heading">
				<div class="surface-header">
					<h2 id="pub-attention-heading" class="section-title">{m.client_attention_title()}</h2>
					<p class="section-description">{m.client_attention_description()}</p>
				</div>
				<div class="surface-body space-y-3">
					<dl class="metric-strip">
						<div class="metric-cell">
							<dt class="metric-label">{m.client_attention_score()}<HelpHint text={m.client_help_altmetric()} /></dt>
							<dd class="metric-value">{formatCount(attention.score, 1)}</dd>
							<dd class="metric-hint">{m.client_help_altmetric_short()}</dd>
						</div>
						<div class="metric-cell"><dt class="metric-label">{m.client_attention_mentions()}<HelpHint text={m.client_help_mentions()} /></dt><dd class="metric-value">{formatCount(attention.posts)}</dd></div>
						<div class="metric-cell"><dt class="metric-label">{m.client_attention_accounts()}<HelpHint text={m.client_help_accounts()} /></dt><dd class="metric-value">{formatCount(attention.accounts)}</dd></div>
						<div class="metric-cell"><dt class="metric-label">{m.client_attention_readers()}</dt><dd class="metric-value">{formatCount(attention.mendeley_readers)}</dd></div>
					</dl>
					<p class="text-xs text-gray-500">
						{attention.captured_at ? m.client_attention_source({ date: formatDate(attention.captured_at, { dateStyle: 'long' }) }) : m.client_attention_source_plain()}
					</p>
				</div>
			</section>
		{/if}
	{/if}
</div>
