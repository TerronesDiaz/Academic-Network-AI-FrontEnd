import { writable, get } from 'svelte/store';
import { browser } from '$app/environment';
import { auth, onAccountSwitch } from '$lib/auth';
import {
	ACTIVE_PROJECT_KEY,
	adoptActiveProject,
	getActiveProject,
	getClientProfile,
	listProductProjects,
	resetActiveProject,
	setActiveProject
} from '$lib/api/client';
import type { ClientProfile, ProductProject } from '$lib/api/types';
import { clearBackContexts } from '$lib/navigation';

/**
 * Who is looking at the dashboard, resolved once per session from GET /cliente/perfil:
 * - administrador: every page and internal tool;
 * - validador: the clear results pages plus the expert review (no project operation, pipeline,
 *   evaluation or paid model benchmarks);
 * - cliente: only the clear results pages.
 * `clientView` means "show the simplified results pages" (cliente and validador).
 *
 * The profile fails closed: if the call fails or `vista` is missing or unknown, the state becomes `error`,
 * the layout keeps every page hidden and offers a retry. It never falls back to the administrator view.
 */
export type View = 'administrador' | 'validador' | 'cliente';

export interface RoleState {
	status: 'unknown' | 'loading' | 'ready' | 'error';
	view: View;
	clientView: boolean;
	displayName: string;
	roles: string[];
	/** Whether this installation serves the research-only tools (pipeline, evaluation, reference sample). */
	internalTools: boolean;
	/** Name of the institutional project the results belong to (empty when it could not be confirmed). */
	projectName: string;
	/** Id of the confirmed institutional project ('' when none). */
	projectId: string;
	/**
	 * State of the institutional scope for the simplified results pages:
	 * - confirmed: a valid project is active;
	 * - choose: the account may open several projects and none is stored; the reader must pick one;
	 * - error: the project list could not be read; no data is loaded until it is confirmed;
	 * - unassigned: a cliente or validador whose account has no valid project; no result page opens;
	 * - none: no scope applies (administrators choose theirs on the Projects page).
	 */
	scope: 'none' | 'confirmed' | 'choose' | 'error' | 'unassigned';
	/** Projects this account may open (for the picker shown to clientes and validadores). */
	projects: ProjectOption[];
	/** Name of the project adopted because it was chosen in another tab ('' when there is nothing to announce). */
	scopeNotice: string;
	/**
	 * A project chosen in another tab while this one has a review in progress. This tab keeps its own scope and
	 * offers the change; it is applied only when the reader asks for it (see applyPendingScope).
	 */
	pendingScope: ProjectOption | null;
}

export interface ProjectOption {
	id: string;
	name: string;
}

const VIEWS: readonly View[] = ['administrador', 'validador', 'cliente'];

// ── Unsaved work ─────────────────────────────────────────────────────────────
// Review pages report here when they hold notes, decisions or annotations not yet saved, so that a project
// chosen in another tab does not remount them and discard that work without asking.
const unsavedOwners = new Set<object>();
/** Whether some page of this tab holds unsaved review work. */
export const unsavedWork = writable(false);

/** Marks (or clears) unsaved work held by `owner`; call it with false when the page is destroyed. */
export function setUnsavedWork(owner: object, dirty: boolean): void {
	if (dirty) unsavedOwners.add(owner);
	else unsavedOwners.delete(owner);
	unsavedWork.set(unsavedOwners.size > 0);
}

function clearUnsavedWork(): void {
	unsavedOwners.clear();
	unsavedWork.set(false);
}

/** A review is in progress: unsaved work, or a validator working on the expert review pages. */
function reviewInProgress(state: RoleState): boolean {
	if (unsavedOwners.size > 0) return true;
	return state.view === 'validador' && browser && /^\/validation(\/|$)/i.test(window.location.pathname);
}

// Until the profile is known the most restrictive view applies.
const initial: RoleState = {
	status: 'unknown',
	view: 'cliente',
	clientView: true,
	displayName: '',
	roles: [],
	internalTools: false,
	projectName: '',
	projectId: '',
	scope: 'none',
	projects: [],
	scopeNotice: '',
	pendingScope: null
};

export const role = writable<RoleState>(initial);

let pending: Promise<void> | null = null;
// Bumped on logout so a profile request that outlives its session is discarded.
let generation = 0;

type ScopeState = Pick<RoleState, 'projectName' | 'projectId' | 'scope' | 'projects'>;

