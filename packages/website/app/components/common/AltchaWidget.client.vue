<script setup lang="ts">
import type { AltchaWidgetElement } from 'altcha/external';
import { get } from '@vueuse/shared';
import { onBeforeUnmount, onDeactivated, onMounted, useTemplateRef } from 'vue';
import { altchaExpiresSoon } from '~/utils/altcha';
import { useLogger } from '~/utils/use-logger';
import 'altcha/altcha.css';

/**
 * ALTCHA proof of work (https://altcha.org). Solving starts when a field of the form gets
 * focus or input, and `take` hands the solution to the one request that sends it.
 *
 * The widget renders a `required` checkbox, which makes the browser block the submit until
 * solving is done. This component marks its form `novalidate`, so validate that form with zod.
 */

interface StateChangeDetail {
  readonly state: string;
  readonly payload?: string;
}

const { challenge = '/webapi/altcha/challenge/', invisible = false, timeoutMs = 30_000 } = defineProps<{
  /** Where to fetch challenges. The backend signs each purpose (login, signup) with its own keys. */
  challenge?: string;
  /**
   * Show nothing, and start solving as soon as the widget loads instead of on the form's first
   * focus or input, and again after a reset. A submit waits for the solve either way, so there is
   * nothing to click; a failed solve shows as the backend's error after the submit. An expired
   * challenge is solved again on the next input or at submit, so a tab left open does no work.
   */
  invisible?: boolean;
  /**
   * How long a submit waits for the solution. The widget fetches the challenge without a timeout,
   * and a costlier challenge needs longer on a slow phone.
   */
  timeoutMs?: number;
}>();

/** The widget mounts right after its element is defined, so no `load` event by then means it failed. */
const MOUNT_TIMEOUT_MS = 5_000;

/** Form events that start solving: a field getting focus, and typing or autofill changing it. */
const START_EVENTS = ['focusin', 'input', 'change'] as const;

/** States after which a start event starts a new solve. */
const RESTARTABLE_STATES = new Set<string>(['unverified', 'expired', 'error']);

/**
 * The state after a reset, in which a hidden widget solves again by itself, since a failed request
 * is usually tried again right away. Not after an error, which would only repeat it, and not after
 * an expiry, which would keep a tab left open solving every few minutes: `take` and the next input
 * start that solve instead. `reset` starts that solve itself; this covers the widget's own resets.
 */
const AUTO_RESTART_STATE = 'unverified';

/**
 * Read before the widget mounts, unlike `configure()`: no interaction data is collected, no
 * artificial minimum delay, and a few workers, which are plenty for this cost.
 */
const CONFIGURATION = {
  hideFooter: true,
  humanInteractionSignature: false,
  minDuration: 0,
  workers: 4,
};

/** Read once at mount, like the rest of the configuration. */
const configuration = JSON.stringify(invisible ? { ...CONFIGURATION, display: 'invisible' } : CONFIGURATION);

const widget = useTemplateRef<AltchaWidgetElement>('widget');

const logger = useLogger('altcha');

let payload: string | undefined;
let ready: Promise<boolean> = Promise.resolve(false);
let settle: ((solved?: string) => void) | undefined;
let form: HTMLFormElement | undefined;
/**
 * The widget is mounted, so its methods (`verify`, `reset`, ...) exist. They are getters for a
 * component that the element drops when it leaves the page, as in a `KeepAlive` that hides this
 * form, and creates anew, sending `load` again, when it comes back.
 */
let loaded = false;
/** The widget sent `load` before, so the next one comes from a new component with nothing solved. */
let loadedBefore = false;
/**
 * The widget sends `statechange` a tick after the change, so the `unverified` of a `reset` arrives
 * after the solve that `reset` started, and must not end that solve's wait.
 */
let resetEventPending = false;
/**
 * A reset stopped a running solve, which still ends with its own event. A new solve waits for it:
 * started earlier, the old solve sees the new one's controller, reports an error, and that error
 * would end the new solve's wait.
 */
let abandonedSolve = false;
let markLoaded: (() => void) | undefined;
/** A start event came before the widget mounted, so solving starts once it has. */
let startPending = false;
/** No solve is running or done, so a start event starts one. */
let idle = true;
/**
 * A solve was started and has not finished. Set as soon as `verify` is called, since the
 * widget reports `verifying` only a few microtasks later.
 */
let solving = false;

/**
 * Handles the events that follow a `reset`: its own `unverified`, and the end of a solve it stopped,
 * after which the new solve starts. True when the event needs nothing more.
 */
