// Tests against the built Storybook in real browsers.
//
// The first is the reading side of the URL round trip. Storybook's `parseArgsParam` is
// not exported, so it opens the preview with the settings in the address and compares
// the global that arrives. The writing side is in test/url.test.ts.
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import type { Browser, Frame, Page } from 'playwright';
import { chromium, firefox, webkit } from 'playwright';
import { buildArgsParam } from 'storybook/internal/router';
import type { TextSettingsInput } from '../src/settings.ts';
import { sanitize } from '../src/settings.ts';
import type { StaticStorybook } from './static-storybook.ts';
import { startStaticStorybook, withBrowser } from './static-storybook.ts';

const STORY = 'text-settings-sample--untouched';

/** Every stored shape: booleans, whole numbers, decimals, a setting with one field. */
const sample: TextSettingsInput = {
  enabled: true,
  fontSize: { on: true, value: 250 },
  letterSpacing: { on: true, value: 0.12 },
  lineHeight: { on: false, value: 1.75 },
  paragraphSpacing: { on: true },
  wordSpacing: { value: 0.01 },
};

let storybook: StaticStorybook;
before(async () => {
  storybook = await startStaticStorybook();
});
after(() => storybook?.close());

for (const type of [chromium, firefox, webkit]) {
  test(`the global arrives in the preview as it was written (${type.name()})`, async () => {
    const param = buildArgsParam({}, { textSettings: sample });
    assert.ok(param, 'the global was dropped from the URL');
    await withBrowser(type, async (browser) => {
      const page = await browser.newPage();
      await page.goto(
        `${storybook.url}/iframe.html?id=${STORY}&viewMode=story&globals=${encodeURIComponent(param)}`,
      );
      await page.locator('#storybook-root > *').first().waitFor();
      const arrived = await page.evaluate(() => {
        const preview = (
          window as unknown as {
            // biome-ignore lint/style/useNamingConvention: Storybook's own global
            __STORYBOOK_PREVIEW__: {
              storyStoreValue: { userGlobals: { get(): Record<string, unknown> } };
            };
          }
        ).__STORYBOOK_PREVIEW__;
        return preview.storyStoreValue.userGlobals.get()['textSettings'];
      });
      assert.deepEqual(arrived, sample);
      assert.deepEqual(sanitize(arrived), sample);

      // And it is applied: 250% of the browser's 16px.
      await page.waitForFunction(
        () => getComputedStyle(document.documentElement).fontSize === '40px',
      );
    });
  });
}

// Every story's play function in the real preview. `npm run test:stories` runs them too,
// but through Vitest, where a decorator's effects run before `play`; in Storybook itself
// they run after it. A story has to pass both ways.
for (const type of [chromium, firefox, webkit]) {
  test(`every story passes in the built Storybook (${type.name()})`, async () => {
    const index = (await (await fetch(`${storybook.url}/index.json`)).json()) as {
      entries: Record<string, { id: string; type: string }>;
    };
    const ids = Object.values(index.entries)
      .filter((entry) => entry.type === 'story')
      .map((entry) => entry.id);
    assert.ok(ids.length > 0, 'no stories in the build');
    const failures: string[] = [];
    await withBrowser(type, async (browser) => {
      const page = await browser.newPage();
      // Listen from the moment Storybook creates its channel: a quick story is done
      // before a script added after loading would hear about it.
      await page.addInitScript(() => {
        type Channel = { on(event: string, listener: (payload: unknown) => void): void };
        const state = window as unknown as { __storyResult?: string };
        const settle = (result: string) => {
          state.__storyResult ??= result;
        };
        const fail = (what: string) => (payload: unknown) =>
          settle(`${what}: ${JSON.stringify(payload)?.slice(0, 400)}`);
        let channel: Channel | undefined;
        Object.defineProperty(window, '__STORYBOOK_ADDONS_CHANNEL__', {
          configurable: true,
          get: () => channel,
          set: (value: Channel) => {
            channel = value;
            // Storybook sends this only when rendering and `play` both succeeded.
            value.on('storyRendered', () => settle('ok'));
            value.on('playFunctionThrewException', fail('play failed'));
            value.on('unhandledErrorsWhilePlaying', fail('unhandled error'));
            value.on('storyThrewException', fail('story threw'));
            value.on('storyErrored', fail('story errored'));
            value.on('storyMissing', fail('story missing'));
          },
        });
      });
      for (const id of ids) {
        await page.goto(`${storybook.url}/iframe.html?id=${id}&viewMode=story`);
        const result = await page
          .waitForFunction(
            () => (window as unknown as { __storyResult?: string }).__storyResult,
            undefined,
            { timeout: 30_000 },
          )
          .then((handle) => handle.jsonValue())
          .catch(() => 'timed out');
        if (result !== 'ok') {
          failures.push(`${id}: ${result}`);
        }
      }
    });
    assert.deepEqual(failures, []);
  });
}

