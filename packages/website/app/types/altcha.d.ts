import type { AltchaWidgetElement } from 'altcha/external';
import type { DefineComponent } from 'vue';

type AltchaWidgetProps = Partial<Pick<AltchaWidgetElement, 'auto' | 'challenge' | 'configuration'>> & {
  onLoad?: (event: Event) => void;
  onStatechange?: (event: Event) => void;
};

/** The `<altcha-widget>` web component, for type checking templates */
declare module 'vue' {
  interface GlobalComponents {
    'altcha-widget': DefineComponent<AltchaWidgetProps>;
  }
}

export {};
