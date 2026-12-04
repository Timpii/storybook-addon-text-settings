import type { Meta, StoryObj } from '@storybook/react-vite';
import React from 'react';
import { addons, useEffect } from 'storybook/preview-api';
import { expect, waitFor } from 'storybook/test';
import { STATUS_EVENT, STYLE_ID } from '../src/constants.ts';

const Sample = () => (
  <article style={{ fontFamily: 'sans-serif', maxWidth: 420 }}>
    <h2>Opening hours</h2>
    <p>
      The library is open every day. Please keep voices down in the reading room and
      return borrowed books on time.
    </p>
    <p>
      Use <code>npm install</code> to get started.
    </p>
    <button type="button">Reserve a seat</button>
  </article>
);

const meta = {
  component: Sample,
  title: 'Text settings/Sample',
} satisfies Meta<typeof Sample>;

export default meta;
type Story = StoryObj<typeof meta>;

const styleElement = () => document.getElementById(STYLE_ID);
const rootSize = () =>
  Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
const rules = () =>
  Array.from((styleElement() as HTMLStyleElement | null)?.sheet?.cssRules ?? []).map(
    (rule) => rule.cssText,
  );

/** Everything off by default: the addon changes nothing. */
export const Untouched: Story = {
  play: async () => {
    await expect(styleElement()).toBeNull();
  },
};

/** Settings on through story defaults (the user can still change them in the toolbar). */
export const TextSpacing: Story = {
  parameters: {
    textSettings: {
      defaults: {
        letterSpacing: { on: true },
        lineHeight: { on: true },
        paragraphSpacing: { on: true },
        wordSpacing: { on: true },
      },
    },
  },
  play: async ({ canvasElement }) => {
    await waitFor(() => expect(styleElement()).not.toBeNull());
    const style = getComputedStyle(canvasElement.querySelector('p') as HTMLElement);
    const em = Number.parseFloat(style.fontSize);
    const px = (value: string) => Number.parseFloat(value);
    await expect(px(style.lineHeight)).toBeCloseTo(1.5 * em, 2);
    await expect(px(style.letterSpacing)).toBeCloseTo(0.12 * em, 2);
    await expect(px(style.wordSpacing)).toBeCloseTo(0.16 * em, 2);
    await expect(px(style.marginBottom)).toBeCloseTo(2 * em, 2);
  },
};

/** Font size at 200% with the browser default root. */
export const FontSize: Story = {
  parameters: { textSettings: { defaults: { fontSize: { on: true } } } },
  play: async () => {
    await waitFor(() => expect(rootSize()).toBeCloseTo(32, 1));
    await expect(rules().length).toBe(1);
  },
};

/**
 * Stories that change the root font size need that in place before the addon's first
 * measurement, which runs before `play`. A loader runs earlier than that; the decorator
 * undoes it again when the story is torn down. `setup` returns its own cleanup.
 */
let cleanupRoot: (() => void) | undefined;
const withRoot = (setup: () => (() => void) | Promise<() => void>) => ({
  decorators: [
    (Story: () => React.ReactElement) => {
      useEffect(
        () => () => {
          cleanupRoot?.();
          cleanupRoot = undefined;
        },
        [],
      );
      return <Story />;
    },
  ],
  loaders: [
    async () => {
      cleanupRoot?.();
      cleanupRoot = await setup();
    },
  ],
});

const addStyle = (css: string) => {
  const el = document.createElement('style');
  el.textContent = css;
  document.head.appendChild(el);
  return el;
};

const withRootRule = (css: string) =>
  withRoot(() => {
    const el = addStyle(css);
    return () => el.remove();
  });

/** The root size is fixed in px: the addon does not scale it. */
export const FixedRoot: Story = {
  parameters: { textSettings: { defaults: { fontSize: { on: true } } } },
  ...withRootRule('html { font-size: 16px; }'),
  play: async () => {
    await waitFor(() => expect(styleElement()).not.toBeNull());
    await expect(rules()).toEqual([]);
    await expect(rootSize()).toBe(16);
  },
};

