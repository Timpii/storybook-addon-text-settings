/** Owns the single <style> element and works out the root font size. DOM only. */

import type { RootStatus } from './constants.ts';
import { STYLE_ID } from './constants.ts';
import type { ResolvedSettings } from './settings.ts';

const COMMENT =
  '/* Added by storybook-addon-text-settings. Its rules are added by script,\n' +
  '   so they show in the devtools Styles pane, not in this text. */';

/**
 * Ratios of the CSS font-size keywords (CSS Fonts spec), relative to `medium`. On the
 * root, which has no parent, the CSS-wide keywords also give `medium`: `initial` is
 * `medium`, `inherit` and `unset` inherit the initial value, and `revert` goes back to
 * the browser's own styles, which set no size on `<html>`. Measured on a child element
 * instead, `initial` would give the unscaled default.
 */
const KEYWORD_RATIOS: Record<string, number> = {
  inherit: 1,
  initial: 1,
  large: 6 / 5,
  medium: 1,
  revert: 1,
  small: 8 / 9,
  unset: 1,
  'x-large': 3 / 2,
  'x-small': 3 / 4,
  'xx-large': 2,
  'xx-small': 3 / 5,
  'xxx-large': 3,
};

/**
 * Sizes in px for telling which rule decides the root size; the second is the spare.
 * Above 24px: Chromium clamps the computed size to the user's minimum font size, whose
 * setting goes up to 24px (Firefox applies its minimum only when painting; 2026-11-23).
 */
const MARKERS = [47.123, 49.321] as const;

/** Sizes in px closer than this are the same size. */
const SAME_SIZE = 0.01;
/** A root this far in px from the size the addon set means the page's rule won. */
const BLOCKED_DIFFERENCE = 0.5;

const HIDDEN = 'position:absolute;visibility:hidden;pointer-events:none;';

/**
 * For the root font size rule. More specific than `html` or `:root`, so that it also
 * beats a page rule such as `:root { font-size: 62.5% !important }`, which the browser's
 * own setting would scale too. An inline `!important` style on the root still wins.
 */
export const ROOT_SELECTOR = ':root:root:root';

function fontSizeOf(element: Element): number {
  const view = element.ownerDocument.defaultView;
  return Number.parseFloat(view?.getComputedStyle(element).fontSize ?? '');
}

const rootSize = (doc: Document) => fontSizeOf(doc.documentElement);

/** Adds a hidden element to `parent`, reads from it, and removes it again. */
function measure<T>(
  parent: Element,
  setUp: (probe: HTMLElement) => void,
  read: (probe: HTMLElement) => T,
): T {
  const probe = parent.ownerDocument.createElement('div');
  probe.style.cssText = HIDDEN;
  setUp(probe);
  parent.appendChild(probe);
  try {
    return read(probe);
  } finally {
    probe.remove();
  }
}

/**
 * The browser's default font size: what `medium` gives. Measured on a probe element and
 * not on the root itself, where the page's own `!important` rule or inline style would
 * win. The probe is a child of the root, so it has the root's font family (`medium` is
 * smaller for monospace).
 */
function measureDefaultSize(doc: Document): number {
  return measure(
    doc.documentElement,
    (probe) => {
      probe.style.setProperty('font-family', 'inherit', 'important');
      probe.style.setProperty('font-size', 'medium', 'important');
    },
    fontSizeOf,
  );
}

/** A declaration block that may decide the root font size. */
interface Candidate {
  /**
   * `font` when the size comes from a shorthand whose value the browser can't split yet,
   * as in `font: var(--body-font)`: `font-size` reads as empty there.
   */
  property: 'font-size' | 'font';
  /**
   * For nested declarations: their sheet. Firefox does not restyle after a change to
   * them through the CSS object model until something else does (Firefox 159, found
   * 2026-11-23), so the sheet is switched off and on again after each change.
   */
  restyle?: CSSStyleSheet | null;
  style: CSSStyleDeclaration;
}

interface Collected {
  candidates: Candidate[];
  unreadable: boolean;
}

function candidateFor(style: CSSStyleDeclaration): Candidate | undefined {
  if (style.getPropertyValue('font-size')) {
    return { property: 'font-size', style };
  }
  if (style.getPropertyValue('font')) {
    return { property: 'font', style };
  }
  return undefined;
}

