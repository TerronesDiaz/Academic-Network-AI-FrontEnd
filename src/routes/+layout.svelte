<script lang="ts">
	import '../app.css';
	import { page } from '$app/stores';
	import { auth } from '$lib/auth';
	import { goto } from '$app/navigation';
	import { browser } from '$app/environment';
	import { logout as apiLogout } from '$lib/api/client';
	import { onMount } from 'svelte';
	import LanguageSelector from '$lib/components/LanguageSelector.svelte';
	import { role, loadRole, retryRole, retryScope, chooseProject, dismissScopeNotice, applyPendingScope, unsavedWork, homeFor, isAllowedPath, CLIENT_HOME } from '$lib/role';
	import * as m from '$lib/paraglide/messages.js';

	let { children } = $props();
	let loggedIn = $derived($auth);
	let sessionReady = $state(false);
	let menuOpen = $state(false);
	let menuBtn = $state<HTMLButtonElement | undefined>(undefined);

	onMount(() => {
		sessionReady = true;
	});

	let roleReady = $derived($role.status === 'ready');
	let roleFailed = $derived($role.status === 'error');
	let retryingRole = $state(false);
	let clientView = $derived(roleReady && $role.clientView);
	let blockedForClient = $derived(roleReady && !isAllowedPath($role, $page.url.pathname));
	// Clients and validators only see results once the institutional scope is confirmed.
	let scopeChoice = $derived(clientView && $role.scope === 'choose');
	let scopeFailed = $derived(clientView && $role.scope === 'error');
	// A cliente or validador without any valid project: no result page opens, only a neutral message.
	let scopeUnassigned = $derived(clientView && $role.scope === 'unassigned');
	let showPicker = $derived(clientView && $role.projects.length > 1 && ($role.scope === 'choose' || $role.scope === 'confirmed'));
	let retryingScope = $state(false);

	async function retryProjects() {
		retryingScope = true;
		try {
			await retryScope();
		} finally {
			retryingScope = false;
		}
	}

	function onProjectChange(event: Event) {
		const value = (event.currentTarget as HTMLSelectElement).value;
		if (value) chooseProject(value);
	}

	$effect(() => {
		if (browser && sessionReady && $auth && $role.status === 'unknown') void loadRole();
	});

	$effect(() => {
		if (!browser || !sessionReady) return;
		const pathname = $page.url.pathname;
		if (!$auth && pathname !== '/login') {
			void goto('/login', { replaceState: true });
		} else if ($auth && roleReady && pathname === '/login') {
			void goto(homeFor($role), { replaceState: true });
		} else if ($auth && blockedForClient) {
			void goto(homeFor($role), { replaceState: true });
		}
	});

	async function retryProfile() {
		retryingRole = true;
		try {
			await retryRole();
		} finally {
			retryingRole = false;
		}
	}

	async function handleLogout() {
		menuOpen = false;
		await apiLogout();
		await goto('/login', { replaceState: true });
	}

	function closeMenu() {
		menuOpen = false;
		menuBtn?.focus();
	}

	const staffNav = [
		{ href: '/projects', label: m.nav_projects() },
		{ href: '/validation', label: m.nav_validation() },
		{ href: '/authors', label: m.nav_authors() },
		{ href: '/publications', label: m.nav_publications() },
		{ href: '/network', label: m.nav_network() },
		{ href: '/indicators', label: m.nav_indicators() },
		{ href: CLIENT_HOME, label: m.nav_client_preview() },
	];

	const clientNav = [
		{ href: CLIENT_HOME, label: m.nav_client_home() },
		{ href: '/authors', label: m.nav_authors() },
		{ href: '/publications', label: m.nav_client_publications() },
		{ href: '/network', label: m.nav_client_network() },
		{ href: '/indicators', label: m.nav_indicators() },
	];

	// Validators: the clear results pages plus the expert review.
	const validatorNav = [clientNav[0], { href: '/validation', label: m.nav_validation() }, ...clientNav.slice(1)];

	let navItems = $derived(!clientView ? staffNav : $role.view === 'validador' ? validatorNav : clientNav);

	function isCurrent(href: string) {
		return $page.url.pathname.startsWith(href);
	}
</script>

<svelte:head>
	<title>AcademicNetwork</title>
</svelte:head>

