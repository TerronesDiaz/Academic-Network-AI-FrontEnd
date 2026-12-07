<script lang="ts">
	import { tick } from 'svelte';
	import * as m from '$lib/paraglide/messages.js';

	/**
	 * Small "?" next to a metric name with a short plain-language explanation. Clicking, tapping or pressing
	 * Enter/Space opens a small popover; Escape, a second activation or a click elsewhere closes it. The popover
	 * is positioned against the viewport, so a scrolling table never clips it. It opens below the button, or
	 * above it when there is not enough room below, and its height never exceeds the space available (the
	 * text scrolls inside). Scrolling the page moves it with the button; it only closes once the button leaves
	 * the window. Screen readers also get the text as the button's description. The visible circle is small, but
	 * its touch target extends 8px on every side so a finger can open it on a phone.
	 */
	let { text }: { text: string } = $props();
	const uid = Math.random().toString(36).slice(2, 10);
	const descriptionId = `help-desc-${uid}`;
	const popoverId = `help-pop-${uid}`;

	let open = $state(false);
	let button = $state<HTMLButtonElement | undefined>(undefined);
	let popover = $state<HTMLSpanElement | undefined>(undefined);
	let position = $state({ top: 0, left: 0, maxHeight: 0 });

	const WIDTH = 256;
	const MARGIN = 8;
	const GAP = 6;
	// Below this the popover would be unreadable; it then takes whichever side has more room.
	const MIN_HEIGHT = 48;

	/** Whether any part of the button is still inside the window. */
	function buttonVisible(rect: DOMRect): boolean {
		return rect.bottom > 0 && rect.top < window.innerHeight && rect.right > 0 && rect.left < document.documentElement.clientWidth;
	}

	function place() {
		if (!button) return;
		const rect = button.getBoundingClientRect();
		const viewport = document.documentElement.clientWidth;
		const viewportHeight = window.innerHeight;
		const width = Math.min(WIDTH, viewport - MARGIN * 2);
		const left = Math.min(Math.max(MARGIN, rect.left + rect.width / 2 - width / 2), viewport - width - MARGIN);
		// Full height of the text (border included), whatever the current limit is.
		const natural = popover ? popover.scrollHeight + 2 : 0;
		const below = Math.max(0, viewportHeight - rect.bottom - GAP - MARGIN);
		const above = Math.max(0, rect.top - GAP - MARGIN);
		const openAbove = natural > below && above > below;
		const room = openAbove ? above : below;
		const maxHeight = Math.max(Math.min(room, natural || room), Math.min(MIN_HEIGHT, room));
		const top = openAbove ? rect.top - GAP - Math.min(natural || maxHeight, maxHeight) : rect.bottom + GAP;
		position = { top, left, maxHeight };
	}

	async function toggle() {
		if (open) {
			open = false;
			return;
		}
		open = true;
		// Measure once the text is rendered, then place it on the side with enough room.
		await tick();
		place();
	}

	function close(restoreFocus = false) {
		open = false;
		if (restoreFocus) button?.focus();
	}

	$effect(() => {
		if (!open) return;
		const onPointerDown = (event: PointerEvent) => {
			const target = event.target as Node | null;
			if (target && (button?.contains(target) || popover?.contains(target))) return;
			close();
		};
		const onKeydown = (event: KeyboardEvent) => {
			if (event.key === 'Escape') {
				event.preventDefault();
				close(true);
			}
		};
		// The popover follows the button while the page scrolls or resizes; it closes only once the button
		// is no longer in the window. Scrolling inside the popover itself leaves it where it is.
		const onMove = (event: Event) => {
			if (popover && event.target instanceof Node && popover.contains(event.target)) return;
			if (!button || !buttonVisible(button.getBoundingClientRect())) {
				close();
				return;
			}
			place();
		};
		document.addEventListener('pointerdown', onPointerDown, true);
		document.addEventListener('keydown', onKeydown);
		window.addEventListener('scroll', onMove, true);
		window.addEventListener('resize', onMove);
		return () => {
			document.removeEventListener('pointerdown', onPointerDown, true);
			document.removeEventListener('keydown', onKeydown);
			window.removeEventListener('scroll', onMove, true);
			window.removeEventListener('resize', onMove);
		};
	});
</script>

<button
	bind:this={button}
	type="button"
	class="relative ml-1 inline-flex h-4 w-4 shrink-0 cursor-pointer touch-manipulation items-center before:absolute before:-inset-2 before:content-[''] justify-center rounded-full border align-middle text-[10px] font-semibold normal-case leading-none tracking-normal focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 {open ? 'border-indigo-600 bg-indigo-50 text-indigo-800' : 'border-gray-300 bg-white text-gray-500 hover:border-gray-500 hover:text-gray-800'}"
	aria-label={m.common_what_is_this()}
	aria-describedby={descriptionId}
	aria-expanded={open}
	aria-controls={popoverId}
	onclick={toggle}
>?</button><span id={descriptionId} class="sr-only">{text}</span><span
	bind:this={popover}
	id={popoverId}
	role="note"
	hidden={!open}
	class="fixed z-50 {open ? 'block' : 'hidden'} rounded-md border border-gray-200 bg-white px-3 py-2 text-left text-xs font-normal normal-case leading-5 tracking-normal text-gray-700 shadow-lg"
	style="top: {position.top}px; left: {position.left}px; width: min({WIDTH}px, calc(100vw - {MARGIN * 2}px)); max-height: {position.maxHeight ? `${position.maxHeight}px` : 'none'}; overflow-y: auto;"
>{text}</span>
