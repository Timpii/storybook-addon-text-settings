import { addons, useEffect } from 'storybook/preview-api';
import type { StatusPayload } from './constants.ts';
import {
  GLOBAL_KEY,
  PARAM_KEY,
  REQUEST_STATUS_EVENT,
  STATUS_EVENT,
} from './constants.ts';
import type { ResolvedSettings, TextSettingsParameters } from './settings.ts';
import { isActive, resolve, sanitize } from './settings.ts';
import {
  applySettings,
  hasStyleElement,
  removeStyleElement,
  rootFontSignature,
} from './stylesheet.ts';

const warned = new Set<string>();
function warnOnce(message: string): void {
  if (warned.has(message)) {
    return;
  }
  warned.add(message);
  console.warn(`[storybook-addon-text-settings] ${message}`);
}

/** Milliseconds without a resize or style change before the root size is measured again. */
const REMEASURE_DELAY = 150;

// --- Channel: the root font status out ---

let lastStatus: StatusPayload = { rootFont: 'ok' };
let listening = false;
const onRequestStatus = (): void => emitStatus(lastStatus);

function listen(): void {
  if (listening) {
    return;
  }
  try {
    const channel = addons.getChannel();
    listening = true;
    // The manager may mount after the preview rendered: let it ask again.
    channel.on(REQUEST_STATUS_EVENT, onRequestStatus);
  } catch {
    // No channel (e.g. composed stories in a test).
  }
}

function emitStatus(payload: StatusPayload): void {
  lastStatus = payload;
  try {
    addons.getChannel().emit(STATUS_EVENT, payload);
  } catch {
    // No channel: the popover just won't show the notice.
  }
}

interface DecoratorContext {
  globals: Record<string, unknown>;
  id: string;
  parameters: Record<string, unknown>;
  viewMode: string;
}

/** The settings for a story, and whether the addon changes anything in it. */
function readSettings(context: DecoratorContext) {
  const params = (context.parameters[PARAM_KEY] ?? {}) as TextSettingsParameters;
  const disabled = params.disable === true || context.viewMode !== 'story';
  const defaults = sanitize(params.defaults, {
    warn: warnOnce,
    where: `parameters.${PARAM_KEY}.defaults`,
  });
  const user = sanitize(context.globals[GLOBAL_KEY], {
    warn: warnOnce,
    where: `globals.${GLOBAL_KEY}`,
  });
  const resolved = resolve(defaults, user);
  const active = !disabled && isActive(resolved);
  return { active, resolved };
}

/**
 * Writes the rules, or removes them when inactive, and tells the manager the root font
 * status. A failure while measuring is reported once and never breaks the story.
 * Returns the signature taken while measuring, if there was one.
 */
function applyNow(
  doc: Document,
  resolved: ResolvedSettings,
  active: boolean,
): string | undefined {
  try {
    if (!active) {
      removeStyleElement(doc);
      emitStatus({ rootFont: 'ok' });
      return undefined;
    }
    const { error, signature, status } = applySettings(doc, resolved);
    if (error !== undefined) {
      warnOnce(`could not measure the root font size: ${String(error)}`);
    }
    emitStatus({ rootFont: status });
    return signature;
  } catch (error) {
    warnOnce(`could not apply the text settings: ${String(error)}`);
    return undefined;
  }
}

// --- Measuring again ---

// The root size can change under the addon: with the window (viewport units), or when
// the page's styles change (args, hot-reloaded CSS, a play function). Only the font size
// setting cares about that; with spacing alone, the watcher only puts the addon's style
// element back when the page has removed it. Measuring briefly edits the
// page's own rules, so it waits until things are quiet and then first looks, without
// touching anything, whether what the root size depends on has changed at all: pages
// that add style elements all the time (CSS-in-JS) would otherwise be measured all the
// time. It is started both from `beforeEach`, so that it already runs during `play`, and
// from the decorator, which knows about later changes to the settings.

interface Watcher {
  resolved: ResolvedSettings;
  /** {@link rootFontSignature} at the last measurement, while the font size is on. */
  signature: string | undefined;
  stop(): void;
  /** Drops the changes seen so far: measuring changes the page's rules itself. */
  takeRecords(): void;
}

const stylesheetAttributes = ['disabled', 'href', 'media', 'rel', 'type'];

const isStylesheet = (node: Node): boolean =>
  node.nodeName === 'STYLE' ||
  node.nodeName === 'LINK' ||
  (node instanceof Element && node.querySelector('style, link') !== null);

/** Whether a change in the document adds, removes or changes a stylesheet. */
function touchesStylesheets(record: MutationRecord): boolean {
  const { target } = record;
  if (record.type === 'attributes') {
    return target.nodeName === 'STYLE' || target.nodeName === 'LINK';
  }
  if (record.type === 'characterData') {
    return target.parentNode?.nodeName === 'STYLE';
  }
  return (
    target.nodeName === 'STYLE' ||
    [...record.addedNodes, ...record.removedNodes].some(isStylesheet)
  );
}

let watcher: Watcher | undefined;

function stopWatching(): void {
  watcher?.stop();
  watcher = undefined;
}

/** The signature from the measurement just made, or a new one; none without font size. */
const signatureAfter = (
  doc: Document,
  resolved: ResolvedSettings,
  measured: string | undefined,
): string | undefined => {
  if (!resolved.settings.fontSize.on || measured !== undefined) {
    return measured;
  }
  try {
    return rootFontSignature(doc);
  } catch (error) {
    warnOnce(`could not measure the root font size: ${String(error)}`);
    return undefined;
  }
};

/**
 * Starts the watcher, or gives the running one the newest settings. `measured` is the
 * signature from the measurement the caller has just made.
 */