/** A relative root (62.5%): 200% gives 20px, like a real 32px default. */
export const RelativeRoot: Story = {
  parameters: { textSettings: { defaults: { fontSize: { on: true } } } },
  ...withRootRule('html { font-size: 62.5%; }'),
  play: async () => {
    await waitFor(() => expect(rootSize()).toBeCloseTo(20, 1));
  },
};

/** What the addon last told the popover about the root font size. */
let lastStatus: string | undefined;
/** How often it was told: once for every measurement. */
let statusCount = 0;
const watchStatus = () => {
  lastStatus = undefined;
  statusCount = 0;
  const listener = (payload: { rootFont: string }) => {
    lastStatus = payload.rootFont;
    statusCount++;
  };
  addons.getChannel().on(STATUS_EVENT, listener);
  return () => addons.getChannel().off(STATUS_EVENT, listener);
};

/** A fixed root size in a stylesheet that is pulled in with `@import`. */
export const FixedRootInImport: Story = {
  parameters: { textSettings: { defaults: { fontSize: { on: true } } } },
  ...withRoot(async () => {
    const stopWatching = watchStatus();
    const url = URL.createObjectURL(
      new Blob(['html { font-size: 16px; }'], { type: 'text/css' }),
    );
    const el = addStyle(`@import url("${url}");`);
    // The imported sheet loads asynchronously.
    await waitFor(() => {
      if (!(el.sheet?.cssRules[0] as CSSImportRule | undefined)?.styleSheet) {
        throw new Error('not loaded yet');
      }
    });
    return () => {
      stopWatching();
      el.remove();
      URL.revokeObjectURL(url);
    };
  }),
  play: async () => {
    await waitFor(() => expect(lastStatus).toBe('fixed'));
    await expect(rules()).toEqual([]);
    await expect(rootSize()).toBe(16);
  },
};

/** A fixed root size in a stylesheet made in script (`adoptedStyleSheets`). */
export const FixedRootInAdoptedSheet: Story = {
  parameters: { textSettings: { defaults: { fontSize: { on: true } } } },
  ...withRoot(() => {
    const stopWatching = watchStatus();
    const sheet = new CSSStyleSheet();
    sheet.replaceSync('html { font-size: 16px; }');
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    return () => {
      stopWatching();
      document.adoptedStyleSheets = document.adoptedStyleSheets.filter(
        (other) => other !== sheet,
      );
    };
  }),
  play: async () => {
    await waitFor(() => expect(lastStatus).toBe('fixed'));
    await expect(rules()).toEqual([]);
    await expect(rootSize()).toBe(16);
  },
};

const SHORTHAND = 'html { --root-font: 16px/1.5 sans-serif; font: var(--root-font); }';

/**
 * A fixed root size from a `font` shorthand with a variable. The browser can't split
 * such a shorthand, so `font-size` reads as empty in the rule.
 */
export const FixedRootInFontShorthandVariable: Story = {
  parameters: { textSettings: { defaults: { fontSize: { on: true } } } },
  ...withRoot(() => {
    const stopWatching = watchStatus();
    const el = addStyle(SHORTHAND);
    return () => {
      stopWatching();
      el.remove();
    };
  }),
  play: async () => {
    await waitFor(() => expect(lastStatus).toBe('fixed'));
    await expect(rules()).toEqual([]);
    await expect(rootSize()).toBe(16);
    // Measuring left the page's own rule as it was.
    const own = Array.from(document.styleSheets).find(
      (sheet) => (sheet.ownerNode as HTMLElement | null)?.textContent === SHORTHAND,
    );
    await expect(own?.cssRules[0]?.cssText).toContain('var(--root-font)');
    await expect(getComputedStyle(document.documentElement).lineHeight).toBe('24px');
  },
};

/**
 * `initial` is the browser's default size (`medium`), so it grows with the setting. It
 * used to be measured on a child element, where it gives the unscaled default.
 */
export const InitialRoot: Story = {
  parameters: { textSettings: { defaults: { fontSize: { on: true } } } },
  ...withRoot(() => {
    const stopWatching = watchStatus();
    const el = addStyle('html { font-size: initial; }');
    return () => {
      stopWatching();
      el.remove();
    };
  }),
  play: async () => {
    await waitFor(() => expect(rootSize()).toBeCloseTo(32, 1));
    await expect(lastStatus).toBe('ok');
  },
};

