import type { Meta, StoryObj } from '@storybook/react-vite';
import React, { useRef, useState } from 'react';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { convert, ThemeProvider, themes } from 'storybook/theming';
import type { RootStatus } from '../src/constants.ts';
import { usePanelHandlers } from '../src/handlers.ts';
import { Panel } from '../src/Panel.tsx';
import type { TextSettingsInput } from '../src/settings.ts';
import { resolve } from '../src/settings.ts';

// The manager hooks don't work inside a story, so this wrapper keeps the settings itself
// and uses the same handlers as the toolbar.
function Harness({
  initial = {},
  rootFont = 'ok',
}: Readonly<{
  initial?: TextSettingsInput;
  rootFont?: RootStatus;
}>) {
  const [sparse, setSparse] = useState<TextSettingsInput>(initial);
  const latest = useRef(sparse);
  const handlers = usePanelHandlers({
    current: () => resolve({}, latest.current),
    latest: () => latest.current,
    write: (next) => {
      latest.current = next ?? {};
      setSparse(latest.current);
    },
  });
  return <Panel {...handlers} resolved={resolve({}, sparse)} rootFont={rootFont} />;
}

/**
 * Replaces what is in a field: selects it all, then types. Not `userEvent.clear` followed
 * by `type`: in a built Storybook that leaves the old text in fields whose first value
 * came from React.
 */
const retype = (field: HTMLElement, text: string) =>
  userEvent.type(field, text, {
    initialSelectionEnd: (field as HTMLInputElement).value.length,
    initialSelectionStart: 0,
  });

const SETTING_NAMES = [
  'Font size',
  'Line height',
  'Letter spacing',
  'Word spacing',
  'Paragraph spacing',
];

const meta = {
  component: Harness,
  // The manager's theme is not available in the preview.
  decorators: [
    (Story) => (
      <ThemeProvider theme={convert(themes.light)}>
        <Story />
      </ThemeProvider>
    ),
  ],
  parameters: { textSettings: { disable: true } },
  title: 'Text settings/Panel',
} satisfies Meta<typeof Harness>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Switches: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const master = canvas.getByRole('switch', { name: 'Apply text settings' });
    await expect(master).toBeChecked();
    const fontSize = canvas.getByRole('checkbox', { name: 'Font size' });
    await expect(fontSize).not.toBeChecked();
    await userEvent.click(fontSize);
    await expect(fontSize).toBeChecked();
    await userEvent.click(master);
    // The settings' checkboxes are disabled with the master switch off.
    await expect(fontSize).toBeDisabled();
    await expect(
      canvas.getByRole('textbox', { name: 'Font size in percent' }),
    ).toBeDisabled();
    await expect(canvas.getByRole('heading', { level: 2 })).toHaveTextContent(
      'Text settings',
    );
  },
};

/** Each setting is one row: its checkbox and name, its field and its unit. */
export const OneRowPerSetting: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const fields = canvas.getAllByRole('textbox');
    const boxes = SETTING_NAMES.map((name) => canvas.getByRole('checkbox', { name }));
    await expect(fields).toHaveLength(boxes.length);
    const lefts = new Set<number>();
    boxes.forEach((box, index) => {
      const field = fields[index]?.getBoundingClientRect();
      const check = box.getBoundingClientRect();
      // The checkbox's middle is within the field's height: the same line.
      const middle = check.top + check.height / 2;
      expect(field && middle > field.top && middle < field.bottom).toBe(true);
      lefts.add(Math.round(field?.left ?? Number.NaN));
    });
    // The fields line up in one column.
    await expect(lefts.size).toBe(1);
  },
};

export const ValuesAndUnits: Story = {
  // On, so that the hint and "Still using" show.
  args: { initial: { fontSize: { on: true } } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    // The unit is part of each field's name.
    const size = canvas.getByRole('textbox', { name: 'Font size in percent' });
    await expect(
      canvas.getByRole('textbox', { name: 'Line height as a multiple of the font size' }),
    ).toHaveValue('1.5');
    await expect(
      canvas.getByRole('textbox', { name: 'Letter spacing in em' }),
    ).toHaveValue('0.12');

    await expect(size).toHaveAccessibleDescription('');
    await retype(size, '150');
    await expect(size).toHaveAttribute('aria-invalid', 'false');
    await expect(canvas.getByText(/Below the WCAG test value \(200%\)/)).toBeVisible();
    // The hint under a field is its description; an error is its error message.
    await expect(size).toHaveAccessibleDescription('Below the WCAG test value (200%).');

    // Half-typed text such as "0." on the way to "0.5" is not an error yet.
    await retype(size, '0.');
    await expect(size).toHaveAttribute('aria-invalid', 'false');
    await expect(canvas.queryByRole('alert')).toBeNull();
    await userEvent.type(size, '5');
    await userEvent.tab();
    await expect(canvas.queryByRole('alert')).toBeNull();

    // Leaving the field with text that is not a number shows the error. Once shown, it
    // stays until the text is a number again.
    await retype(size, 'x');
    await expect(canvas.queryByRole('alert')).toBeNull();
    for (const bad of ['x', '0', '1e4', '0.001', '1001', '1000000000000000000000']) {
      await retype(size, bad);
      await userEvent.tab();
      await expect(size).toHaveAttribute('aria-invalid', 'true');
      // "Still using" names the last valid value, which typing "1e4" changes to 1.
      await expect(canvas.getByRole('alert')).toHaveTextContent(
        /^Enter a number from 0\.01 to 1000\. Still using [\d.]+%\.$/,
      );
      await expect(size).toHaveAccessibleErrorMessage(/^Enter a number from 0\.01/);
    }
    await retype(size, '1000');
    await expect(size).toHaveAttribute('aria-invalid', 'false');
    await expect(size).not.toHaveAccessibleErrorMessage();
  },
};

