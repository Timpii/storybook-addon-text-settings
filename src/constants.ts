export const ADDON_ID = 'storybook-addon-text-settings';
export const GLOBAL_KEY = 'textSettings';
export const PARAM_KEY = 'textSettings';
export const STYLE_ID = 'storybook-addon-text-settings';
export const STATUS_EVENT = `${ADDON_ID}/status`;
/** The manager asks the preview to send its latest status again. */
export const REQUEST_STATUS_EVENT = `${ADDON_ID}/request-status`;

/**
 * What the preview tells the manager about the root font size:
 * - `ok`: nothing to report.
 * - `fixed`: the page fixes the root size in absolute units, so it is not scaled.
 * - `unchecked`: a stylesheet could not be read; the size was scaled anyway.
 * - `blocked`: the page's own `!important` beat the addon's rule, so nothing changed.
 */
export type RootStatus = 'ok' | 'fixed' | 'unchecked' | 'blocked';

export interface StatusPayload {
  rootFont: RootStatus;
}
