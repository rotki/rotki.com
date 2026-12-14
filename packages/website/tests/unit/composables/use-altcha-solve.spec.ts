import { describe, expect, it, vi } from 'vitest';
import { shallowRef } from 'vue';
import { useAltchaSolve } from '~/composables/use-altcha-solve';

function setup() {
  const calls: string[] = [];
  const handle = {
    reset: vi.fn((): void => {
      calls.push('reset');
    }),
    take: vi.fn(async (): Promise<string | undefined> => {
      calls.push('take');
      return 'payload';
    }),
  };
  return { calls, handle, solve: useAltchaSolve(shallowRef(handle)) };
}

describe('useAltchaSolve', () => {
  it('takes the held solution without dropping it first', async () => {
    const { calls, solve } = setup();
    await expect(solve.take()).resolves.toBe('payload');
    expect(calls).toEqual(['take']);
  });

  it('drops the refused solution before taking a new one for the retry', async () => {
    const { calls, solve } = setup();
    await expect(solve.retake()).resolves.toBe('payload');
    expect(calls).toEqual(['reset', 'take']);
    expect(solve.solving.value).toBe(false);
  });
});
