import { t } from '../../i18n/index.js';

/**
 * The banner's text. Plain JS so it is tested with node:test (`npm test`) without the
 * React toolchain; GreetingBanner.tsx renders it.
 * @returns {string}
 */
export function greetingMessage() {
  return t('greeting.hello');
}
