import type { RouteLocationNormalized } from 'vue-router';
import { get } from '@vueuse/shared';
import { storeToRefs } from 'pinia';
import { defineNuxtRouteMiddleware, navigateTo } from '#app';
import { useAuthHintCookie } from '~/composables/use-fetch-with-csrf';
import { useMainStore } from '~/store';
import {
  type AuthGuardActions,
  type AuthState,
  ensureAuthenticated,
  ensureCanBuy,
  ensureCardCustomer,
  ensureVerified,
  handleGuestOnly,
  type NavigationResult,
  type StateGetter,
} from '~/utils/auth-guards';

function applyResult(result: NavigationResult): ReturnType<typeof navigateTo> | undefined {
  if ('redirect' in result)
    return navigateTo(result.redirect);
}

/**
 * Runs the guards for an authenticated route in order: authentication, email
 * verification, subscriber purchase eligibility, card customer. The first guard
 * that redirects wins; the rest are skipped.
 */
async function checkRouteRequirements(
  to: RouteLocationNormalized,
  getState: StateGetter,
  actions: AuthGuardActions,
): Promise<NavigationResult> {
  const { auth, requiresCardCustomer, requiresSubscriber, requiresVerified } = to.meta;

  if (auth) {
    const result = await ensureAuthenticated(getState, actions, to);
    if ('redirect' in result)
      return result;
  }

  if (requiresVerified) {
    const result = ensureVerified(getState);
    if ('redirect' in result)
      return result;
  }

  if (requiresSubscriber) {
    const upgradeSubId = typeof to.query.upgradeSubId === 'string' ? to.query.upgradeSubId : undefined;
    const result = await ensureCanBuy(getState, actions, upgradeSubId);
    if ('redirect' in result)
      return result;
  }

  if (requiresCardCustomer) {
    const result = await ensureCardCustomer(getState, actions);
    if ('redirect' in result)
      return result;
  }

  return { allow: true };
}

export default defineNuxtRouteMiddleware(async (to) => {
  const { auth, guestOnly } = to.meta;

  if (!auth && !guestOnly)
    return;

  const store = useMainStore();
  const { account, authenticated, canBuy, hasCardPayment } = storeToRefs(store);
  const authHint = useAuthHintCookie();

  function getState(): AuthState {
    return {
      authenticated: get(authenticated),
      authHint: get(authHint) ?? undefined,
      canBuy: get(canBuy),
      emailConfirmed: get(account)?.emailConfirmed,
      hasCardPayment: get(hasCardPayment),
    };
  }

  const actions: AuthGuardActions = {
    getAccount: store.getAccount,
    waitForAccountChecks: store.waitForAccountChecks,
  };

  if (guestOnly) {
    const result = await handleGuestOnly(getState, actions);
    return applyResult(result);
  }

  return applyResult(await checkRouteRequirements(to, getState, actions));
});