/** `revert-layer` hands the root to a rule in a lower layer, here a fixed one. */
export const RevertLayerRoot: Story = {
  parameters: { textSettings: { defaults: { fontSize: { on: true } } } },
  ...withRoot(() => {
    const stopWatching = watchStatus();
    const el = addStyle(
      'html { font-size: revert-layer; } @layer base { html { font-size: 16px; } }',
    );
    return () => {
      stopWatching();
      el.remove();
    };
  }),
  play: async () => {
    await waitFor(() => expect(lastStatus).toBe('fixed'));
    await expect(rules()).toEqual([]);
    await expect(rootSize()).toBe(16);
  },
};

/**
 * A fixed root size in declarations nested in the root rule (CSS nesting): they are
 * their own kind of rule, without a selector of their own.
 */
export const FixedRootInNestedDeclarations: Story = {
  parameters: { textSettings: { defaults: { fontSize: { on: true } } } },
  ...withRoot(() => {
    const stopWatching = watchStatus();
    const el = addStyle(
      'html { font-size: 100%; @media (min-width: 1px) { font-size: 18px; } }',
    );
    return () => {
      stopWatching();
      el.remove();
    };
  }),
  play: async () => {
    await waitFor(() => expect(lastStatus).toBe('fixed'));
    await expect(rules()).toEqual([]);
    await expect(rootSize()).toBe(18);
  },
};

/** A page rule with `!important` on every `div` does not upset the measurement. */
export const ImportantDivRule: Story = {
  parameters: { textSettings: { defaults: { fontSize: { on: true } } } },
  ...withRootRule('html { font-size: 62.5%; } div { font-size: 14px !important; }'),
  play: async () => {
    await waitFor(() => expect(rootSize()).toBeCloseTo(20, 1));
  },
};

/** The page's own `!important` on the root: still scaled, as the browser setting would. */
export const ImportantRoot: Story = {
  parameters: { textSettings: { defaults: { fontSize: { on: true } } } },
  ...withRootRule(':root { font-size: 62.5% !important; }'),
  play: async () => {
    await waitFor(() => expect(rootSize()).toBeCloseTo(20, 1));
  },
};

/** An inline `!important` on the root can't be overridden: the popover is told. */
export const BlockedByInlineImportant: Story = {
  parameters: { textSettings: { defaults: { fontSize: { on: true } } } },
  ...withRoot(() => {
    const stopWatching = watchStatus();
    document.documentElement.style.setProperty('font-size', '62.5%', 'important');
    return () => {
      stopWatching();
      document.documentElement.style.removeProperty('font-size');
    };
  }),
  play: async () => {
    await waitFor(() => expect(lastStatus).toBe('blocked'));
    await expect(rootSize()).toBeCloseTo(10, 1);
  },
};

/**
 * The same server under its other local name, which the browser treats as another
 * origin: a stylesheet from there loads, but the page may not read its rules.
 */
const otherOrigin = (path: string) => {
  const url = new URL(path, window.location.href);
  url.hostname = url.hostname === 'localhost' ? '127.0.0.1' : 'localhost';
  return url.href;
};

/**
 * A stylesheet the page may not read sets the root size: the addon scales it anyway and
 * says that it could not check.
 */
export const UnreadableStylesheet: Story = {
  parameters: { textSettings: { defaults: { fontSize: { on: true } } } },
  ...withRoot(async () => {
    const stopWatching = watchStatus();
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    // From `staticDirs`, so that it is a real file in the built Storybook too.
    link.href = otherOrigin('root-20px.css');
    const loaded = new Promise((resolve, reject) => {
      link.onload = resolve;
      link.onerror = () => reject(new Error(`could not load ${link.href}`));
    });
    document.head.appendChild(link);
    await loaded;
    return () => {
      stopWatching();
      link.remove();
    };
  }),
  play: async () => {
    await waitFor(() => expect(lastStatus).toBe('unchecked'));
    await expect(rootSize()).toBeCloseTo(40, 1);
  },
};