// --- The manager: toolbar button and popover in Storybook's own UI ---
//
// These depend on Storybook's UI as well as on the addon, so they stick to the main
// path. The popover on its own is tested in stories/Panel.stories.tsx.

async function openManager(
  browser: Browser,
  story: string,
  viewport = { height: 900, width: 1200 },
): Promise<Page> {
  const page = await browser.newPage({ viewport });
  await page.goto(`${storybook.url}/?path=/story/${story}`);
  await page
    .frameLocator('#storybook-preview-iframe')
    .locator('#storybook-root > *')
    .first()
    .waitFor();
  return page;
}

function preview(page: Page): Frame {
  const frame = page.frame({ name: 'storybook-preview-iframe' });
  assert.ok(frame, 'no preview iframe');
  return frame;
}

/** Waits until focus is on the toolbar button, which happens a moment after closing. */
const focusOnButton = (page: Page, name: RegExp) =>
  page.waitForFunction(
    (source) =>
      new RegExp(source).test(document.activeElement?.getAttribute('aria-label') ?? ''),
    name.source,
    { timeout: 5000 },
  );

const TOOL = /^Text settings/;
const rootSize = (page: Page, px: number) =>
  preview(page).waitForFunction(
    (expected) =>
      Math.abs(
        Number.parseFloat(getComputedStyle(document.documentElement).fontSize) - expected,
      ) < 0.1,
    px,
    { timeout: 5000 },
  );

for (const type of [chromium, firefox, webkit]) {
  test(`the toolbar and popover work in the manager (${type.name()})`, async () => {
    await withBrowser(type, async (browser) => {
      const page = await openManager(browser, 'text-settings-sample--untouched');
      const button = page.getByRole('button', { name: TOOL });
      assert.equal(await button.getAttribute('aria-label'), 'Text settings');
      await rootSize(page, 16);

      // A switch and a value in the popover reach the story, the button and the address.
      await button.click();
      await page.getByRole('checkbox', { name: 'Font size' }).click();
      await rootSize(page, 32);
      await page
        .getByRole('button', { exact: true, name: 'Text settings (active)' })
        .waitFor();
      await page.waitForURL(/textSettings\.fontSize\.on:!true/);
      await page.getByRole('textbox', { name: 'Font size in percent' }).fill('300');
      await rootSize(page, 48);
      await page.waitForURL(/textSettings\.fontSize\.value:300/);

      // A root rule that arrives later is measured, and the popover says what it found.
      await preview(page).evaluate(() => {
        const style = document.createElement('style');
        style.id = 'late-root-rule';
        style.textContent = 'html { font-size: 16px; }';
        document.head.append(style);
      });
      await rootSize(page, 16);
      await page.getByText(/The root font size is fixed/).waitFor();
      await preview(page).evaluate(() =>
        document.getElementById('late-root-rule')?.remove(),
      );
      await rootSize(page, 48);
      await page.getByText(/The root font size is fixed/).waitFor({ state: 'detached' });

      // Escape closes the popover and gives focus back to the button.
      await page.keyboard.press('Escape');
      await page.getByRole('checkbox', { name: 'Font size' }).waitFor({
        state: 'detached',
      });
      await focusOnButton(page, TOOL);

      // Reset and undo go through Storybook's globals.
      await button.click();
      await page.getByRole('button', { name: 'Reset to defaults' }).click();
      await rootSize(page, 16);
      await page.getByRole('button', { name: 'Undo reset' }).click();
      await rootSize(page, 48);
      await page.close();

      // `disable: true` hides the button.
      const disabled = await openManager(browser, 'text-settings-sample--disabled');
      assert.equal(await disabled.getByRole('button', { name: TOOL }).count(), 0);
    });
  });
}

