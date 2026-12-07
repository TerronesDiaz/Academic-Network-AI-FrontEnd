import { writable, get } from 'svelte/store';
import { browser } from '$app/environment';

const ACCESS_KEY = 'access_token';
const REFRESH_KEY = 'refresh_token';

/**
 * The account a token belongs to (its JWT `sub` claim), or null when the token is missing or cannot be read.
 * It is only compared with the previous value to tell a token refresh (same account) from a change of account;
 * the API still verifies every token.
 */
function subjectOf(token: string | null): string | null {
	if (!token) return null;
	const part = token.split('.')[1];
	if (!part) return null;
	try {
		const base64 = part.replace(/-/g, '+').replace(/_/g, '/');
		const payload = JSON.parse(atob(base64 + '='.repeat((4 - (base64.length % 4)) % 4))) as { sub?: unknown };
		return typeof payload.sub === 'string' || typeof payload.sub === 'number' ? String(payload.sub) : null;
	} catch {
		return null;
	}
}

function readToken(): string | null {
	if (!browser) return null;
	try {
		return localStorage.getItem(ACCESS_KEY);
	} catch {
		return null;
	}
}

// Bumped every time the session of this tab changes (login, logout, another account). A request started under an
// earlier session discards its response instead of showing it (see $lib/api/client).
let epoch = 0;
let identity: string | null = subjectOf(readToken());
const switchListeners = new Set<() => void>();

/** The current session generation; compare it before and after a request to discard stale responses. */
export function sessionEpoch(): number {
	return epoch;
}

/**
 * Runs `listener` when another tab replaces this tab's session with a different account while this tab stays
 * signed in. Logout and login elsewhere are reported through the `auth` store itself.
 */
export function onAccountSwitch(listener: () => void): () => void {
	switchListeners.add(listener);
	return () => switchListeners.delete(listener);
}

function createAuth() {
	const store = writable(!!readToken());

	return {
		subscribe: store.subscribe,
		login(token: string, refresh: string) {
			if (browser) {
				localStorage.setItem(ACCESS_KEY, token);
				localStorage.setItem(REFRESH_KEY, refresh);
			}
			epoch += 1;
			identity = subjectOf(token);
			store.set(true);
		},
		session() {
			store.set(true);
		},
		logout() {
			if (browser) {
				localStorage.removeItem(ACCESS_KEY);
				localStorage.removeItem(REFRESH_KEY);
				localStorage.removeItem('active_project_id');
			}
			epoch += 1;
			identity = null;
			store.set(false);
		},
		/**
		 * A change of the stored token made by another tab (`storage` event):
		 * - token removed: this tab is signed out too and the layout sends it to /login;
		 * - token for the same account (a refresh): nothing changes;
		 * - token for another account, or one that cannot be read: every pending response is discarded and the
		 *   listeners hide the content and resolve profile and scope again before any result is shown;
		 * - a token while this tab was signed out: this tab signs in with it.
		 */
		externalChange() {
			const token = readToken();
			const loggedIn = get(store);
			if (!token) {
				if (!loggedIn) return;
				epoch += 1;
				identity = null;
				store.set(false);
				return;
			}
			const subject = subjectOf(token);
			if (loggedIn && subject !== null && subject === identity) return;
			epoch += 1;
			identity = subject;
			if (!loggedIn) {
				store.set(true);
				return;
			}
			for (const listener of switchListeners) listener();
		}
	};
}

export const auth = createAuth();

if (browser) {
	window.addEventListener('storage', (event: StorageEvent) => {
		if (event.storageArea !== localStorage) return;
		// key === null: the whole storage was cleared.
		if (event.key !== null && event.key !== ACCESS_KEY) return;
		auth.externalChange();
	});
}
