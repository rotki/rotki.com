import { describe, expect, it } from 'vitest';
import { createI18n } from 'vue-i18n';
import en from '~~/i18n/locales/en.json';
import { tryAgainIn } from '~/utils/wait-time';

const { t } = createI18n({ legacy: false, locale: 'en-US', messages: { 'en-US': en } }).global;

describe('tryAgainIn', () => {
  it.each([
    [0.4, 'You can try again in 1 second.'],
    [45, 'You can try again in 45 seconds.'],
    [60, 'You can try again in 1 minute.'],
    [61, 'You can try again in 2 minutes.'],
    [600, 'You can try again in 10 minutes.'],
    [3600, 'You can try again in 1 hour.'],
    [6582, 'You can try again in 1 hour 50 minutes.'],
    [7200, 'You can try again in 2 hours.'],
  ])('rounds %s seconds up to "%s"', (seconds, expected) => {
    expect(tryAgainIn(seconds, t)).toBe(expected);
  });
});
