/** A prerendered page carries its rendered HTML; the client-only shells (`200.html`, `404.html`) do not. */
const SERVER_RENDERED = 'data-ssr="true"';

const MODULE_PRELOAD = /<link rel="modulepreload"(?![^>]*fetchpriority)/g;

/**
 * Build-time helper: marks the script preloads of a prerendered page as low priority.
 *
 * A prerendered page can paint from its HTML, stylesheet and font alone; its scripts are needed
 * only to hydrate. At default priority the ~60 preloaded chunks share the connection with the
 * stylesheet, the font and the hero image, and on a slow phone the first paint waits for them.
 * At low priority they still start right away, all at once (no request waterfall), but get the
 * bandwidth only after what the first paint needs.
 *
 * Client-only shells are left alone: they show nothing until their scripts run.
 */
export function withLowPriorityModulePreloads(html: string): string {
  if (!html.includes(SERVER_RENDERED))
    return html;
  return html.replaceAll(MODULE_PRELOAD, '<link rel="modulepreload" fetchpriority="low"');
}