function handledAfterReset(state: string): boolean {
  if (resetEventPending && state === 'unverified') {
    resetEventPending = false;
    return true;
  }
  // A `verifying` is the stopped solve's late start, not its end
  if (!abandonedSolve || state === 'verifying')
    return false;
  abandonedSolve = false;
  // A stopped solve that finished first still has a good solution
  if (state === 'verified')
    return false;
  idle = true;
  solving = false;
  if (invisible || settle)
    startSolving();
  return true;
}

function onStateChange(event: Event): void {
  const { state, payload: solved } = (event as CustomEvent<StateChangeDetail>).detail;
  if (handledAfterReset(state))
    return;
  idle = RESTARTABLE_STATES.has(state);
  solving = state === 'verifying';
  if (solving)
    return;
  const result = state === 'verified' ? solved : undefined;
  payload = result;
  settle?.(result);
  if (invisible && state === AUTO_RESTART_STATE)
    startSolving();
}

function onLoad(): void {
  loaded = true;
  markLoaded?.();
  if (!loadedBefore) {
    loadedBefore = true;
    return;
  }
  // Back on the page: a solution taken before is still good, a solve that ran was dropped
  idle = !payload;
  solving = false;
  resetEventPending = false;
  abandonedSolve = false;
  if ((invisible && !payload) || settle || startPending)
    startSolving();
}

/** Runs a solve in the background; its result arrives through `statechange`. */
function verify(element: AltchaWidgetElement): void {
  idle = false;
  solving = true;
  element.verify().catch((error: unknown) => {
    solving = false;
    logger.error('ALTCHA verification failed:', error);
  });
}

/** Resolves true when the widget mounts, or false if it has not after MOUNT_TIMEOUT_MS. */
async function waitForMount(mounted: Promise<void>): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<boolean>((resolve) => {
    timer = setTimeout(resolve, MOUNT_TIMEOUT_MS, false);
  });
  try {
    return await Promise.race([mounted.then(() => true), timeout]);
  }
  finally {
    clearTimeout(timer);
  }
}

/**
 * Starts solving on the form's first focus or input, and again after a reset, expiry or
 * error. This replaces the widget's own `auto="onfocus"`, which misses focus that came before
 * the widget loaded (the autofocused username) and autofill, which fills fields without
 * focusing them.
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
    if (!loaded && !(await waitForMount(widgetLoaded)))
      throw new Error('The widget did not mount');
  }
  catch (error) {
    logger.error('Failed to load ALTCHA:', error);
    return false;
  }
  // Hidden, there is nothing to interact with first, so the solve gets all the time the form takes
  if (invisible || startPending || form?.contains(document.activeElement))
    startSolving();
  return true;
}

/** Resolves with the payload of the solve that is running or about to start, or undefined if it fails or times out. */
function nextSolution(): Promise<string | undefined> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      logger.warn('ALTCHA did not finish in time');
      finish();
    }, timeoutMs);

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

  // A form left open for a while holds a solution the backend would refuse as expired
  let solved = payload && !altchaExpiresSoon(payload) ? payload : undefined;
  if (!solved) {
    const solution = nextSolution();
    // A running solve is waited for; a widget off the page solves once it is back
    if (!solving && loaded)
      verify(element);
    else if (!solving)
      startPending = true;
    solved = await solution;
  }
  payload = undefined;
  return solved;
}

/**
 * Clears a used solution and stops a solve that is still running. The next focus or input starts a
 * new one, or a hidden widget starts it right away.
 */
function reset(): void {
  payload = undefined;
  const element = get(widget);
  if (!loaded || !element)
    return;
  element.reset();
  resetEventPending = true;
  // Still `solving`, so a `take` waits for the solve that starts once the stopped one has ended
  abandonedSolve = solving;
  if (abandonedSolve)
    return;
  idle = true;
  if (invisible)
    startSolving();
}

onMounted(() => {
  form = get(widget)?.closest('form') ?? undefined;
  form?.setAttribute('novalidate', '');
  for (const type of START_EVENTS)
    form?.addEventListener(type, startSolving);
  ready = load();
});

// The element leaves the page and drops its component, until `load` says it is back
onDeactivated(() => {
  loaded = false;
  startPending = false;
});

onBeforeUnmount(() => {
  for (const type of START_EVENTS)
    form?.removeEventListener(type, startSolving);
  // Stops a running solve, without starting the one `reset` would
  if (loaded)
    get(widget)?.reset();
});

defineExpose({ reset, take });
</script>

<template>
  <div>
    <!-- eslint-disable-next-line vue/component-name-in-template-casing -- a web component, not a Vue one -->
    <altcha-widget
      ref="widget"
      class="altcha"
      :challenge="challenge"
      :configuration="configuration"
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
