/**
 * The hub's discreet «Instalar app» invitation.
 *
 * Android/Chrome offer `beforeinstallprompt`: we capture it early, prevent the
 * browser's own mini-banner and keep the event for our button. iOS Safari never
 * fires it, so there the same button opens a small sheet explaining the manual
 * — Toca Compartir y luego "Agregar a inicio" — because that is how installing
 * works on an iPhone/iPad. Installed apps (display-mode standalone or
 * navigator.standalone) never see the button; neither does an iOS visitor who
 * already dismissed the sheet.
 */
import { isStandalone } from './viewport.js';

export const DISMISS_KEY = 'impostor:install-dismissed';
export const INSTALLED_KEY = 'impostor:install-done';
export const IOS_HINT = 'Toca Compartir y luego "Agregar a inicio"';
export const SHARE_ICON_SVG =
  '<svg class="install-sheet__share lucide lucide-share" xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2v13"/><path d="m16 6-4-4-4 4"/><path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"/></svg>';

/** iPhone/iPad/iPod, plus iPadOS reporting the desktop Mac user agent. */
export function isIOS(win) {
  const nav = win?.navigator ?? {};
  const ua = nav.userAgent ?? '';
  if (/iPad|iPhone|iPod/.test(ua)) return true;
  return /Macintosh|Mac OS X/i.test(ua) && Number(nav.maxTouchPoints) > 1;
}

const readFlag = (storage, key) => {
  try {
    return storage?.getItem?.(key) === '1';
  } catch {
    return false;
  }
};

const writeFlag = (storage, key) => {
  try {
    storage?.setItem?.(key, '1');
  } catch {
    // Private mode or blocked storage: the invite still works for this visit.
  }
};

const storageOf = (win) => {
  try {
    return win?.localStorage;
  } catch {
    return null;
  }
};

export function initInstallPrompt(win = globalThis.window, doc = globalThis.document, options = {}) {
  if (!win || !doc) return null;
  const findButton = () => options.button ?? doc.querySelector?.('[data-install-app]');

  // ClientRouter swaps the body: the singleton controller keeps its captured
  // browser event and re-binds to the new hub button on every hub arrival.
  const existing = win.__impostorInstallPrompt;
  if (existing) {
    const button = findButton();
    if (typeof existing.attach === 'function') existing.attach(button);
    else existing.refresh?.();
    return existing;
  }

  const initialButton = findButton();
  if (!initialButton) return null;

  const storage = options.storage !== undefined ? options.storage : storageOf(win);
  let currentButton = null;
  let deferred = null;
  let busy = false;
  let installed = readFlag(storage, INSTALLED_KEY);
  let iosDismissed = readFlag(storage, DISMISS_KEY);
  let sheet = null;

  const hideButton = () => {
    if (currentButton) currentButton.hidden = true;
  };

  const showButton = () => {
    if (!currentButton) return;
    if (installed || isStandalone(win)) return hideButton();
    currentButton.hidden = false;
  };

  const refresh = () => {
    if (installed || isStandalone(win)) return hideButton();
    if (deferred) return showButton();
    if (isIOS(win) && !iosDismissed) return showButton();
    return hideButton();
  };

  const onKeydown = (event) => {
    if (event.key !== 'Escape') return;
    event.preventDefault?.();
    dismissSheet();
  };

  const closeSheet = () => {
    if (!sheet) return;
    sheet.remove?.();
    doc.removeEventListener?.('keydown', onKeydown);
    sheet = null;
  };

  const dismissSheet = () => {
    writeFlag(storage, DISMISS_KEY);
    iosDismissed = true;
    closeSheet();
    hideButton();
  };

  const openSheet = () => {
    if (sheet) return;
    const node = doc.createElement('div');
    node.className = 'install-sheet';
    node.setAttribute('role', 'dialog');
    node.setAttribute('aria-modal', 'true');
    node.setAttribute('aria-label', 'Instalar Migthy Games');

    const card = doc.createElement('div');
    card.className = 'install-sheet__card';

    const icon = doc.createElement('span');
    icon.className = 'install-sheet__icon';
    icon.setAttribute('aria-hidden', 'true');
    icon.innerHTML = SHARE_ICON_SVG;

    const text = doc.createElement('p');
    text.className = 'install-sheet__text';
    text.textContent = IOS_HINT;

    const close = doc.createElement('button');
    close.className = 'install-sheet__close';
    close.setAttribute('type', 'button');
    close.setAttribute('data-install-close', '');
    close.textContent = 'Cerrar';

    card.append(icon, text, close);
    node.append(card);
    node.addEventListener('click', (event) => {
      if (event.target === node) dismissSheet();
    });
    close.addEventListener('click', dismissSheet);
    doc.body.append(node);
    doc.addEventListener?.('keydown', onKeydown);
    sheet = node;
    close.focus?.({ preventScroll: true });
  };

  const onBeforeInstallPrompt = (event) => {
    event?.preventDefault?.();
    deferred = event;
    if (!installed) refresh();
  };

  const onAppInstalled = () => {
    installed = true;
    deferred = null;
    writeFlag(storage, INSTALLED_KEY);
    hideButton();
    closeSheet();
    win.removeEventListener?.('beforeinstallprompt', onBeforeInstallPrompt);
    win.removeEventListener?.('appinstalled', onAppInstalled);
  };

  const onClick = async () => {
    if (busy) return;
    if (installed || isStandalone(win)) return hideButton();

    if (deferred) {
      const event = deferred;
      deferred = null;
      busy = true;
      try {
        const prompted = event.prompt?.();
        if (prompted && typeof prompted.then === 'function') await prompted;
        await event.userChoice;
      } catch {
        // A cancelled or broken prompt still ends this invitation.
      } finally {
        busy = false;
      }
      hideButton();
      return;
    }

    if (isIOS(win)) openSheet();
  };

  const attach = (nextButton) => {
    if (nextButton === currentButton) {
      refresh();
      return;
    }
    currentButton?.removeEventListener?.('click', onClick);
    currentButton = nextButton ?? null;
    closeSheet();
    currentButton?.addEventListener?.('click', onClick);
    refresh();
  };

  win.addEventListener?.('beforeinstallprompt', onBeforeInstallPrompt);
  win.addEventListener?.('appinstalled', onAppInstalled);

  const controller = { refresh, closeSheet, attach };
  win.__impostorInstallPrompt = controller;
  attach(initialButton);
  return controller;
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  initInstallPrompt(window, document);
}