function watch(
  doc: Document,
  resolved: ResolvedSettings,
  measured: string | undefined,
): void {
  if (watcher) {
    watcher.resolved = resolved;
    watcher.signature = signatureAfter(doc, resolved, measured);
    watcher.takeRecords();
    return;
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  const observers: MutationObserver[] = [];
  const measureAgain = () => {
    timer = undefined;
    if (!watcher) {
      return;
    }
    try {
      const { resolved } = watcher;
      // Removed by the page, or the root size depends on something else now.
      if (
        !hasStyleElement(doc) ||
        (resolved.settings.fontSize.on && rootFontSignature(doc) !== watcher.signature)
      ) {
        watcher.signature = signatureAfter(doc, resolved, applyNow(doc, resolved, true));
      }
    } catch (error) {
      warnOnce(`could not measure the root font size again: ${String(error)}`);
    }
    watcher?.takeRecords();
  };
  const schedule = () => {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
    timer = setTimeout(measureAgain, REMEASURE_DELAY);
  };
  const view = doc.defaultView;
  view?.addEventListener('resize', schedule);
  // A `<link>` stylesheet, or a `<style>` with `@import`, changes the root only once it
  // has loaded, which can take longer than the wait. Both fire `load` then (Chromium,
  // Firefox and WebKit, 2026-11-23).
  const onLoad = (event: Event) => {
    const name = (event.target as Node | null)?.nodeName;
    if (name === 'LINK' || name === 'STYLE') {
      schedule();
    }
  };
  doc.addEventListener('load', onLoad, true);
  if (typeof MutationObserver !== 'undefined') {
    // Any attribute of the root (a selector such as `html[data-theme]`).
    const root = new MutationObserver(schedule);
    root.observe(doc.documentElement, { attributes: true });
    // Stylesheets in the whole document: a story can render `<style>` and `<link>` in
    // the body. Only the attributes that change a stylesheet are reported.
    const sheets = new MutationObserver((records) => {
      if (records.some(touchesStylesheets)) {
        schedule();
      }
    });
    sheets.observe(doc.documentElement, {
      attributeFilter: stylesheetAttributes,
      characterData: true,
      childList: true,
      subtree: true,
    });
    observers.push(root, sheets);
  }
  watcher = {
    resolved,
    signature: signatureAfter(doc, resolved, measured),
    stop: () => {
      if (timer !== undefined) {
        clearTimeout(timer);
      }
      for (const observer of observers) {
        observer.disconnect();
      }
      view?.removeEventListener('resize', schedule);
      doc.removeEventListener('load', onLoad, true);
    },
    takeRecords: () => {
      for (const observer of observers) {
        observer.takeRecords();
      }
    },
  };
}

/** Applies the settings, and keeps measuring the root again while that matters. */
function sync(doc: Document, resolved: ResolvedSettings, active: boolean): void {
  listen();
  const measured = applyNow(doc, resolved, active);
  if (active) {
    watch(doc, resolved, measured);
  } else {
    stopWatching();
  }
}

// Storybook runs `beforeEach` again on every change of the args or globals, not only
// when the story mounts, and the decorator's effect runs after each of those renders
// too. What was applied last is kept here, so that the same settings for the same story
// are not measured again.

/** The story and settings applied last; see {@link settingsKey}. */
let applied: string | undefined;
/** The story whose `beforeEach` cleanup is registered, until it is torn down. */
let mounted: string | undefined;

const settingsKey = (id: string, resolved: ResolvedSettings, active: boolean): string =>
  JSON.stringify([id, active ? resolved : null]);

/** Applies the story's settings, unless they are the ones applied last. */
function ensure(doc: Document, context: DecoratorContext): void {
  const { resolved, active } = readSettings(context);
  const key = settingsKey(context.id, resolved, active);
  if (key === applied) {
    return;
  }
  applied = key;
  sync(doc, resolved, active);
}

function tearDown(doc: Document): void {
  applied = undefined;
  mounted = undefined;
  stopWatching();
  removeStyleElement(doc);
}

/**
 * Storybook runs a decorator's effects only after the story's `play` function has
 * finished (they are triggered by STORY_RENDERED). `beforeEach` runs before the story
 * renders and before `play`, so the rules are already there while `play` runs. Its
 * cleanup runs when the story is torn down; as `beforeEach` runs again on every
 * re-render and each cleanup it returns is kept until then, it returns one only once per
 * mount. The decorator below then takes over for later changes to the settings; styles
 * that the story itself renders are seen by the watcher.
 *
 * Both are safe to run without a browser document (e.g. composed stories in a Node
 * test): nothing happens there.
 */
export const beforeEach = (context: DecoratorContext) => {
  if (typeof document === 'undefined') {
    return;
  }
  const doc = document;
  ensure(doc, context);
  if (mounted === context.id) {
    return;
  }
  mounted = context.id;
  return () => tearDown(doc);
};

export const decorators = [
  (storyFn: () => unknown, context: DecoratorContext) => {
    const { resolved, active } = readSettings(context);
    const key = settingsKey(context.id, resolved, active);

    useEffect(() => {
      if (typeof document !== 'undefined') {
        ensure(document, context);
      }
    }, [key]);

    return storyFn();
  },
];

export const initialGlobals = { [GLOBAL_KEY]: {} };

// Stop the watcher and stop listening when the module is replaced during development:
// the new module listens again (checked by `npm run check:hmr`).
(import.meta as { hot?: { dispose(callback: () => void): void } }).hot?.dispose(() => {
  stopWatching();
  try {
    addons.getChannel().off(REQUEST_STATUS_EVENT, onRequestStatus);
  } catch {
    // No channel.
  }
});