/** The root size changes after the first measurement: the addon measures again. */
export const MeasuresAgainWhenStylesChange: Story = {
  parameters: { textSettings: { defaults: { fontSize: { on: true } } } },
  play: async () => {
    await waitFor(() => expect(rootSize()).toBeCloseTo(32, 1));
    const el = addStyle('html { font-size: 62.5%; }');
    try {
      await waitFor(() => expect(rootSize()).toBeCloseTo(20, 1));
      el.textContent = 'html { font-size: 16px; }';
      await waitFor(() => expect(rootSize()).toBe(16));
    } finally {
      el.remove();
    }
    await waitFor(() => expect(rootSize()).toBeCloseTo(32, 1));
  },
};

/**
 * Style changes that have nothing to do with the root font size don't cause a new
 * measurement, which would briefly edit the page's own rules each time.
 */
export const UnrelatedStyleChangesAreNotMeasured: Story = {
  parameters: { textSettings: { defaults: { fontSize: { on: true } } } },
  ...withRoot(() => watchStatus()),
  play: async () => {
    await waitFor(() => expect(rootSize()).toBeCloseTo(32, 1));
    const before = statusCount;
    const el = addStyle('p { color: rebeccapurple; }');
    try {
      // Longer than the wait before a new measurement.
      await new Promise((resolve) => setTimeout(resolve, 500));
      await expect(statusCount).toBe(before);
      // A change that does matter still gets through.
      el.textContent = 'html { font-size: 62.5%; }';
      await waitFor(() => expect(rootSize()).toBeCloseTo(20, 1));
      await expect(statusCount).toBeGreaterThan(before);
    } finally {
      el.remove();
    }
  },
};

/** With only spacing settings on, nothing is measured again at all. */
export const SpacingAloneIsNotMeasuredAgain: Story = {
  parameters: { textSettings: { defaults: { lineHeight: { on: true } } } },
  ...withRoot(() => watchStatus()),
  play: async () => {
    await waitFor(() => expect(styleElement()).not.toBeNull());
    const before = statusCount;
    const el = addStyle('html { font-size: 62.5%; }');
    try {
      await new Promise((resolve) => setTimeout(resolve, 500));
      await expect(statusCount).toBe(before);
    } finally {
      el.remove();
    }
  },
};

/** The page removes the addon's style element: the addon puts it back. */
export const RestoresItsStyleElement: Story = {
  parameters: { textSettings: { defaults: { fontSize: { on: true } } } },
  play: async () => {
    await waitFor(() => expect(rootSize()).toBeCloseTo(32, 1));
    styleElement()?.remove();
    await waitFor(() => expect(rootSize()).toBeCloseTo(32, 1));
    await expect(styleElement()).not.toBeNull();
  },
};

/** The same with only a spacing setting on, where the root size is not measured. */
export const RestoresItsStyleElementForSpacing: Story = {
  parameters: { textSettings: { defaults: { lineHeight: { on: true } } } },
  play: async () => {
    await waitFor(() => expect(rules().length).toBe(1));
    styleElement()?.remove();
    await waitFor(() => expect(rules().length).toBe(1));
  },
};

/**
 * Measuring the root fails (here: `getComputedStyle` throws): the spacing rules are still
 * written, and the popover is told that there is nothing to report.
 */
const realGetComputedStyle = window.getComputedStyle;
export const MeasuringFails: Story = {
  parameters: {
    textSettings: { defaults: { fontSize: { on: true }, lineHeight: { on: true } } },
  },
  ...withRoot(() => {
    const stopWatching = watchStatus();
    window.getComputedStyle = () => {
      throw new Error('getComputedStyle is broken in this story');
    };
    return () => {
      window.getComputedStyle = realGetComputedStyle;
      stopWatching();
    };
  }),
  play: async () => {
    // Before anything else here needs it.
    window.getComputedStyle = realGetComputedStyle;
    await waitFor(() => expect(styleElement()).not.toBeNull());
    await expect(rules()).toEqual(['* { line-height: 1.5 !important; }']);
    await expect(lastStatus).toBe('ok');
  },
};

/** `disable: true` hides the addon and removes its style element. */
export const Disabled: Story = {
  parameters: {
    textSettings: { defaults: { fontSize: { on: true } }, disable: true },
  },
  play: async () => {
    await expect(styleElement()).toBeNull();
  },
};
