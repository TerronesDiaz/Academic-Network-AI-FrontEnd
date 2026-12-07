// Particles that stay in lower case inside a name ("María de la Luz", "Juan del Río").
const PARTICLES = new Set(['de', 'del', 'la', 'las', 'los', 'y', 'e', 'da', 'das', 'do', 'dos', 'van', 'von']);

/**
 * A researcher name for display. Names are shown as stored, except one written entirely in capitals, which is shown
 * in title case (display only; the stored name does not change), keeping particles such as "de", "la" or "del" in
 * lower case after the first word. An identifier the source appended to the name, such as "(ORCID:0000-0001-…)", is
 * not part of the name and is left out.
 */
export function displayName(raw: string | null | undefined): string {
	if (!raw) return '';
	const name = raw.replace(/\s*\(\s*orcid\s*:?[^)]*\)\s*$/iu, '').trim() || raw;
	const letters = name.replace(/[^\p{L}]/gu, '');
	if (letters.length < 2 || letters !== letters.toLocaleUpperCase('es') || letters === letters.toLocaleLowerCase('es')) {
		return name;
	}
	let first = true;
	return name
		.toLocaleLowerCase('es')
		.split(/(\s+|-)/)
		.map((part) => {
			if (!/\p{L}/u.test(part)) return part;
			const keepLower = !first && PARTICLES.has(part);
			first = false;
			return keepLower ? part : part.charAt(0).toLocaleUpperCase('es') + part.slice(1);
		})
		.join('');
}

/** True when the source itself delivered the title cut short (ending in "…" or "..."); there is no fuller text to show. */
export function titleAbbreviatedAtSource(title: string | null | undefined): boolean {
	return !!title && /(…|\.\.\.)\s*$/u.test(title);
}
