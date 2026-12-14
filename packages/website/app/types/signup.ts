export interface SignupAccountPayload {
  readonly username: string;
  readonly email: string;
  readonly password: string;
  readonly confirmPassword: string;
}

/** The second step: the name and address printed on invoices, plus the newsletter choice. */
export interface SignupInvoicePayload {
  readonly firstName: string;
  readonly lastName: string;
  readonly companyName: string;
  readonly vatId: string;
  readonly address1: string;
  readonly address2: string;
  readonly city: string;
  readonly postcode: string;
  readonly country: string;
  readonly newsletterConsent: boolean;
}

export interface SignupPayload extends SignupAccountPayload, SignupInvoicePayload {}

/** What the invoice step hands to the signup request once its form is valid. */
export interface SignupCaptchas {
  readonly recaptchaToken: string;
  /** The solved ALTCHA payload, undefined when the widget failed so the backend decides. */
  readonly altcha: string | undefined;
}
