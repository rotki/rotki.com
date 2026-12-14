import { describe, expect, it } from 'vitest';
import { resolveRuntimeEnv, type RuntimeEnv } from '~/utils/runtime-env';

const built: RuntimeEnv = {
  googleClientId: 'built-google',
  moneriumAuthBaseUrl: 'https://api.monerium.dev',
  moneriumClientId: 'built-monerium',
  recaptchaSiteKey: 'built-site-key',
  walletConnectProjectId: 'built-wc',
};

describe('resolveRuntimeEnv', () => {
  it('keeps the build values without /env.js', () => {
    expect(resolveRuntimeEnv(built, undefined)).toEqual(built);
  });

  it('takes every value /env.js sets', () => {
    const served = {
      googleClientId: 'served-google',
      moneriumAuthBaseUrl: 'https://api.monerium.app',
      moneriumClientId: 'served-monerium',
      recaptchaSiteKey: 'served-site-key',
      walletConnectProjectId: 'served-wc',
    };
    expect(resolveRuntimeEnv(built, served)).toEqual(served);
  });

  it('keeps the build value where /env.js sends an empty string', () => {
    expect(resolveRuntimeEnv(built, {
      googleClientId: '',
      moneriumAuthBaseUrl: 'https://api.monerium.app',
    })).toEqual({ ...built, moneriumAuthBaseUrl: 'https://api.monerium.app' });
  });

  it('ignores values that are not strings', () => {
    expect(resolveRuntimeEnv(built, { googleClientId: 42, recaptchaSiteKey: null })).toEqual(built);
  });

  it('does not change the fallback object', () => {
    const fallback = { ...built };
    resolveRuntimeEnv(fallback, { googleClientId: 'served-google' });
    expect(fallback).toEqual(built);
  });
});