function collectFromSheet(
  sheet: CSSStyleSheet,
  html: HTMLElement,
  out: Collected,
  seen: Set<CSSStyleSheet>,
): void {
  if (seen.has(sheet)) {
    return;
  }
  seen.add(sheet);
  let rules: CSSRuleList;
  try {
    rules = sheet.cssRules;
  } catch {
    out.unreadable = true;
    return;
  }
  collectFromRules(rules, html, out, seen, false);
}

function matchesRoot(html: HTMLElement, selector: string): boolean {
  try {
    return html.matches(selector);
  } catch {
    // A selector this browser can't evaluate can't match <html> either.
    return false;
  }
}

/**
 * `inRootRule` is whether the enclosing style rule, if any, matches `<html>`: the
 * declarations nested in it (CSS nesting) belong to that rule.
 */
function collectFromRules(
  rules: CSSRuleList,
  html: HTMLElement,
  out: Collected,
  seen: Set<CSSStyleSheet>,
  inRootRule: boolean,
): void {
  for (const rule of rules) {
    if (rule instanceof CSSStyleRule) {
      const matches = matchesRoot(html, rule.selectorText);
      const candidate = matches ? candidateFor(rule.style) : undefined;
      if (candidate) {
        out.candidates.push(candidate);
      }
      // Nested rules (CSS nesting) are style rules with rules of their own.
      if (rule.cssRules?.length) {
        collectFromRules(rule.cssRules, html, out, seen, matches);
      }
    } else if (rule instanceof CSSImportRule) {
      // Null while the imported sheet is still loading, or when it failed to load.
      if (rule.styleSheet) {
        collectFromSheet(rule.styleSheet, html, out, seen);
      }
    } else if ('cssRules' in rule) {
      collectFromRules((rule as CSSGroupingRule).cssRules, html, out, seen, inRootRule);
    } else if ('style' in rule && inRootRule) {
      // Declarations after or inside a nested rule, as in `html { @media (…) {
      // font-size: 18px } }`: a CSSNestedDeclarations rule, with no selector of its own.
      const candidate = candidateFor((rule as CSSStyleRule).style);
      if (candidate) {
        out.candidates.push({ ...candidate, restyle: rule.parentStyleSheet });
      }
    }
  }
}

function collectCandidates(doc: Document, ownSheet: CSSStyleSheet | null): Collected {
  const html = doc.documentElement;
  const out: Collected = { candidates: [], unreadable: false };
  const inline = candidateFor(html.style);
  if (inline) {
    out.candidates.push(inline);
  }
  const seen = new Set<CSSStyleSheet>();
  if (ownSheet) {
    seen.add(ownSheet);
  }
  // Sheets made in script (`new CSSStyleSheet()`) are not in `styleSheets`.
  for (const sheet of [...doc.styleSheets, ...(doc.adoptedStyleSheets ?? [])]) {
    collectFromSheet(sheet, html, out, seen);
  }
  return out;
}

const isRevertLayer = ({ style, property }: Candidate): boolean =>
  style.getPropertyValue(property).trim().toLowerCase() === 'revert-layer';

/** Whether the candidate decides the root size: briefly setting it moves the root. */
function decidesRoot(doc: Document, candidate: Candidate, marker: number): boolean {
  const { style, property } = candidate;
  const oldValue = style.getPropertyValue('font-size');
  const oldPriority = style.getPropertyPriority('font-size');
  const oldText = style.cssText;
  try {
    style.setProperty('font-size', `${marker}px`, style.getPropertyPriority(property));
    restyle(candidate);
    return Math.abs(rootSize(doc) - marker) < SAME_SIZE;
  } finally {
    if (property === 'font-size') {
      style.setProperty('font-size', oldValue, oldPriority);
    } else {
      // Adding `font-size` after a shorthand overrides its size. The whole block goes
      // back as text, because removing the longhand would not restore the shorthand in
      // every browser.
      style.cssText = oldText;
    }
    restyle(candidate);
  }
}

function restyle({ restyle: sheet }: Candidate): void {
  if (sheet) {
    const disabled = sheet.disabled;
    sheet.disabled = !disabled;
    sheet.disabled = disabled;
  }
}

