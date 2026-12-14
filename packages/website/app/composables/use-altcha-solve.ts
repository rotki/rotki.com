import { useTimeoutFn } from '@vueuse/core';
import { get, set } from '@vueuse/shared';
import { type DeepReadonly, readonly, type Ref, type ShallowRef, shallowRef } from 'vue';

/** A submit that waits longer than this for the ALTCHA says why, so the spinning button doesn't look stuck. */
const SECURITY_CHECK_NOTE_DELAY_MS = 2000;

interface AltchaHandle {
  take: () => Promise<string | undefined>;
}

interface AltchaSolve {
  /** Waiting for the ALTCHA solution after submit, before the request starts. */
  solving: DeepReadonly<Ref<boolean>>;
  /** The submit has waited long enough to explain the wait. */
  securityCheckNote: DeepReadonly<Ref<boolean>>;
  /** The solution of a hidden ALTCHA, waiting for it to finish if it is still running. */
  take: () => Promise<string | undefined>;
}

/** Waits for a hidden ALTCHA at submit, saying so when the solve takes a while. */
export function useAltchaSolve(altcha: Readonly<ShallowRef<AltchaHandle | null>>): AltchaSolve {
  const solving = shallowRef<boolean>(false);
  const securityCheckNote = shallowRef<boolean>(false);
  // Stops with the component, so the note can't come up after it is gone
  const { start, stop } = useTimeoutFn(() => set(securityCheckNote, true), SECURITY_CHECK_NOTE_DELAY_MS, { immediate: false });

  async function take(): Promise<string | undefined> {
    set(solving, true);
    start();
    try {
      return await get(altcha)?.take();
    }
    finally {
      stop();
      set(solving, false);
      set(securityCheckNote, false);
    }
  }

  return { securityCheckNote: readonly(securityCheckNote), solving: readonly(solving), take };
}
