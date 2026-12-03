<script setup lang="ts">
import type { AltchaWidgetElement } from 'altcha/external';
import { get } from '@vueuse/shared';
import { onBeforeUnmount, onMounted, useTemplateRef } from 'vue';
import { useLogger } from '~/utils/use-logger';
import 'altcha/altcha.css';

/**
 * ALTCHA proof of work (https://altcha.org). Solving starts when a field of the form gets
 * focus or input, and `take` hands the solution to the one request that sends it as `captcha`.
 *
 * The widget renders a `required` checkbox, which makes the browser block the submit until
 * solving is done. This component marks its form `novalidate`, so validate that form with zod.
 */

interface StateChangeDetail {
  readonly state: string;
  readonly payload?: string;
}

/** The widget fetches the challenge without a timeout, so a submit waits at most this long. */
const TAKE_TIMEOUT_MS = 30_000;

/** Form events that start solving: a field getting focus, and typing or autofill changing it. */
const START_EVENTS = ['focusin', 'input', 'change'] as const;

/**
 * Read before the widget mounts, unlike `configure()`: no interaction data is collected, no
 * artificial minimum delay, and a few workers, which are plenty for this cost.
 */
const CONFIGURATION = JSON.stringify({
  hideFooter: true,
  humanInteractionSignature: false,
  minDuration: 0,
  workers: 4,
});

const widget = useTemplateRef<AltchaWidgetElement>('widget');

const logger = useLogger('altcha');

let payload: string | undefined;
let ready: Promise<boolean> = Promise.resolve(false);
let settle: ((solved?: string) => void) | undefined;
let form: HTMLFormElement | undefined;
/** The widget mounted, so its methods (`verify`, `getState`, ...) exist. */
let loaded = false;
let markLoaded: (() => void) | undefined;
/** A start event came before the widget mounted, so solving starts once it has. */
let startPending = false;
/** No solve is running or done, so a start event starts one. */
let idle = true;

function onStateChange(event: Event): void {
  const { state, payload: solved } = (event as CustomEvent<StateChangeDetail>).detail;
  idle = state === 'unverified';
  if (state === 'verifying')
    return;
  const result = state === 'verified' ? solved : undefined;
  payload = result;
  settle?.(result);
}

function onLoad(): void {
  loaded = true;
  markLoaded?.();
}

/** Runs a solve in the background; its result arrives through `statechange`. */
function verify(element: AltchaWidgetElement): void {
  idle = false;
  element.verify().catch((error: unknown) => {
    logger.error('ALTCHA verification failed:', error);
  });
}

/**
 * Starts solving on the form's first focus or input. This replaces the widget's own
 * `auto="onfocus"`, which misses two cases: a field that already had focus when the widget
 * loaded (the autofocused username), and autofill, which fills fields without focusing them.
 */
function startSolving(): void {
  const element = get(widget);
  if (!element || !loaded) {
    startPending = true;
    return;
  }
  if (idle)
    verify(element);
}

/** Loads the widget only on pages that show it. The worker is served from our origin, so the CSP needs no `blob:`. */
async function load(): Promise<boolean> {
  try {
    const widgetLoaded = new Promise<void>((resolve) => {
      markLoaded = resolve;
    });
    const [, { default: Pbkdf2Worker }] = await Promise.all([
      import('altcha/external'),
      import('altcha/workers/pbkdf2?worker'),
    ]);
    globalThis.$altcha.algorithms.set('PBKDF2/SHA-256', () => new Pbkdf2Worker());
    await customElements.whenDefined('altcha-widget');
    if (!loaded)
      await widgetLoaded;
  }
  catch (error) {
    logger.error('Failed to load ALTCHA:', error);
    return false;
  }
  if (startPending || (form && form.contains(document.activeElement)))
    startSolving();
  return true;
}

/** Resolves with the payload of the solve that is running or about to start, or undefined if it fails or times out. */
function nextSolution(): Promise<string | undefined> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      logger.warn('ALTCHA did not finish in time');
      finish();
    }, TAKE_TIMEOUT_MS);

    function finish(solved?: string): void {
      clearTimeout(timer);
      settle = undefined;
      resolve(solved);
    }
    settle = finish;
  });
}

/**
 * The payload of a solved challenge, solving one first if needed. The backend accepts each
 * payload once, so the next call solves a new one. The widget keeps showing it as verified
 * while the request runs: call `reset` when the request fails. Undefined when the widget did
 * not load or solving failed, so the caller can still send the form and let the backend decide.
 */
async function take(): Promise<string | undefined> {
  const element = get(widget);
  if (!element || !(await ready))
    return undefined;

  let solved = payload;
  if (!solved) {
    const solution = nextSolution();
    // A solve that focus or input started is waited for, not restarted
    if (element.getState() !== 'verifying')
      verify(element);
    solved = await solution;
  }
  payload = undefined;
  return solved;
}

/** Clears a used solution, so the next focus or input starts a new one, and stops a solve that is still running. */
function reset(): void {
  if (loaded)
    get(widget)?.reset();
}

onMounted(() => {
  form = get(widget)?.closest('form') ?? undefined;
  form?.setAttribute('novalidate', '');
  for (const type of START_EVENTS)
    form?.addEventListener(type, startSolving);
  ready = load();
});

onBeforeUnmount(() => {
  for (const type of START_EVENTS)
    form?.removeEventListener(type, startSolving);
  reset();
});

defineExpose({ reset, take });
</script>

<template>
  <div>
    <!-- eslint-disable-next-line vue/component-name-in-template-casing -- a web component, not a Vue one -->
    <altcha-widget
      ref="widget"
      class="altcha"
      challenge="/webapi/altcha/challenge/"
      :configuration="CONFIGURATION"
      @load="onLoad()"
      @statechange="onStateChange($event)"
    />
  </div>
</template>

<style scoped>
.altcha {
  --altcha-max-width: 100%;
  --altcha-border-radius: 0.25rem;
  --altcha-color-primary: rgb(var(--rui-primary-main));

  display: block;
}
</style>
