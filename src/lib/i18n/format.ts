import { getLocale } from '$lib/paraglide/runtime.js';
import * as m from '$lib/paraglide/messages.js';

export type SupportedLocale = 'es' | 'en';

/** Institutional time zone: every date and time is shown in central Mexico time, whatever the viewer's device. */
export const TIME_ZONE = 'America/Mexico_City';

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
// An ISO date-time without "Z" or a "+hh:mm" offset, e.g. "2026-11-18T08:00:00" or "2026-11-18 08:00:00.123".
const DATE_TIME_NO_OFFSET = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)$/;

/**
 * The API stores timestamps in UTC. A date-time string that carries no offset is read as UTC, never in the
 * viewer's device time zone, so the same record shows the same hour on every computer.
 */
function asUtcWhenNoOffset(value: string): string {
	const match = DATE_TIME_NO_OFFSET.exec(value.trim());
	return match ? `${match[1]}T${match[2]}Z` : value;
}

export function intlLocale(): 'es-MX' | 'en-US' {
	return getLocale() === 'en' ? 'en-US' : 'es-MX';
}

export function formatNumber(value: number, options?: Intl.NumberFormatOptions): string {
	return new Intl.NumberFormat(intlLocale(), options).format(value);
}

/** Count or total for the simplified views; missing values read "No disponible", never a dash or a zero. */
export function formatCount(value: number | null | undefined, maximumFractionDigits = 0): string {
	return value == null || Number.isNaN(value)
		? m.common_not_available()
		: formatNumber(value, { maximumFractionDigits });
}

export function formatPercent(value: number, maximumFractionDigits = 1): string {
	return formatNumber(value, { style: 'percent', maximumFractionDigits });
}

export function formatCurrency(value: number, currency = 'USD'): string {
	return formatNumber(value, { style: 'currency', currency });
}

export function formatDate(
	value: string | number | Date,
	options: Intl.DateTimeFormatOptions = { year: 'numeric', month: 'short', day: 'numeric' },
	missing = '—'
): string {
	const date = value instanceof Date ? value : new Date(typeof value === 'string' ? asUtcWhenNoOffset(value) : value);
	if (Number.isNaN(date.getTime())) return missing;
	// A bare calendar date ("2024-05-01") is parsed as UTC midnight; format it in UTC so it does not shift a day.
	const timeZone = typeof value === 'string' && DATE_ONLY.test(value) ? 'UTC' : TIME_ZONE;
	return new Intl.DateTimeFormat(intlLocale(), { timeZone, ...options }).format(date);
}

/** Long date and time in the institutional time zone, labelled so the reader knows which clock it uses. */
export function formatDateTime(value: string | number | Date | null | undefined): string | null {
	if (value == null || value === '') return null;
	const text = formatDate(value, { dateStyle: 'long', timeStyle: 'short' }, '');
	return text ? m.common_date_time_zone({ date: text }) : null;
}

export function formatTime(value: string | number | Date): string {
	return formatDate(value, { hour: '2-digit', minute: '2-digit' });
}

export function compareLocalized(left: string, right: string): number {
	return new Intl.Collator(intlLocale(), { sensitivity: 'base', numeric: true }).compare(left, right);
}
