import { browser } from '$app/environment';

/**
 * Helpers for "back" links between list and detail pages. The list keeps its filters, sort and page in its own
 * URL. A detail link does not copy that URL into its own: it stores the way back (address and label) under a
 * short key and carries only `back=<key>`. Each hop therefore adds a few characters instead of nesting every
 * previous address, and no parameter is ever cut to keep the URL short. A key that cannot be resolved (a link
 * opened in another browser, storage cleared) falls back to the page's list.
 */

/** Path plus query string of a page URL, e.g. "/authors?q=perez&page=3". */
export function pathWithQuery(url: URL): string {
	return `${url.pathname}${url.search}`;
}

/**
 * The `from` value only when it is a path inside this application; anything else (another site, a
 * protocol-relative "//host" URL, a malformed value) falls back to the given default.
 */
export function safeInternalPath(value: string | null | undefined, fallback: string): string {
	if (!value || !value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\')) return fallback;
	try {
		const parsed = new URL(value, 'http://internal.invalid');
		if (parsed.origin !== 'http://internal.invalid') return fallback;
		return `${parsed.pathname}${parsed.search}${parsed.hash}`;
	} catch {
		return fallback;
	}
}

export interface BackContext {
	/** Internal address to return to, with all its query parameters. */
	from: string;
	/** Name of that page for "Volver a …" (null when unknown). */
	label: string | null;
}

// Stored in localStorage (not sessionStorage) so a detail opened in a new tab still knows its way back.
// Keys derive from the content, so the same way back always reuses one entry; the oldest entries are dropped.
const BACK_STORE = 'navigation_back_contexts';
const BACK_LIMIT = 300;
const BACK_KEY = /^[0-9a-z]{8,16}$/;

let contexts: Map<string, BackContext> | null = null;

function isContext(value: unknown): value is BackContext {
	if (!value || typeof value !== 'object') return false;
	const item = value as Record<string, unknown>;
	return typeof item.from === 'string' && (item.label === null || typeof item.label === 'string');
}

function readStore(): Map<string, BackContext> {
	const map = new Map<string, BackContext>();
	if (!browser) return map;
	try {
		const parsed: unknown = JSON.parse(localStorage.getItem(BACK_STORE) ?? '[]');
		if (Array.isArray(parsed)) {
			for (const entry of parsed) {
				if (Array.isArray(entry) && typeof entry[0] === 'string' && BACK_KEY.test(entry[0]) && isContext(entry[1])) {
					map.set(entry[0], { from: entry[1].from, label: entry[1].label });
				}
			}
		}
	} catch {
		// Unreadable or unavailable storage: links still work and "Volver" falls back to the list.
	}
	return map;
}

function store(): Map<string, BackContext> {
	if (!contexts) contexts = readStore();
	return contexts;
}

function persist() {
	if (!browser || !contexts) return;
	while (contexts.size > BACK_LIMIT) {
		const oldest = contexts.keys().next().value;
		if (oldest === undefined) break;
		contexts.delete(oldest);
	}
	try {
		localStorage.setItem(BACK_STORE, JSON.stringify([...contexts]));
	} catch {
		// Storage full or blocked: the entry still lives in this tab's memory.
	}
}

/** Two independent 32-bit FNV-1a hashes: a short key with a negligible chance of collision. */
function contextKey(from: string, label: string | null): string {
	const text = `${from}\u0000${label ?? ''}`;
	let a = 0x811c9dc5;
	let b = 0x01000193 ^ text.length;
	for (let i = 0; i < text.length; i += 1) {
		const code = text.charCodeAt(i);
		a = Math.imul(a ^ code, 0x01000193) >>> 0;
		b = Math.imul(b ^ code, 0x5bd1e995) >>> 0;
		b ^= b >>> 15;
	}
	return `${a.toString(36).padStart(7, '0')}${(b >>> 0).toString(36).padStart(7, '0')}`;
}

/** Link to a detail page that remembers where the reader came from (address with every parameter, and label). */
export function withBack(href: string, from: string, fromLabel?: string): string {
	const target = safeInternalPath(from, '');
	if (!target) return href;
	const label = fromLabel || null;
	const key = contextKey(target, label);
	const map = store();
	if (!map.has(key)) {
		// Another tab may have saved entries since this tab read the store: merge them before writing.
		for (const [otherKey, value] of readStore()) if (!map.has(otherKey)) map.set(otherKey, value);
		map.set(key, { from: target, label });
		persist();
	}
	return `${href}${href.includes('?') ? '&' : '?'}back=${key}`;
}

/**
 * The way back for the page at `url`: the stored context named by `back`, or the older `from`/`fromLabel`
 * parameters used by fixed links (e.g. "/authors/7?from=/network"). Null when neither resolves; the page then
 * returns to its list.
 */
export function resolveBack(url: URL): BackContext | null {
	const key = url.searchParams.get('back');
	if (key && BACK_KEY.test(key)) {
		const map = store();
		let found = map.get(key);
		if (!found) {
			// Saved by another tab (a link opened in a new tab) after this tab read the store.
			found = readStore().get(key);
			if (found) map.set(key, found);
		}
		if (found) {
			const from = safeInternalPath(found.from, '');
			if (from) {
				// Keep the contexts in use the most recent ones so they are the last to be dropped.
				map.delete(key);
				map.set(key, { from, label: found.label });
				persist();
				return { from, label: found.label };
			}
		}
	}
	const from = safeInternalPath(url.searchParams.get('from'), '');
	if (from) return { from, label: url.searchParams.get('fromLabel') };
	return null;
}

/** A positive integer from the query string, or the fallback when absent or invalid. */
export function positiveInt(value: string | null, fallback: number): number {
	if (!value || !/^\d+$/.test(value)) return fallback;
	const n = Number(value);
	return Number.isSafeInteger(n) && n > 0 ? n : fallback;
}

/** Forgets every stored way back (on logout, so the next account does not inherit them). */
export function clearBackContexts() {
	contexts = new Map();
	if (!browser) return;
	try {
		localStorage.removeItem(BACK_STORE);
	} catch {
		// Nothing to clear.
	}
}
