// Accessibility of the addon's popover in the built Storybook, in Chromium, Firefox and
// WebKit: axe (WCAG 2.0, 2.1 and 2.2, A and AA) in both themes, with every kind of
// message the popover can show, and a keyboard-only walk through it.
//
// Two things keep axe from checking the popover's text contrast at all, so the scans
// change the manager page first (checked with axe-core 4.14.0 and Storybook 10.6.7):
// - Storybook gives `<html>` `overflow: hidden` and no height (the body is fixed), and
//   axe takes everything inside a zero-height `overflow: hidden` ancestor as hidden.
//   Only the popover's own box escapes, being absolutely positioned. `<html>` gets the
//   full height.
// - The light popover is Storybook's own translucent surface, and axe cannot judge
//   text over the preview iframe behind it. The iframe is hidden, so the manager's
//   background stands in for the story; the real contrast still depends on the story.
// Colour contrast results axe could not decide count as failures, so that this cannot
// go unnoticed again. Only texts axe cannot judge (a character or two, or symbols only)
// stay unchecked.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import AxeBuilder from '@axe-core/playwright';
import type { Page } from 'playwright';
import { chromium, firefox, webkit } from 'playwright';
import type { StaticStorybook } from './static-storybook.ts';
import { startStaticStorybook, withBrowser } from './static-storybook.ts';

const POPOVER = '[role="dialog"][aria-label="Text settings"]';
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
/** axe's reasons for texts it cannot judge: too short, or symbols only. */
const UNJUDGEABLE: unknown[] = ['shortTextContent', 'nonBmp'];

let storybook: StaticStorybook;
before(async () => {
  storybook = await startStaticStorybook();
});
after(() => storybook?.close());

/** Opens a story in the manager with the popover open. */
async function openPopover(page: Page, story: string): Promise<void> {
  await page.goto(`${storybook.url}/?path=/story/text-settings-sample--${story}`);
  await page.getByRole('button', { name: /^Text settings/ }).click();
  await page.locator(POPOVER).waitFor();
  await page.addStyleTag({
    content: 'html { height: 100%; } #storybook-preview-iframe { visibility: hidden; }',
  });
}

/**
 * Accepted limitation (stock Storybook UI, as in storybook-addon-image-resolution): in
 * the light theme, Storybook 10.6.7's pressed ToggleButton (`role="switch"`,
 * `aria-checked="true"`) has #006deb text on a light blue background, 4.2 to 4.4:1.
 * This exact violation is allowed; anything else fails.
 */
const stockPressedToggle = (id: string, html: string): boolean =>
  id === 'color-contrast' &&
  html.includes('role="switch"') &&
  html.includes('aria-checked="true"');

/**
 * axe violations inside the popover, and colour contrast it could not decide, as
 * readable lines.
 */
async function violations(page: Page): Promise<string[]> {
  const results = await new AxeBuilder({ page })
    .include(POPOVER)
    .withTags(TAGS)
    .analyze();
  const undecided = results.incomplete
    .filter((result) => result.id === 'color-contrast')
    .map((result) => ({
      ...result,
      nodes: result.nodes.filter(
        (node) => !UNJUDGEABLE.includes(node.any[0]?.data?.messageKey),
      ),
    }));
  return [...results.violations, ...undecided].flatMap((result) =>
    result.nodes
      .filter((node) => !stockPressedToggle(result.id, node.html))
      .map(
        (node) =>
          `${result.id}: ${node.target.join(' ')} — ${node.failureSummary ?? node.any[0]?.message ?? ''}`,
      ),
  );
}

/**
 * Elements in the addon's part of the popover that paint a background of their own.
 * The popover's surface is Storybook's; only its stock form fields and buttons bring
 * their own.
 */
const ownBackgrounds = (page: Page) =>
  page.locator(`${POPOVER} div:has(> h2)`).evaluate((content) =>
    [content, ...content.querySelectorAll('*')]
      .filter((element) => !element.matches('button, input, select, textarea'))
      .filter(
        (element) => getComputedStyle(element).backgroundColor !== 'rgba(0, 0, 0, 0)',
      )
      .map((element) => `${element.tagName}: ${element.textContent?.slice(0, 40)}`),
  );

