<script setup lang="ts">
import type { AltchaWidgetElement } from 'altcha/external';
import { get } from '@vueuse/shared';
import { onBeforeUnmount, onMounted, useTemplateRef } from 'vue';
import { useLogger } from '~/utils/use-logger';
import 'altcha/altcha.css';

/**
 * ALTCHA proof of work (https://altcha.org). Solving starts when a field of the form gets
 * focus, and `take` hands the solution to the one request that sends it as `captcha`.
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

function onStateChange(event: Event): void {
  const { state, payload: solved } = (event as CustomEvent<StateChangeDetail>).detail;
  if (state === 'verifying')
    return;
  const result = state === 'verified' ? solved : undefined;
  payload = result;
  settle?.(result);
}

/** Loads the widget only on pages that show it. The worker is served from our origin, so the CSP needs no `blob:`. */
async function load(): Promise<boolean> {
  try {
    const [, { default: Pbkdf2Worker }] = await Promise.all([
      import('altcha/external'),
      import('altcha/workers/pbkdf2?worker'),
    ]);
    globalThis.$altcha.algorithms.set('PBKDF2/SHA-256', () => new Pbkdf2Worker());
    await customElements.whenDefined('altcha-widget');
    return true;
  }
  catch (error) {
    logger.error('Failed to load ALTCHA:', error);
    return false;
  }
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
 * The payload of a solved challenge, solving one first if needed, and then a reset, since the
 * backend accepts each one once. Undefined when the widget did not load or solving failed,
 * so the caller can still send the form and let the backend decide.
 */
async function take(): Promise<string | undefined> {
  const element = get(widget);
  if (!element || !(await ready))
    return undefined;

  let solved = payload;
  if (!solved) {
    const solution = nextSolution();
    // A solve that focusing the form started is waited for, not restarted
    if (element.getState() !== 'verifying') {
      element.verify().catch((error: unknown) => {
        logger.error('ALTCHA verification failed:', error);
      });
    }
    solved = await solution;
  }
  element.reset();
  return solved;
}

/** Stops the workers of a solve that is still running. */
function stopSolving(): void {
  if (customElements.get('altcha-widget'))
    get(widget)?.reset();
}

onMounted(() => {
  get(widget)?.closest('form')?.setAttribute('novalidate', '');
  ready = load();
});

onBeforeUnmount(stopSolving);

defineExpose({ take });
</script>

<template>
  <div>
    <!-- eslint-disable-next-line vue/component-name-in-template-casing -- a web component, not a Vue one -->
    <altcha-widget
      ref="widget"
      class="altcha"
      challenge="/webapi/altcha/challenge/"
      auto="onfocus"
      :configuration="CONFIGURATION"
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