{#if loggedIn && scopeUnassigned}
	<!-- No institution assigned yet: nothing is loaded and no navigation is offered, only signing out. -->
	<div class="min-h-screen grid place-items-center bg-gray-50 px-4">
		<div class="max-w-md space-y-4 text-center" role="status">
			<p class="text-base text-gray-800">{m.scope_unassigned()}</p>
			<div class="flex flex-wrap items-center justify-center gap-3">
				<button class="btn-secondary" onclick={handleLogout}>{m.nav_logout()}</button>
				<LanguageSelector />
			</div>
		</div>
	</div>
{:else if loggedIn && roleFailed}
	<!-- The profile could not be confirmed: keep every page hidden (fail closed) and offer a retry. -->
	<div class="min-h-screen grid place-items-center bg-gray-50 px-4">
		<div class="max-w-md space-y-4 text-center" role="alert">
			<p class="text-base font-semibold text-gray-900">{m.role_load_error_title()}</p>
			<p class="text-sm text-gray-600">{m.role_load_error_help()}</p>
			<div class="flex justify-center gap-3">
				<button class="btn-primary" onclick={retryProfile} disabled={retryingRole}>{retryingRole ? m.common_loading() : m.common_retry()}</button>
				<button class="btn-secondary" onclick={handleLogout}>{m.nav_logout()}</button>
			</div>
		</div>
	</div>
{:else if (!sessionReady && !loggedIn) || (loggedIn && !roleReady)}
	<div class="min-h-screen grid place-items-center bg-gray-50" role="status" aria-live="polite">
		<p class="text-sm text-gray-500">{m.session_checking()}</p>
	</div>
{:else if loggedIn}
	<a href="#main-content" class="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:bg-indigo-700 focus:text-white focus:px-4 focus:py-2 focus:rounded">
		{m.nav_skip_content()}
	</a>

	<div class="min-h-screen bg-gray-50">
		<nav class="border-b border-gray-200 bg-white text-gray-700" aria-label={m.nav_main()}>
			<div class="max-w-screen-2xl mx-auto px-4 sm:px-6 lg:px-8">
				<div class="flex h-14 items-center justify-between gap-4">
					<div class="flex items-center gap-2">
						<a href={clientView ? CLIENT_HOME : '/'} class="text-base font-semibold tracking-tight text-gray-950" aria-label={m.nav_home()}>AcademicNetwork</a>
						{#if showPicker}
							<!-- Several institutional projects: the reader chooses which one the results refer to. -->
							<label class="hidden items-center border-l border-gray-200 pl-2 sm:flex">
								<span class="sr-only">{m.scope_picker_label()}</span>
								<select class="max-w-[16rem] truncate rounded border border-gray-300 bg-white px-2 py-1 text-sm text-gray-700" value={$role.projectId} onchange={onProjectChange}>
									{#if !$role.projectId}<option value="" disabled>{m.scope_picker_placeholder()}</option>{/if}
									{#each $role.projects as project (project.id)}
										<option value={project.id}>{project.name || project.id}</option>
									{/each}
								</select>
							</label>
						{:else if clientView && $role.projectName}
							<!-- The institutional scope every result page refers to. -->
							<span class="hidden max-w-[16rem] truncate border-l border-gray-200 pl-2 text-sm text-gray-500 sm:inline" title={m.nav_scope_label({ name: $role.projectName })}>
								<span class="sr-only">{m.nav_scope_label({ name: $role.projectName })}</span>
								<span aria-hidden="true">{$role.projectName}</span>
							</span>
						{/if}
						<button
							bind:this={menuBtn}
							class="rounded p-2 text-gray-600 lg:hidden"
							aria-label={menuOpen ? m.nav_close_menu() : m.nav_open_menu()}
							aria-expanded={menuOpen}
							onclick={() => (menuOpen = !menuOpen)}
						>
							<svg class="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
								<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d={menuOpen ? "M6 18L18 6M6 6l12 12" : "M4 6h16M4 12h16M4 18h16"}/>
							</svg>
						</button>
					</div>
					<div class="hidden h-full items-center gap-1 lg:flex">
						<LanguageSelector compact />
						{#each navItems as item}
							<a
								href={item.href}
							class="flex h-full items-center whitespace-nowrap border-b-2 px-3 text-sm transition-colors {isCurrent(item.href) ? 'border-indigo-600 font-semibold text-indigo-800' : 'border-transparent text-gray-600 hover:border-gray-300 hover:text-gray-950'}"
								aria-current={isCurrent(item.href) ? 'page' : undefined}
							>{item.label}</a>
						{/each}
						<button onclick={handleLogout} class="ml-3 text-sm text-gray-600 hover:text-gray-950 hover:underline">{m.nav_logout()}</button>
					</div>
				</div>
				{#if clientView && $role.projectName}
					<!-- Small screens: the institution stays visible on a second line; the selector lives in the menu. -->
					<p class="-mt-2 truncate pb-2 text-xs text-gray-500 sm:hidden" title={m.nav_scope_label({ name: $role.projectName })}>
						<span class="sr-only">{m.nav_scope_label({ name: $role.projectName })}</span>
						<span aria-hidden="true">{$role.projectName}</span>
					</p>
				{/if}
			</div>
			{#if menuOpen}
				<div class="space-y-1 border-t border-gray-200 px-4 py-3 lg:hidden" role="menu">
					{#if showPicker}
						<label class="block px-3 pb-2 text-xs text-gray-500 sm:hidden" role="none">
							<span class="block pb-1">{m.scope_picker_label()}</span>
							<select class="w-full rounded border border-gray-300 bg-white px-2 py-1 text-sm text-gray-700" value={$role.projectId} onchange={onProjectChange}>
								{#if !$role.projectId}<option value="" disabled>{m.scope_picker_placeholder()}</option>{/if}
								{#each $role.projects as project (project.id)}
									<option value={project.id}>{project.name || project.id}</option>
								{/each}
							</select>
						</label>
					{/if}
					{#each navItems as item}
						<a
							href={item.href}
							class="block border-l-2 px-3 py-2 text-sm {isCurrent(item.href) ? 'border-indigo-600 font-semibold text-indigo-800' : 'border-transparent text-gray-700'}"
							aria-current={isCurrent(item.href) ? 'page' : undefined}
							role="menuitem"
							onclick={closeMenu}
						>{item.label}</a>
					{/each}
					<div class="px-3 py-2"><LanguageSelector /></div>
					<button onclick={handleLogout} class="block w-full px-3 py-2 text-left text-sm text-gray-700 hover:underline" role="menuitem">{m.nav_logout()}</button>
				</div>
			{/if}
		</nav>
		<main id="main-content" class="mx-auto max-w-screen-2xl px-4 py-5 sm:px-6 lg:px-8" tabindex="-1">
			{#if $role.pendingScope && clientView && !blockedForClient}
				<!-- A project was chosen in another tab during a review: this tab keeps its scope until the reader switches. -->
				<div class="notice-warning mb-4 flex flex-wrap items-start justify-between gap-3" role="status">
					<div class="space-y-1">
						<p>{m.scope_pending_other_tab({ name: $role.pendingScope.name || $role.pendingScope.id, current: $role.projectName || $role.projectId })}</p>
						{#if $unsavedWork}<p class="text-sm">{m.scope_pending_unsaved()}</p>{/if}
					</div>
					<button type="button" class="btn-secondary shrink-0" onclick={applyPendingScope}>{m.scope_pending_switch()}</button>
				</div>
			{/if}
			{#if $role.scopeNotice && clientView && !blockedForClient}
				<!-- The project was changed in another tab and this tab adopted it; each page reports its own loading. -->
				<div class="notice-neutral mb-4 flex items-start justify-between gap-3" role="status">
					<p>{m.scope_changed_other_tab({ name: $role.scopeNotice })}</p>
					<button type="button" class="shrink-0 text-sm underline" onclick={dismissScopeNotice}>{m.common_close()}</button>
				</div>
			{/if}
			{#if blockedForClient}
				<p class="sr-only" role="status">{m.redirecting()}</p>
			{:else if scopeFailed}
				<!-- The project list could not be read: no result is loaded under an unconfirmed scope. -->
				<div class="mx-auto max-w-md space-y-4 py-16 text-center" role="alert">
					<p class="text-base font-semibold text-gray-900">{m.scope_error_title()}</p>
					<p class="text-sm text-gray-600">{m.scope_error_help()}</p>
					<button class="btn-primary" onclick={retryProjects} disabled={retryingScope}>{retryingScope ? m.common_loading() : m.common_retry()}</button>
				</div>
			{:else if scopeChoice}
				<!-- Several projects and none chosen yet: nothing is loaded until the reader picks one. -->
				<div class="mx-auto max-w-md space-y-4 py-16 text-center">
					<h1 class="text-base font-semibold text-gray-900">{m.scope_choose_title()}</h1>
					<p class="text-sm text-gray-600">{m.scope_choose_help()}</p>
					<label class="block text-left text-sm text-gray-700">
						<span class="font-medium">{m.scope_picker_label()}</span>
						<select class="mt-1 w-full rounded border border-gray-300 bg-white px-3 py-2 text-sm" value="" onchange={onProjectChange}>
							<option value="" disabled>{m.scope_picker_placeholder()}</option>
							{#each $role.projects as project (project.id)}
								<option value={project.id}>{project.name || project.id}</option>
							{/each}
						</select>
					</label>
				</div>
			{:else}
				<!-- Changing the project remounts the page so every result is read again under the new scope. -->
				{#key $role.projectId}
					{@render children()}
				{/key}
			{/if}
		</main>
	</div>
{:else}
	<div class="min-h-screen bg-gray-50">
		<div class="absolute right-4 top-4 z-10 text-gray-700"><LanguageSelector /></div>
		<main class="max-w-screen-2xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
			{@render children()}
		</main>
	</div>
{/if}