/** The accessible-ish name of the focused element in the manager. */
const focused = (page: Page) =>
  page.evaluate(() => {
    const element = document.activeElement as HTMLElement | null;
    if (!element) {
      return '';
    }
    const label =
      element.getAttribute('aria-label') ??
      (element as HTMLInputElement).labels?.[0]?.textContent ??
      element.textContent ??
      '';
    return label.replace(/\s+/g, ' ').trim();
  });

async function tabOrder(page: Page, count: number): Promise<string[]> {
  const names: string[] = [];
  for (let step = 0; step < count; step += 1) {
    await page.keyboard.press('Tab');
    names.push(await focused(page));
  }
  return names;
}

for (const type of [chromium, firefox, webkit]) {
  for (const colorScheme of ['light', 'dark'] as const) {
    test(`axe finds nothing and no own backgrounds in the popover (${type.name()}, ${colorScheme})`, async () => {
      await withBrowser(type, async (browser) => {
        // AxeBuilder needs a page from an explicit context.
        // Tall enough that the popover never scrolls: content scrolled partly out of
        // view counts as obscured for axe.
        const context = await browser.newContext({
          colorScheme,
          viewport: { height: 1400, width: 1280 },
        });
        const page = await context.newPage();

        // A setting on with a value below the WCAG test value (the hint), and one with
        // a value that is not a number (the error).
        await openPopover(page, 'untouched');
        await page.getByRole('checkbox', { name: 'Line height' }).click();
        await page
          .getByRole('textbox', { name: 'Line height as a multiple of the font size' })
          .fill('1.2');
        await page.getByText(/Below the WCAG test value/).waitFor();
        await page.getByRole('textbox', { name: 'Font size in percent' }).fill('abc');
        // The error shows once the field is left.
        await page.keyboard.press('Tab');
        await page.getByRole('alert').waitFor();
        assert.deepEqual(await violations(page), []);
        assert.deepEqual(await ownBackgrounds(page), []);

        // After a reset: the Undo button.
        await page.getByRole('button', { name: 'Reset to defaults' }).click();
        await page.getByRole('button', { name: 'Undo reset' }).waitFor();
        assert.deepEqual(await violations(page), []);

        // A fixed root font size: the notice.
        await openPopover(page, 'fixed-root');
        await page.getByText(/The root font size is fixed/).waitFor({ timeout: 15_000 });
        assert.deepEqual(await violations(page), []);
        assert.deepEqual(await ownBackgrounds(page), []);

        // The master switch off: every row disabled.
        await page.getByRole('switch', { name: 'Apply text settings' }).click();
        await page
          .getByRole('checkbox', { name: 'Font size' })
          .and(page.locator(':disabled'))
          .waitFor();
        assert.deepEqual(await violations(page), []);
      });
    });
  }
}

for (const type of [chromium, firefox, webkit]) {
  test(`the popover works by keyboard alone (${type.name()})`, async () => {
    await withBrowser(type, async (browser) => {
      const page = await browser.newPage();
      await page.goto(`${storybook.url}/?path=/story/text-settings-sample--untouched`);
      const tool = page.getByRole('button', { name: /^Text settings/ });
      await tool.focus();
      await page.keyboard.press('Enter');
      await page.locator(POPOVER).waitFor();

      // The switches and fields in reading order.
      assert.deepEqual(await tabOrder(page, 4), [
        'Apply text settings',
        'Font size',
        'Font size in percent',
        'Line height',
      ]);

      // Space on a setting's checkbox turns it on.
      const toggle = page.getByRole('checkbox', { exact: true, name: 'Font size' });
      await toggle.focus();
      await page.keyboard.press('Space');
      await page.waitForFunction(
        () =>
          document.activeElement instanceof HTMLInputElement &&
          document.activeElement.type === 'checkbox' &&
          document.activeElement.checked,
      );

      // Reset and undo by keyboard keep focus inside the popover.
      await page.getByRole('button', { name: 'Reset to defaults' }).focus();
      await page.keyboard.press('Enter');
      await page.getByRole('button', { name: 'Undo reset' }).focus();
      await page.keyboard.press('Enter');
      await page.waitForFunction(
        () => document.activeElement?.textContent === 'Reset to defaults',
      );

      // Escape closes and returns focus to the toolbar button.
      await page.keyboard.press('Escape');
      await page.waitForFunction(() =>
        document.activeElement?.getAttribute('aria-label')?.startsWith('Text settings'),
      );
      assert.equal(await page.locator(POPOVER).count(), 0);
    });
  });
}
