import { mountSuspended } from '@nuxt/test-utils/runtime';
import { flushPromises } from '@vue/test-utils';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { defineComponent, h, KeepAlive, nextTick, ref, type ShallowRef, useTemplateRef } from 'vue';
import AltchaWidget from '~/components/common/AltchaWidget.client.vue';

vi.mock('altcha/external', () => ({}));
vi.mock('altcha/workers/pbkdf2?worker', () => ({ default: class {} }));

const NOW_S = Math.floor(Date.now() / 1000);

/** A payload of the shape the widget sends, for a challenge that expires at `expiresAt` (unix seconds). */
function payload(name: string, expiresAt: number): string {
  return btoa(JSON.stringify({ challenge: { parameters: { expiresAt }, signature: name }, solution: { counter: 1 } }));
}

/** A solve that keeps running until a reset stops it. */
const HOLD = 'hold';

/** What the fake widget hands out for each solve, in order. */
let solutions: string[] = [];
let verifies = 0;

/**
 * Stands in for `<altcha-widget>`, which solves in web workers. Like the real one, it sends
 * `statechange` some time after the change, here in a later task, and `load` once it is on the page.
 */
class FakeAltcha extends HTMLElement {
  /** The component behind the element's methods, which it creates and drops a microtask after. */
  private mounted = false;
  /** The state of the last `statechange` it sent. */
  lastState = '';

  connectedCallback(): void {
    queueMicrotask(() => {
      this.mounted = true;
      this.dispatchEvent(new CustomEvent('load'));
    });
  }

  disconnectedCallback(): void {
    queueMicrotask(() => {
      if (!this.isConnected)
        this.mounted = false;
    });
  }

  /** The solve that is running, marked aborted by `reset`. */
  private running: { aborted: boolean } | undefined;
  /** Ends a solve that `HOLD` keeps running. */
  private release: (() => void) | undefined;

  /**
   * Hands out the next of `solutions`, or keeps running until `reset` for `HOLD`. A stopped solve
   * ends with `unverified`, or with `error` when another solve took its place, like the real one.
   */
  async verify(): Promise<void> {
    verifies += 1;
    const run = { aborted: false };
    this.running = run;
    const solved = solutions.shift();
    this.send('verifying');
    if (solved === HOLD) {
      await new Promise<void>((resolve) => {
        this.release = resolve;
      });
    }
    else {
      await Promise.resolve();
    }
    if (run.aborted) {
      this.send(this.running === run ? 'unverified' : 'error');
      return;
    }
    this.send(solved ? 'verified' : 'error', solved);
  }

  /** Throws once the element dropped its component, like the real getter that is undefined then. */
  reset(): void {
    if (!this.mounted)
      throw new TypeError('reset is not a function');
    if (this.running)
      this.running.aborted = true;
    this.send('unverified');
    this.release?.();
    this.release = undefined;
  }

  private send(state: string, solved?: string): void {
    setTimeout(() => {
      this.lastState = state;
      this.dispatchEvent(new CustomEvent('statechange', { detail: { payload: solved, state } }));
    }, 0);
  }
}

type Widget = InstanceType<typeof AltchaWidget>;

/** Mounted on the page, where the element gets `connectedCallback`, and unmounted after each test. */
const mounted: { unmount: () => void }[] = [];

/** The widget of the form mounted last. */
let current: Readonly<ShallowRef<Widget | null>> | undefined;

/** A form with a hidden widget, which it hands to the test through `current`. */
const Form = defineComponent({
  setup() {
    current = useTemplateRef<Widget>('altcha');
    return () => h('form', [h(AltchaWidget, { ref: 'altcha', invisible: true })]);
  },
});

function currentWidget(): Widget {
  const widget = current?.value;
  if (!widget)
    throw new Error('The widget did not mount');
  return widget;
}

/** Mounts the form and waits for the hidden widget's first solve to start. */
async function mountForm(): Promise<FakeAltcha> {
  const wrapper = await mountSuspended(Form, { attachTo: document.body });
  mounted.push(wrapper);
  const element = wrapper.element.querySelector('altcha-widget');
  if (!(element instanceof FakeAltcha))
    throw new TypeError('The widget did not render');
  await vi.waitFor(() => expect(verifies).toBe(1));
  return element;
}

/** Mounts the form and waits until the hidden widget, which solves as soon as it loads, is done. */
async function mountWidget(): Promise<Widget> {
  const element = await mountForm();
  await vi.waitFor(() => expect(element.lastState).toBe('verified'));
  return currentWidget();
}

describe('altcha widget', () => {
  beforeAll(() => {
    Object.assign(globalThis, { $altcha: { algorithms: new Map() } });
    customElements.define('altcha-widget', FakeAltcha);
  });

  afterEach(() => {
    for (const wrapper of mounted.splice(0))
      wrapper.unmount();
    solutions = [];
    verifies = 0;
  });

  it('hands out the held solution while its challenge has time left', async () => {
    solutions = [payload('held', NOW_S + 600)];
    const widget = await mountWidget();

    await expect(widget.take()).resolves.toBe(payload('held', NOW_S + 600));
    expect(verifies).toBe(1);
  });

  it('solves a new challenge when the held one expires within the margin', async () => {
    solutions = [payload('held', NOW_S + 30), payload('fresh', NOW_S + 600)];
    const widget = await mountWidget();

    await expect(widget.take()).resolves.toBe(payload('fresh', NOW_S + 600));
    expect(verifies).toBe(2);
  });

  it('resets while a KeepAlive keeps it off the page, and solves again when it is back', async () => {
    solutions = [payload('first', NOW_S + 600), payload('second', NOW_S + 600)];
    const shown = ref<boolean>(true);
    const Host = defineComponent({
      setup() {
        return () => h('div', [h(KeepAlive, null, [shown.value ? h(Form) : h('p')])]);
      },
    });
    const wrapper = await mountSuspended(Host, { attachTo: document.body });
    mounted.push(wrapper);
    await vi.waitFor(() => expect(verifies).toBe(1));
    const widget = currentWidget();

    shown.value = false;
    await flushPromises();
    expect(() => widget.reset()).not.toThrow();

    shown.value = true;
    await nextTick();
    // Back on the page with nothing held, the hidden widget solves again by itself
    await expect(widget.take()).resolves.toBe(payload('second', NOW_S + 600));
    expect(verifies).toBe(2);
  });

  it('starts the new solve only once the one a reset stopped has ended', async () => {
    solutions = [HOLD, payload('fresh', NOW_S + 600)];
    await mountForm();
    const widget = currentWidget();

    widget.reset();
    await expect(widget.take()).resolves.toBe(payload('fresh', NOW_S + 600));
    expect(verifies).toBe(2);
  });

  it('waits for the solve a reset starts, though the reset is reported after it', async () => {
    solutions = [payload('first', NOW_S + 600), payload('second', NOW_S + 600)];
    const widget = await mountWidget();
    await widget.take();

    widget.reset();
    await expect(widget.take()).resolves.toBe(payload('second', NOW_S + 600));
    expect(verifies).toBe(2);
  });
});
