import { tick } from 'svelte';

/**
 * Keyboard support for the WAI-ARIA tabs pattern: Left/Right (and Home/End) move between tabs, select the
 * new tab and focus it. Tabs are found by id `${prefix}-tab-${name}`.
 */
export async function handleTabKeydown<T extends string>(
	event: KeyboardEvent,
	names: readonly T[],
	current: T,
	select: (name: T) => void,
	prefix: string
): Promise<void> {
	const index = names.indexOf(current);
	let next = index;
	if (event.key === 'ArrowRight') next = (index + 1) % names.length;
	else if (event.key === 'ArrowLeft') next = (index - 1 + names.length) % names.length;
	else if (event.key === 'Home') next = 0;
	else if (event.key === 'End') next = names.length - 1;
	else return;
	event.preventDefault();
	select(names[next]);
	await tick();
	document.getElementById(`${prefix}-tab-${names[next]}`)?.focus();
}
