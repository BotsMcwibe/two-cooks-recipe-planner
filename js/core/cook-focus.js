/**
 * Fokusläge on the matlagning page: fullscreen (when the browser allows it)
 * plus a screen wake lock so the phone stays on while you cook.
 *
 * iPhone Safari has no Fullscreen API for the document — the focus layout
 * and wake lock still apply. Wake Lock is similarly best-effort.
 * Mode is in-memory only; a reload drops it (fullscreen needs a gesture anyway).
 */

const CLASS = 'cook-focus';

let active = false;
/** True only after we actually entered document fullscreen (so Esc/UI exit can leave the mode). */
let fsHeld = false;
let wakeWanted = false;
/** @type {WakeLockSentinel|null} */
let wakeLock = null;
let bound = false;

export function isCookFocus() {
  return active;
}

export function initCookFocus() {
  if (bound) return;
  bound = true;

  document.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-cook-focus-toggle]');
    if (!btn) return;
    e.preventDefault();
    toggleCookFocus();
  });

  document.addEventListener('fullscreenchange', onFullscreenChange);
  document.addEventListener('webkitfullscreenchange', onFullscreenChange);

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && active && wakeWanted) {
      requestWake();
    }
  });

  window.addEventListener('hashchange', onRouteChange);
  window.addEventListener('popstate', onRouteChange);

  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !active) return;
    // When we hold fullscreen, the browser exits it first; fullscreenchange then leaves the mode.
    if (isFullscreen()) return;
    exitCookFocus();
  });

  syncChrome();
}

export function toggleCookFocus() {
  if (active) exitCookFocus();
  else enterCookFocus();
}

export function enterCookFocus() {
  if (active) return;
  active = true;
  document.body.classList.add(CLASS);
  syncChrome();
  requestFullscreen();
  wakeWanted = true;
  requestWake();
}

export function exitCookFocus() {
  if (!active) return;
  active = false;
  document.body.classList.remove(CLASS);
  wakeWanted = false;
  releaseWake();
  exitFullscreen();
  syncChrome();
}

function onRouteChange() {
  if (active && !isCookRoute()) exitCookFocus();
}

function isCookRoute() {
  const h = String(location.hash || '');
  return h === '#cook' || h.startsWith('#cook/');
}

function isFullscreen() {
  return !!(document.fullscreenElement || document.webkitFullscreenElement);
}

function onFullscreenChange() {
  const now = isFullscreen();
  if (active && fsHeld && !now) {
    fsHeld = false;
    exitCookFocus();
    return;
  }
  fsHeld = now;
}

function requestFullscreen() {
  const el = document.documentElement;
  const req = el.requestFullscreen || el.webkitRequestFullscreen;
  if (!req) return;
  try {
    const ret = req.call(el);
    if (ret && typeof ret.then === 'function') {
      ret.then(() => { fsHeld = isFullscreen(); }).catch(() => { fsHeld = false; });
    } else {
      fsHeld = isFullscreen();
    }
  } catch {
    fsHeld = false;
  }
}

function exitFullscreen() {
  if (!isFullscreen()) {
    fsHeld = false;
    return;
  }
  const exit = document.exitFullscreen || document.webkitExitFullscreen;
  if (!exit) {
    fsHeld = false;
    return;
  }
  try {
    const ret = exit.call(document);
    if (ret && typeof ret.then === 'function') {
      ret.catch(() => {}).finally(() => { fsHeld = isFullscreen(); });
    } else {
      fsHeld = isFullscreen();
    }
  } catch {
    fsHeld = false;
  }
}

async function requestWake() {
  if (!wakeWanted || document.visibilityState !== 'visible') return;
  if (!navigator.wakeLock || typeof navigator.wakeLock.request !== 'function') {
    syncChrome();
    return;
  }
  try {
    // Re-request even if a stale sentinel exists (tab hide releases it).
    wakeLock = await navigator.wakeLock.request('screen');
    wakeLock.addEventListener('release', () => {
      wakeLock = null;
      syncChrome();
    });
  } catch {
    wakeLock = null;
  }
  syncChrome();
}

async function releaseWake() {
  const lock = wakeLock;
  wakeLock = null;
  if (!lock) {
    syncChrome();
    return;
  }
  try { await lock.release(); } catch { /* already released */ }
  syncChrome();
}

function wakeHeld() {
  return !!(wakeLock && wakeLock.released !== true);
}

function syncChrome() {
  document.querySelectorAll('[data-cook-focus-toggle]').forEach((btn) => {
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    const label = btn.querySelector('.cook-focus-label');
    if (label) label.textContent = active ? 'Avsluta fokus' : 'Fokusläge';
    btn.title = active ? 'Avsluta fokusläge' : 'Fokusläge: helskärm och skärmen hålls tänd';
    btn.classList.toggle('is-on', active);
  });
  document.querySelectorAll('[data-cook-focus-wake]').forEach((el) => {
    const on = active && wakeHeld();
    el.hidden = !on;
  });
}