/** What the winning rule gives once the default size is `enlarged`. */
function winnerSize(doc: Document, winner: Candidate, enlarged: number): number {
  const value = winner.style.getPropertyValue(winner.property).trim();
  const ratio =
    winner.property === 'font-size' ? KEYWORD_RATIOS[value.toLowerCase()] : undefined;
  if (ratio !== undefined) {
    return enlarged * ratio;
  }
  // Inside the root, so that `var()` in the value finds the root's variables. Inline
  // `!important`, so that a page rule such as `div { font-size: 14px !important }` does
  // not win (as in measureDefaultSize).
  return measure(
    doc.documentElement,
    (probe) => {
      probe.style.setProperty('font-size', `${enlarged}px`, 'important');
      const child = doc.createElement('div');
      child.style.setProperty(winner.property, value, 'important');
      probe.appendChild(child);
    },
    (probe) => fontSizeOf(probe.firstElementChild as Element),
  );
}

/** True when the page currently shows monospace text smaller than other text. */
function hasSmallerMonospace(doc: Document): boolean {
  return measure(
    doc.body ?? doc.documentElement,
    (probe) => {
      for (const family of ['monospace', 'sans-serif']) {
        const span = doc.createElement('span');
        span.style.setProperty('font-family', family, 'important');
        probe.appendChild(span);
      }
    },
    (probe) => {
      const [mono, sans] = [...probe.children];
      return mono !== undefined && sans !== undefined
        ? fontSizeOf(mono) < fontSizeOf(sans) - SAME_SIZE
        : false;
    },
  );
}

/** {@link rootFontSignature}, with the addon's sheet already out of the way. */
function readSignature(doc: Document, own: CSSStyleSheet | null): string {
  const { candidates, unreadable } = collectCandidates(doc, own);
  const view = doc.defaultView;
  return JSON.stringify([
    // Which rules apply can change with the window while all else stays the same, as
    // at a breakpoint that switches between `100%` and `16px`: the size of the window
    // makes every resize a reason to measure again.
    [view?.innerWidth, view?.innerHeight],
    rootSize(doc),
    measureDefaultSize(doc),
    unreadable,
    candidates.map(({ style, property }) => [
      style.getPropertyValue(property),
      style.getPropertyPriority(property),
    ]),
  ]);
}

/**
 * Everything the root font size depends on, as text, read without changing the page.
 * While it stays the same there is no need to measure again.
 */
export function rootFontSignature(doc: Document): string {
  const own = getStyleElement(doc)?.sheet ?? null;
  const wasDisabled = own?.disabled ?? false;
  if (own) {
    own.disabled = true;
  }
  try {
    return readSignature(doc, own);
  } finally {
    if (own) {
      own.disabled = wasDisabled;
    }
  }
}

interface DesiredRoot {
  /** The browser's default font size in px. */
  defaultSize: number;
  /** The root size in px a real user would get, when there is one to set. */
  desired?: number;
  status: RootStatus;
}

/**
 * The root font size a real user would get with a larger browser text size, given the
 * page's own rules. Call with the addon's sheet disabled.
 */
function desiredRootSize(
  doc: Document,
  scale: number,
  ownSheet: CSSStyleSheet | null,
): DesiredRoot {
  const current = rootSize(doc);
  const defaultSize = measureDefaultSize(doc);
  if (!Number.isFinite(current) || !Number.isFinite(defaultSize) || defaultSize <= 0) {
    return { defaultSize, status: 'ok' };
  }
  const enlarged = defaultSize * scale;
  const { candidates, unreadable } = collectCandidates(doc, ownSheet);
  // A marker the root does not have already, or every candidate would seem to decide.
  const marker = Math.abs(current - MARKERS[0]) < 1 ? MARKERS[1] : MARKERS[0];
  // A `revert-layer` rule hands the root to a rule in a lower layer, which moves the
  // root as well: that one decides, or none does and the default applies.
  const winner = candidates.find(
    (candidate) => !isRevertLayer(candidate) && decidesRoot(doc, candidate, marker),
  );
  if (!winner) {
    // No readable rule decides the root size, so it follows the browser default and
    // scales with it. If a stylesheet we can't read explains a non-default size, say so.
    const unexplained = unreadable && Math.abs(current - defaultSize) > SAME_SIZE;
    return {
      defaultSize,
      desired: (current / defaultSize) * enlarged,
      status: unexplained ? 'unchecked' : 'ok',
    };
  }
  const desired = winnerSize(doc, winner, enlarged);
  if (!Number.isFinite(desired)) {
    return { defaultSize, status: 'ok' };
  }
  if (scale !== 1 && Math.abs(desired - current) < SAME_SIZE) {
    return { defaultSize, status: 'fixed' };
  }
  return { defaultSize, desired, status: 'ok' };
}

