import { describe, expect, it } from 'vitest';
import { withLowPriorityModulePreloads } from '~/utils/module-preload';

const PRELOADS = '<link rel="modulepreload" as="script" crossorigin href="/_nuxt/a.js"><link rel="modulepreload" as="script" crossorigin href="/_nuxt/b.js">';

function page(ssr: boolean, head: string = PRELOADS): string {
  return `<html><head>${head}<link rel="stylesheet" href="/_nuxt/entry.css"></head><body><script type="application/json" data-ssr="${ssr}" id="__NUXT_DATA__">[]</script></body></html>`;
}

describe('module-preload', () => {
  it('lowers the priority of every script preload on a prerendered page', () => {
    expect(withLowPriorityModulePreloads(page(true))).toBe(page(
      true,
      '<link rel="modulepreload" fetchpriority="low" as="script" crossorigin href="/_nuxt/a.js"><link rel="modulepreload" fetchpriority="low" as="script" crossorigin href="/_nuxt/b.js">',
    ));
  });

  it('leaves client-only shells alone, which paint nothing before their scripts run', () => {
    expect(withLowPriorityModulePreloads(page(false))).toBe(page(false));
  });

  it('keeps a priority that is already set and changes nothing on a second run', () => {
    const once = withLowPriorityModulePreloads(page(true));

    expect(withLowPriorityModulePreloads(once)).toBe(once);
    expect(withLowPriorityModulePreloads(page(true, '<link rel="modulepreload" fetchpriority="high" href="/_nuxt/a.js">')))
      .toBe(page(true, '<link rel="modulepreload" fetchpriority="high" href="/_nuxt/a.js">'));
  });
});