// Found 2026-11-23, comparing with storybook-addon-image-resolution's watcher: only
// `<head>` was watched, and a new stylesheet was measured 150 ms after it was added,
// not when it had loaded.
for (const type of [chromium, firefox, webkit]) {
  test(`root rules in the body and in slow stylesheets are measured (${type.name()})`, async () => {
    const param = buildArgsParam({}, { textSettings: { fontSize: { on: true } } });
    await withBrowser(type, async (browser) => {
      const page = await browser.newPage();
      await page.goto(
        `${storybook.url}/iframe.html?id=${STORY}&viewMode=story&globals=${encodeURIComponent(param ?? '')}`,
      );
      const size = (px: number) =>
        page.waitForFunction(
          (expected) =>
            Math.abs(
              Number.parseFloat(getComputedStyle(document.documentElement).fontSize) -
                expected,
            ) < 0.1,
          px,
          { timeout: 5000 },
        );
      await size(32);
      // The decorator measures once more after the story has rendered: let that pass.
      await page.waitForTimeout(500);

      // A `<style>` in the body, as a story can render one.
      await page.evaluate(() => {
        const style = document.createElement('style');
        style.id = 'body-root-rule';
        style.textContent = 'html { font-size: 16px; }';
        document.body.append(style);
      });
      await size(16);
      await page.evaluate(() => document.getElementById('body-root-rule')?.remove());
      await size(32);

      // A stylesheet that takes longer to load than the wait before measuring.
      await page.evaluate(() => {
        const link = document.createElement('link');
        link.id = 'slow-root-rule';
        link.rel = 'stylesheet';
        link.href = 'root-20px.css?delay=800';
        document.head.append(link);
      });
      await size(20);
      await page.evaluate(() => document.getElementById('slow-root-rule')?.remove());
      await size(32);

      // A `<style>` whose `@import` takes longer to load than the wait.
      await page.evaluate(() => {
        const style = document.createElement('style');
        style.id = 'slow-import';
        style.textContent = '@import url("root-20px.css?delay=800&import");';
        document.head.append(style);
      });
      await size(20);
      await page.evaluate(() => document.getElementById('slow-import')?.remove());
      await size(32);

      // An attribute of <html> that a root rule depends on.
      await page.evaluate(() => {
        const style = document.createElement('style');
        style.textContent = 'html[data-fixed] { font-size: 16px; }';
        document.head.append(style);
      });
      await page.waitForTimeout(300);
      await size(32);
      await page.evaluate(() => document.documentElement.setAttribute('data-fixed', ''));
      await size(16);
      await page.evaluate(() => document.documentElement.removeAttribute('data-fixed'));
      await size(32);
    });
  });
}