/**
 * Validates the stored active project against the projects this account may open (GET /v1/projects).
 * A stored id that is not in the list is discarded. For clientes and validadores:
 * - exactly one valid project: it becomes the active scope automatically;
 * - several and none stored: the reader picks one (scope 'choose'); nothing is chosen silently;
 * - the list cannot be read: scope 'error'; the layout keeps the result pages hidden and offers a retry.
 * Administrators choose their project on the Projects page.
 */
async function ensureActiveProject(view: View): Promise<ScopeState> {
	const empty: ScopeState = { projectName: '', projectId: '', scope: 'none', projects: [] };
	if (!browser) return empty;
	const stored = getActiveProject();
	let projects: ProductProject[];
	try {
		projects = await listProductProjects();
	} catch {
		// Without the list the stored scope cannot be confirmed. Clients and validators wait for a retry.
		return view === 'administrador' ? empty : { ...empty, scope: 'error' };
	}
	const valid = Array.isArray(projects) ? projects.filter((project) => project && typeof project.id === 'string' && project.id) : [];
	const options: ProjectOption[] = valid.map((project) => ({ id: project.id, name: project.name ?? '' }));
	const current = stored ? valid.find((project) => project.id === stored) : undefined;
	if (current) return { projectName: current.name ?? '', projectId: current.id, scope: 'confirmed', projects: options };
	if (stored) setActiveProject(null);
	if (view === 'administrador') return { ...empty, projects: options };
	if (valid.length === 1) {
		setActiveProject(valid[0].id);
		return { projectName: valid[0].name ?? '', projectId: valid[0].id, scope: 'confirmed', projects: options };
	}
	if (valid.length > 1) return { ...empty, scope: 'choose', projects: options };
	// No valid project: clients and validators must not open results without an institutional scope.
	return { ...empty, scope: 'unassigned' };
}

/** Makes one of the account's projects the active institutional scope (clientes and validadores). */
export function chooseProject(projectId: string): void {
	const state = get(role);
	const option = state.projects.find((project) => project.id === projectId);
	if (!option) return;
	setActiveProject(option.id);
	role.set({ ...state, projectId: option.id, projectName: option.name, scope: 'confirmed', scopeNotice: '', pendingScope: null });
}

/** Applies, on the reader's request, the project chosen in another tab during a review (remounts the page). */
export function applyPendingScope(): void {
	const state = get(role);
	const option = state.pendingScope && state.projects.find((project) => project.id === state.pendingScope?.id);
	if (state.status !== 'ready' || !option) {
		if (state.pendingScope) role.set({ ...state, pendingScope: null });
		return;
	}
	adoptActiveProject(option.id);
	clearUnsavedWork();
	role.set({
		...state,
		projectId: option.id,
		projectName: option.name,
		scope: 'confirmed',
		scopeNotice: option.name || option.id,
		pendingScope: null
	});
}

/** Hides the notice about a project adopted from another tab. */
export function dismissScopeNotice(): void {
	const state = get(role);
	if (state.scopeNotice) role.set({ ...state, scopeNotice: '' });
}

/**
 * A project chosen in another tab (localStorage `storage` event). For clientes and validadores this tab adopts
 * it when it is one of the account's projects: the tab's request scope and the header change together, and the
 * layout remounts the page (keyed by projectId) so every result is read again under the new project before it
 * is shown. While a review is in progress (unsaved work, or a validator on the review pages) the tab keeps its
 * own scope and only offers the change (pendingScope), so no review is discarded silently. Anything else
 * (logout, an id this account cannot open) leaves this tab's own scope untouched, so requests and header keep
 * agreeing. Administrators keep each tab's scope independent: their pages set the project explicitly and a
 * shared change would make two open projects overwrite each other.
 */
function onStorage(event: StorageEvent): void {
	if (event.storageArea !== localStorage || event.key !== ACTIVE_PROJECT_KEY) return;
	const next = event.newValue;
	const state = get(role);
	if (state.status !== 'ready' || !state.clientView || !next) return;
	if (next === state.projectId) {
		// The other tab came back to this tab's project: nothing left to offer.
		if (state.pendingScope) role.set({ ...state, pendingScope: null });
		return;
	}
	if (state.scope !== 'confirmed' && state.scope !== 'choose') return;
	const option = state.projects.find((project) => project.id === next);
	if (!option) return;
	if (state.scope === 'confirmed' && reviewInProgress(state)) {
		role.set({ ...state, pendingScope: option });
		return;
	}
	adoptActiveProject(option.id);
	role.set({
		...state,
		projectId: option.id,
		projectName: option.name,
		scope: 'confirmed',
		scopeNotice: option.name || option.id,
		pendingScope: null
	});
}

