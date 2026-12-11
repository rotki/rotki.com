import type { ComposerTranslation } from 'vue-i18n';

const MINUTE = 60;

/**
 * Tells the user when to try again, from the `allowed_in` seconds the backend sends with a 429.
 * Rounds up, so the user is never told a time at which the request would still be refused.
 * @example
 * tryAgainIn(6582, t); // 'You can try again in 1 hour 50 minutes.'
 */
export function tryAgainIn(seconds: number, t: ComposerTranslation): string {
  const wait = Math.max(1, Math.ceil(seconds));
  let time: string;
  if (wait < MINUTE) {
    time = t('wait_time.seconds', { count: wait }, wait);
  }
  else {
    const totalMinutes = Math.ceil(wait / MINUTE);
    const hours = Math.floor(totalMinutes / 60);
    const minutes = totalMinutes % 60;
    const parts: string[] = [];
    if (hours > 0)
      parts.push(t('wait_time.hours', { count: hours }, hours));
    if (minutes > 0)
      parts.push(t('wait_time.minutes', { count: minutes }, minutes));
    time = parts.join(' ');
  }
  return t('wait_time.try_again', { time });
}