// Found 2026-11-23: past a breakpoint that fixes the root, the root size without the
// addon and the rules' values stay the same, so the addon did not measure again and
// kept scaling a root that the real setting would leave alone.
for (const type of [chromium, firefox, webkit]) {
  test(`a breakpoint that fixes the root is measured on resize (${type.name()})`, async () => {
    const param = buildArgsParam({}, { textSettings: { fontSize: { on: true } } });
    await withBrowser(type, async (browser) => {
      const page = await browser.newPage({ viewport: { height: 600, width: 700 } });
      await page.goto(
        `${storybook.url}/iframe.html?id=${STORY}&viewMode=story&globals=${encodeURIComponent(param ?? '')}`,
      );
      const size = (px: number) =>
        page.waitForFunction(
          (expected) =>
            Math.abs(
              Number.parseFloat(getComputedStyle(document.documentElement).fontSize) -
                expected,
            ) < 0.1,
          px,
          { timeout: 5000 },
        );
      await size(32);
      await page.evaluate(() => {
        const style = document.createElement('style');
        style.textContent =
          'html { font-size: 100%; } @media (min-width: 800px) { html { font-size: 16px; } }';
        document.head.append(style);
      });
      await page.waitForTimeout(500);
      await size(32);
      await page.setViewportSize({ height: 600, width: 900 });
      await size(16);
      await page.setViewportSize({ height: 600, width: 700 });
      await size(32);
    });
  });
}

// Found 2026-11-23: Chromium clamps the computed font size to the user's minimum font
// size, so a marker below it never showed on the root and a fixed root looked like one
// that follows the default. Chromium only: Firefox applies its minimum when painting,
// not to the computed size, and WebKit's preference can't be set from Playwright.
test('a minimum font size does not hide a fixed root (chromium)', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'min-font-'));
  try {
    await mkdir(join(dir, 'Default'));
    await writeFile(
      join(dir, 'Default', 'Preferences'),
      // biome-ignore lint/style/useNamingConvention: Chromium's preference name
      JSON.stringify({ webkit: { webprefs: { minimum_font_size: 24 } } }),
    );
    // The headless shell has no preferences: the full Chromium reads them.
    const context = await chromium.launchPersistentContext(dir, { channel: 'chromium' });
    try {
      const page = context.pages()[0] ?? (await context.newPage());
      await page.goto(`${storybook.url}/iframe.html?id=text-settings-sample--fixed-root`);
      await page.locator('#storybook-root > *').first().waitFor();
      // The preference is in effect: a smaller size is clamped.
      assert.equal(
        await page.evaluate(() => {
          const probe = document.createElement('div');
          probe.style.fontSize = '10px';
          document.body.append(probe);
          const size = getComputedStyle(probe).fontSize;
          probe.remove();
          return size;
        }),
        '24px',
      );
      await page.waitForTimeout(500);
      // The fixed 16px root, clamped to the minimum, and not scaled by the addon.
      assert.deepEqual(
        await page.evaluate(() => [
          getComputedStyle(document.documentElement).fontSize,
          (document.getElementById('storybook-addon-text-settings') as HTMLStyleElement)
            .sheet?.cssRules.length,
        ]),
        ['24px', 0],
      );
    } finally {
      await context.close();
    }
  } finally {
    await rm(dir, { force: true, recursive: true });
  }
});