/** Reads the project list again after it failed. */
export async function retryScope(): Promise<void> {
	const state = get(role);
	if (state.status !== 'ready') return;
	const current = generation;
	const scope = await ensureActiveProject(state.view);
	if (current === generation) role.set({ ...get(role), ...scope });
}

/** The view the profile grants, or null when `vista` is missing or not one of the known views (fail closed). */
export function resolveView(profile: Pick<ClientProfile, 'vista'> | null | undefined): View | null {
	if (!profile || typeof profile !== 'object') return null;
	const vista: unknown = profile.vista;
	return typeof vista === 'string' && (VIEWS as readonly string[]).includes(vista) ? (vista as View) : null;
}

export function loadRole(): Promise<void> {
	if (get(role).status !== 'unknown') return pending ?? Promise.resolve();
	role.set({ ...initial, status: 'loading' });
	const current = generation;
	pending = (async () => {
		let next: RoleState;
		try {
			const profile = await getClientProfile();
			const view = resolveView(profile);
			if (!view) throw new Error('Unknown dashboard view');
			const scope = await ensureActiveProject(view);
			next = {
				status: 'ready',
				view,
				clientView: view !== 'administrador',
				displayName: typeof profile.display_name === 'string' ? profile.display_name : '',
				roles: Array.isArray(profile.roles) ? profile.roles : [],
				// An API that predates the flag serves every tool.
				internalTools: profile.herramientas_internas !== false,
				scopeNotice: '',
				pendingScope: null,
				...scope
			};
		} catch {
			next = { ...initial, status: 'error' };
		}
		if (current === generation) {
			role.set(next);
			pending = null;
		}
	})();
	return pending;
}

/** Asks for the profile again after a failed attempt. */
export function retryRole(): Promise<void> {
	if (get(role).status === 'error') role.set(initial);
	return loadRole();
}

/**
 * Forgets everything resolved for the previous session: pending profile reads are discarded, the tab's scope and
 * ways back are cleared and the role returns to 'unknown', so the layout hides every page at once until profile
 * and scope are resolved again for the current account.
 */
function resetSession(): void {
	generation += 1;
	pending = null;
	resetActiveProject();
	clearBackContexts();
	clearUnsavedWork();
	role.set(initial);
}

if (browser) {
	auth.subscribe((loggedIn) => {
		if (!loggedIn) resetSession();
	});
	// Another tab signed in with a different account: this tab's identity changed under it.
	onAccountSwitch(resetSession);
	window.addEventListener('storage', onStorage);
}

export const CLIENT_HOME = '/inicio';
export const STAFF_HOME = '/projects';

export function homeFor(state: RoleState): string {
	return state.view === 'administrador' ? STAFF_HOME : CLIENT_HOME;
}

/**
 * Canonical form of a route path for permission checks: percent-decoded (repeatedly, so double encoding
 * cannot hide a segment), duplicate slashes collapsed, dot segments resolved, trailing slash removed and
 * lower-cased. Returns null when the path cannot be decoded; callers must then deny access.
 */
export function normalizePath(pathname: string): string | null {
	let path = pathname;
	try {
		for (let i = 0; i < 3 && /%[0-9a-f]{2}/i.test(path); i += 1) path = decodeURIComponent(path);
	} catch {
		return null;
	}
	if (/%[0-9a-f]{2}/i.test(path)) return null;
	const segments: string[] = [];
	for (const segment of path.replace(/\\/g, '/').split('/')) {
		if (segment === '' || segment === '.') continue;
		if (segment === '..') segments.pop();
		else segments.push(segment);
	}
	return ('/' + segments.join('/')).toLowerCase();
}

function matchesClientPath(path: string): boolean {
	if (['/', '/login', CLIENT_HOME, '/network', '/indicators'].includes(path)) return true;
	return /^\/(authors|publications)(\/\d+)?$/.test(path);
}

/** Routes a client may open. Everything else redirects to the client home. */
export function isClientPath(pathname: string): boolean {
	const path = normalizePath(pathname);
	return path !== null && matchesClientPath(path);
}

/** Expert review pages a validator may open (the paid model benchmark stays with administrators). */
export function isValidatorPath(pathname: string): boolean {
	const path = normalizePath(pathname);
	if (path === null) return false;
	if (matchesClientPath(path)) return true;
	return /^\/validation(\/|$)/.test(path) && !/^\/validation\/gold\/pilot(\/|$)/.test(path);
}

/** Whether the current view may open a route; other routes redirect to the view's home. */
export function isAllowedPath(state: RoleState, pathname: string): boolean {
	if (state.status !== 'ready') return false;
	if (state.view === 'cliente') return isClientPath(pathname);
	if (state.view === 'validador') return isValidatorPath(pathname);
	return true;
}