/**
 * The value to write for the root's `font-size`. A percentage when monospace text is
 * smaller than other text, as the browser's own setting keeps that difference.
 */
function rootCssValue(doc: Document, desired: number, defaultSize: number): string {
  return hasSmallerMonospace(doc)
    ? `${round((desired / defaultSize) * 100)}%`
    : `${round(desired)}px`;
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function getStyleElement(doc: Document): HTMLStyleElement | null {
  const element = doc.getElementById(STYLE_ID);
  return element instanceof HTMLStyleElement ? element : null;
}

export const hasStyleElement = (doc: Document): boolean => getStyleElement(doc) !== null;

export function removeStyleElement(doc: Document): void {
  doc.getElementById(STYLE_ID)?.remove();
}

function ensureStyleElement(doc: Document): CSSStyleSheet | null {
  let element = getStyleElement(doc);
  if (!element) {
    element = doc.createElement('style');
    element.id = STYLE_ID;
    element.textContent = COMMENT;
    doc.head.appendChild(element);
  }
  return element.sheet;
}

function addRule(
  sheet: CSSStyleSheet,
  selector: string,
  declarations: [string, string][],
) {
  const index = sheet.insertRule(`${selector} {}`, sheet.cssRules.length);
  const rule = sheet.cssRules[index] as CSSStyleRule;
  for (const [name, value] of declarations) {
    rule.style.setProperty(name, value, 'important');
  }
}

export interface Applied {
  /** What went wrong while measuring the root, if anything. The spacing is written. */
  error?: unknown;
  /**
   * {@link rootFontSignature} as it was while measuring, when the font size setting is
   * on: the watcher compares later ones with it.
   */
  signature?: string;
  status: RootStatus;
}

/**
 * Writes the addon's rules into its single <style> element, creating it if needed.
 * Returns the root font status for the popover.
 */
export function applySettings(doc: Document, resolved: ResolvedSettings): Applied {
  const sheet = ensureStyleElement(doc);
  if (!sheet) {
    return { status: 'ok' };
  }
  const { settings } = resolved;

  // Measure with our own rules out of the way, all within this one script run.
  sheet.disabled = true;
  while (sheet.cssRules.length > 0) {
    sheet.deleteRule(0);
  }
  const applied: Applied = { status: 'ok' };
  let written: number | undefined;
  try {
    if (settings.fontSize.on) {
      applied.signature = readSignature(doc, sheet);
      const scale = settings.fontSize.value / 100;
      const root = desiredRootSize(doc, scale, sheet);
      applied.status = root.status;
      // At 100% the browser's own size is the result: nothing to write.
      if (root.desired !== undefined && scale !== 1) {
        const value = rootCssValue(doc, root.desired, root.defaultSize);
        addRule(sheet, ROOT_SELECTOR, [['font-size', value]]);
        written = root.desired;
      }
    }
  } catch (error) {
    // The root stays as it is; the spacing rules below are still written.
    applied.error = error;
    applied.status = 'ok';
  } finally {
    sheet.disabled = false;
  }
  // The page can still win, for example with an inline `!important` on the root. Then
  // nothing was scaled, and the popover has to say so.
  if (written !== undefined && Math.abs(rootSize(doc) - written) > BLOCKED_DIFFERENCE) {
    applied.status = 'blocked';
  }

  for (const [selector, declarations] of spacingRules(settings)) {
    addRule(sheet, selector, declarations);
  }
  return applied;
}

/**
 * The text spacing rules for the settings that are on. The root font size is not here:
 * it needs measuring first.
 */
export function spacingRules(
  settings: ResolvedSettings['settings'],
): [selector: string, declarations: [string, string][]][] {
  const rules: [string, [string, string][]][] = [];
  const spacing: [string, string][] = [];
  if (settings.lineHeight.on) {
    spacing.push(['line-height', String(settings.lineHeight.value)]);
  }
  if (settings.letterSpacing.on) {
    spacing.push(['letter-spacing', `${settings.letterSpacing.value}em`]);
  }
  if (settings.wordSpacing.on) {
    spacing.push(['word-spacing', `${settings.wordSpacing.value}em`]);
  }
  if (spacing.length > 0) {
    rules.push(['*', spacing]);
  }
  if (settings.paragraphSpacing.on) {
    rules.push(['p', [['margin-bottom', `${settings.paragraphSpacing.value}em`]]]);
  }
  return rules;
}