// Found 2026-11-23: Storybook runs `beforeEach` again on every change of the globals, and
// the decorator's effect removed the style element and measured once more, so one
// keystroke measured three times. A change of the settings now measures once.
for (const type of [chromium, firefox, webkit]) {
  test(`a change of the settings measures once (${type.name()})`, async () => {
    const param = buildArgsParam({}, { textSettings: { fontSize: { on: true } } });
    await withBrowser(type, async (browser) => {
      const page = await browser.newPage();
      // Count how often the addon's sheet is switched off: once for every measurement
      // and every look at what the root size depends on.
      await page.addInitScript(() => {
        const counts = { disabled: 0 };
        (window as unknown as { __counts: typeof counts }).__counts = counts;
        const descriptor = Object.getOwnPropertyDescriptor(
          StyleSheet.prototype,
          'disabled',
        ) as PropertyDescriptor;
        Object.defineProperty(StyleSheet.prototype, 'disabled', {
          ...descriptor,
          set(this: StyleSheet, value: boolean) {
            const owner = this.ownerNode as Element | null;
            if (value && owner?.id === 'storybook-addon-text-settings') {
              counts.disabled++;
            }
            descriptor.set?.call(this, value);
          },
        });
      });
      await page.goto(
        `${storybook.url}/iframe.html?id=${STORY}&viewMode=story&globals=${encodeURIComponent(param ?? '')}`,
      );
      const size = (px: number) =>
        page.waitForFunction(
          (expected) =>
            Math.abs(
              Number.parseFloat(getComputedStyle(document.documentElement).fontSize) -
                expected,
            ) < 0.1,
          px,
          { timeout: 5000 },
        );
      await size(32);
      await page.waitForTimeout(500);
      await page.evaluate(() => {
        const state = window as unknown as {
          __counts: { disabled: number; removed: number; status: number };
          // biome-ignore lint/style/useNamingConvention: Storybook's own globals
          __STORYBOOK_ADDONS_CHANNEL__: { on(event: string, listener: () => void): void };
          // biome-ignore lint/style/useNamingConvention: Storybook's own globals
          __STORYBOOK_PREVIEW__: {
            onUpdateGlobals(update: { globals: Record<string, unknown> }): Promise<void>;
          };
        };
        const counts = state.__counts;
        counts.disabled = 0;
        counts.removed = 0;
        counts.status = 0;
        state.__STORYBOOK_ADDONS_CHANNEL__.on(
          'storybook-addon-text-settings/status',
          () => {
            counts.status++;
          },
        );
        new MutationObserver((records) => {
          for (const record of records) {
            for (const node of record.removedNodes) {
              if ((node as Element).id === 'storybook-addon-text-settings') {
                counts.removed++;
              }
            }
          }
        }).observe(document.head, { childList: true });
        state.__STORYBOOK_PREVIEW__.onUpdateGlobals({
          globals: { textSettings: { fontSize: { on: true, value: 150 } } },
        });
      });
      await size(24);
      await page.waitForTimeout(600);
      const counts = await page.evaluate(
        () => (window as unknown as { __counts: Record<string, number> }).__counts,
      );
      assert.deepEqual(counts, { disabled: 1, removed: 0, status: 1 });
    });
  });
}

// A narrow, short window, as on a phone or at high browser zoom.
const NARROW = { height: 480, width: 320 };

for (const type of [chromium, firefox, webkit]) {
  test(`the popover fits a narrow window (${type.name()})`, async () => {
    await withBrowser(type, async (browser) => {
      const page = await openManager(browser, 'text-settings-sample--untouched', NARROW);
      await page.getByRole('button', { name: TOOL }).click();
      const panel = page
        .getByRole('heading', { level: 2, name: 'Text settings' })
        .locator('..');
      await panel.waitFor();
      const box = await panel.boundingBox();
      assert.ok(box, 'the popover has no box');
      const where = JSON.stringify(box);
      assert.ok(box.x >= 0 && box.x + box.width <= NARROW.width, `too wide: ${where}`);
      assert.ok(box.y >= 0 && box.y + box.height <= NARROW.height, `too tall: ${where}`);
      // The page itself did not grow a horizontal scrollbar.
      assert.equal(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
        true,
      );

      // What does not fit is reached by scrolling inside the popover: the last control
      // can be brought into view and used (once there is something to reset).
      await page.getByRole('checkbox', { name: 'Line height' }).click();
      const reset = page.getByRole('button', { name: 'Reset to defaults' });
      await reset.scrollIntoViewIfNeeded();
      const resetBox = await reset.boundingBox();
      assert.ok(resetBox, 'the reset button has no box');
      assert.ok(
        resetBox.x >= 0 &&
          resetBox.x + resetBox.width <= NARROW.width &&
          resetBox.y >= 0 &&
          resetBox.y + resetBox.height <= NARROW.height,
        `the reset button is outside the window: ${JSON.stringify(resetBox)}`,
      );
      await reset.click();
    });
  });
}

