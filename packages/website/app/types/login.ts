export interface LoginCredentials {
  readonly username: string;
  readonly password: string;
  /** ALTCHA payload, see components/common/AltchaWidget.client.vue */
  readonly captcha?: string;
}
