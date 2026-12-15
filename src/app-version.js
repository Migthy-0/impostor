/**
 * The discreet app version shown on every screen. The number is injected at
 * build time from package.json (`__APP_VERSION__`, see astro.config.mjs), so
 * there is a single source of truth: bump package.json, never this file.
 */

export const APP_VERSION = typeof __APP_VERSION__ === 'undefined' ? '' : __APP_VERSION__;

/** «v<version>» — one shared label for the footer badge. */
export function versionLabel(version) {
  return `v${version}`;
}

/** Small fixed badge, decorative (aria-hidden) and never tappable. */
export function createVersionBadge(doc = document, version = APP_VERSION) {
  const node = doc.createElement('div');
  node.className = 'app-version';
  node.setAttribute('data-app-version', '');
  node.setAttribute('aria-hidden', 'true');
  node.textContent = versionLabel(version);
  return node;
}

/**
 * Mount the badge once per page. The game router swaps the screens inside
 * #app, so a body-level element survives every screen change; calling again
 * (or from another shell) updates the same node instead of duplicating it.
 */
export function mountVersionBadge(doc = document, version = APP_VERSION) {
  if (!version) return null;
  const existing = doc.querySelector?.('[data-app-version]');
  if (existing) {
    existing.textContent = versionLabel(version);
    return existing;
  }
  const node = createVersionBadge(doc, version);
  doc.body.append(node);
  return node;
}
