import { hosted } from '../policy/policy-service.ts';

/** Where the app is published. */
const PUBLISHED = 'https://sholtomaud.github.io/latex-emulator/';

/**
 * The address of something served beside the app: the Zotero plugin, the
 * bridge, the feeds, the review page. A host's copy has only the app
 * (ADR 0101), so there they are the published site's.
 */
export const siteUrl = (path = ''): string =>
  hosted === null
    ? new URL((window.BOBA_BASE_URL ?? '/') + path, window.location.href).href
    : PUBLISHED + path;