/** A setting that is off is not in use: no WCAG hint, and the error says nothing of it. */
export const MessagesWhileOff: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('checkbox', { name: 'Line height' })).not.toBeChecked();
    const field = canvas.getByRole('textbox', {
      name: 'Line height as a multiple of the font size',
    });
    await retype(field, '1.2');
    await expect(canvas.queryByText(/Below the WCAG test value/)).toBeNull();
    await expect(field).toHaveAccessibleDescription('');
    await retype(field, 'x');
    await userEvent.tab();
    await expect(canvas.getByRole('alert')).toHaveTextContent(
      /^Enter a number from 0\.01 to 1000\.$/,
    );
    // Switched on, the setting is in use again.
    await userEvent.click(canvas.getByRole('checkbox', { name: 'Line height' }));
    await expect(canvas.getByRole('alert')).toHaveTextContent(/Still using 1\.2\.$/);
  },
};

export const FixedRootNotice: Story = {
  args: { rootFont: 'fixed' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('status')).toHaveTextContent(
      /The root font size is fixed/,
    );
    for (const link of canvas.getAllByRole('link')) {
      await expect(link).toHaveAccessibleName(/\(opens in a new tab\)$/);
    }
  },
};

export const BlockedRootNotice: Story = {
  args: { rootFont: 'blocked' },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('status')).toHaveTextContent(
      /the font size was not changed/,
    );
  },
};

export const UncheckedRootNotice: Story = {
  args: { rootFont: 'unchecked' },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('status')).toHaveTextContent(
      /could not be checked/,
    );
  },
};

export const ResetCanBeUndone: Story = {
  args: { initial: { fontSize: { on: true, value: 300 } } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const size = () => canvas.getByRole('textbox', { name: 'Font size in percent' });
    await expect(canvas.queryByRole('button', { name: 'Undo reset' })).toBeNull();
    const reset = canvas.getByRole('button', { name: 'Reset to defaults' });
    await userEvent.click(reset);
    await expect(size()).toHaveValue('200');
    // Nothing left to reset: Reset is disabled, and focus moves to Undo.
    // Storybook's Button stays focusable when disabled (aria-disabled).
    await expect(reset).toHaveAttribute('aria-disabled', 'true');
    const undo = canvas.getByRole('button', { name: 'Undo reset' });
    await waitFor(() => expect(undo).toHaveFocus());
    await expect(canvas.getByRole('status')).toHaveTextContent(
      'Settings reset to defaults.',
    );
    await userEvent.click(undo);
    // The Undo button goes away: focus moves back to Reset, not out of the popover.
    await waitFor(() => expect(reset).toHaveFocus());
    await expect(size()).toHaveValue('300');
    await expect(canvas.getByRole('checkbox', { name: 'Font size' })).toBeChecked();
    await expect(canvas.queryByRole('button', { name: 'Undo reset' })).toBeNull();

    // After a reset, the next change ends the chance to undo it.
    await userEvent.click(reset);
    await userEvent.click(canvas.getByRole('checkbox', { name: 'Line height' }));
    await expect(canvas.queryByRole('button', { name: 'Undo reset' })).toBeNull();
  },
};

/** With nothing changed there is nothing to reset, so no reset to undo either. */
export const NothingToReset: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const reset = canvas.getByRole('button', { name: 'Reset to defaults' });
    await expect(reset).toHaveAttribute('aria-disabled', 'true');
    // A click does nothing: no announcement, no Undo.
    await userEvent.click(reset);
    await expect(canvas.queryByRole('button', { name: 'Undo reset' })).toBeNull();
    await expect(canvas.getByRole('status')).not.toHaveTextContent(/reset/);
    await userEvent.click(canvas.getByRole('checkbox', { name: 'Line height' }));
    await expect(reset).not.toHaveAttribute('aria-disabled', 'true');
  },
};