for (const type of [chromium, firefox, webkit]) {
  test(`changes made before the preview answers are all kept (${type.name()})`, async () => {
    await withBrowser(type, async (browser) => {
      const page = await openManager(browser, 'text-settings-sample--untouched');
      await page.getByRole('button', { name: TOOL }).click();
      await page.getByRole('checkbox', { name: 'Line height' }).waitFor();
      // Two changes in one go: the second starts before the first has come back from
      // the preview.
      await page.evaluate(() => {
        for (const label of document.querySelectorAll('label')) {
          if (['Line height', 'Letter spacing'].includes(label.textContent ?? '')) {
            label.querySelector('input')?.click();
          }
        }
      });
      // Both at once, not one after the other.
      await page.waitForURL(/^(?=.*lineHeight\.on:!true)(?=.*letterSpacing\.on:!true)/, {
        timeout: 5000,
      });
    });
  });
}

// Found 2026-11-23: the fields showed the rendered globals, so the echo of "15" coming
// back from the preview set the field back to "15" while the user was typing "150".
for (const type of [chromium, firefox, webkit]) {
  test(`typing is not undone by earlier values coming back (${type.name()})`, async () => {
    await withBrowser(type, async (browser) => {
      const page = await openManager(browser, 'text-settings-sample--untouched');
      await page.getByRole('button', { name: TOOL }).click();
      await page.getByRole('checkbox', { name: 'Font size' }).click();
      await rootSize(page, 32);
      const field = page.getByRole('textbox', { name: 'Font size in percent' });
      await field.selectText();
      // Every value the field shows, frame by frame.
      await field.evaluate((input: HTMLInputElement) => {
        const seen: string[] = [];
        (window as unknown as { __seen: string[] }).__seen = seen;
        const look = () => {
          if (seen.at(-1) !== input.value) {
            seen.push(input.value);
          }
          requestAnimationFrame(look);
        };
        look();
      });
      for (const key of '150') {
        await page.keyboard.type(key);
        await page.waitForTimeout(5);
      }
      await rootSize(page, 24);
      await page.waitForTimeout(500);
      const seen = await page.evaluate(
        () => (window as unknown as { __seen: string[] }).__seen,
      );
      // Once the text is "150", nothing takes it back (a frame may miss "1" or "15").
      assert.deepEqual(seen.slice(seen.indexOf('150')), ['150']);
    });
  });
}

for (const type of [chromium, firefox, webkit]) {
  test(`two quick toggles are not lost (${type.name()})`, async () => {
    await withBrowser(type, async (browser) => {
      const page = await openManager(browser, 'text-settings-sample--untouched');
      await page.getByRole('button', { name: TOOL }).click();
      for (const [role, name, start] of [
        ['checkbox', 'Font size', false],
        ['switch', 'Apply text settings', true],
      ] as const) {
        const toggle = page.getByRole(role, { exact: true, name });
        assert.equal(await toggle.isChecked(), start);
        // Both clicks before the first write can come back from the preview: the
        // second must undo the first, not repeat it.
        await toggle.evaluate((control: HTMLElement) => {
          control.click();
          control.click();
        });
        await page.waitForTimeout(1000);
        assert.equal(await toggle.isChecked(), start, name);
      }
    });
  });
}

for (const type of [chromium, firefox, webkit]) {
  test(`the button waits for the preview (${type.name()})`, async () => {
    await withBrowser(type, async (browser) => {
      // Hold the preview back, so that the manager is ready long before it. A change
      // made then would go nowhere, so the button must not be there yet.
      const page = await browser.newPage();
      const { promise: held, resolve: release } = Promise.withResolvers<void>();
      await page.route('**/iframe.html*', async (route) => {
        await held;
        await route.continue();
      });
      await page.goto(`${storybook.url}/?path=/story/${STORY}`);
      // Storybook's own tool is there, so the addon's would be too, if it did not wait.
      await page.getByRole('button', { name: 'Reload story' }).waitFor();
      assert.equal(await page.getByRole('button', { name: TOOL }).count(), 0);

      release();
      await page.getByRole('button', { name: TOOL }).click();
      await page.getByRole('checkbox', { name: 'Font size' }).click();
      await rootSize(page, 32);
    });
  });
}
