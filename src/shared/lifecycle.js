/**
 * Page lifecycle for the Astro ClientRouter.
 *
 * The hub and the games share one browser document: a navigation swaps
 * <body> and every element inside it, but module state, timers and realtime
 * channels survive. This module owns those leftovers: timers created through
 * pageInterval/pageTimeout, leave callbacks registered with onPageLeave, and
 * (through removeAllChannels) every realtime channel created by freshChannel.
 *
 * runPageLeave() runs on `astro:before-swap`, while the old page is still in
 * the DOM, so nothing left behind by the page being left can fire or route
 * into the next one.
 */
import * as supabaseModule from './supabase.js';

const intervals = new Set();
const timeouts = new Set();
const leaveCallbacks = new Set();

/** setInterval owned by the current page; cleared by runPageLeave. */
export function pageInterval(fn, ms) {
  const id = setInterval(fn, ms);
  intervals.add(id);
  return id;
}

export function clearPageInterval(id) {
  if (id === null || id === undefined) return;
  clearInterval(id);
  intervals.delete(id);
}

/** setTimeout owned by the current page; cleared by runPageLeave. */
export function pageTimeout(fn, ms) {
  let id = null;
  id = setTimeout(() => {
    timeouts.delete(id);
    fn();
  }, ms);
  timeouts.add(id);
  return id;
}

export function clearPageTimeout(id) {
  if (id === null || id === undefined) return;
  clearTimeout(id);
  timeouts.delete(id);
}

/** Clear every timer created through this module. */
export function clearPageTimers() {
  for (const id of intervals) clearInterval(id);
  intervals.clear();
  for (const id of timeouts) clearTimeout(id);
  timeouts.clear();
}

/** Register a cleanup callback for the end of the current page. */
export function onPageLeave(fn) {
  if (typeof fn !== 'function') return () => {};
  leaveCallbacks.add(fn);
  return () => leaveCallbacks.delete(fn);
}

/**
 * Leave the current page: stop its timers, drop its realtime channels and run
 * each registered leave callback once. Safe to call more than once.
 */
export function runPageLeave() {
  clearPageTimers();
  try {
    supabaseModule.removeAllChannels?.();
  } catch {
    // A channel teardown error must never block the navigation.
  }
  const callbacks = [...leaveCallbacks];
  leaveCallbacks.clear();
  for (const fn of callbacks) {
    try {
      fn();
    } catch {
      // One bad cleanup must not stop the rest.
    }
  }
}

if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
  document.addEventListener('astro:before-swap', runPageLeave);
}
