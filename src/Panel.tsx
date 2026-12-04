import React, { useEffect, useId, useRef, useState } from 'react';
import { Button, Form, ToggleButton } from 'storybook/internal/components';
import type { RootStatus } from './constants.ts';
import type { ResolvedSettings, SettingKey } from './settings.ts';
import {
  MAX_VALUE,
  MIN_VALUE,
  parseValue,
  SETTING_KEYS,
  SETTING_META,
} from './settings.ts';
import {
  Buttons,
  CheckLabel,
  ErrorText,
  Heading,
  Hint,
  Notice,
  Row,
  Settings,
  Status,
  Unit,
  VisuallyHidden,
  Wrapper,
} from './ui.ts';

export interface PanelProps {
  /** False while there are no user settings to reset. */
  canReset: boolean;
  onReset: () => void;
  /** Flips the master switch. */
  onToggleMaster: () => void;
  /** Flips one setting's switch. */
  onToggleSetting: (key: SettingKey) => void;
  /** Given while the last reset can still be undone. */
  onUndoReset?: (() => void) | undefined;
  onValue: (key: SettingKey, value: number) => void;
  resolved: ResolvedSettings;
  rootFont: RootStatus;
}

interface SettingRowProps {
  disabled: boolean;
  on: boolean;
  onToggle: () => void;
  onValue: (value: number) => void;
  settingKey: SettingKey;
  value: number;
}

function SettingRow({
  settingKey,
  on,
  value,
  disabled,
  onToggle,
  onValue,
}: Readonly<SettingRowProps>) {
  const meta = SETTING_META[settingKey];
  const id = useId();
  const [draft, setDraft] = useState(String(value));
  const invalid = parseValue(draft) === undefined;
  // Half-typed text ("0." on the way to "0.5") is not an error: the error shows once the
  // user leaves the field, and then stays until the text is a number again.
  const [left, setLeft] = useState(false);
  const showError = invalid && left;

  // Follow outside changes (reset, URL) but not the user's own typing, e.g. "1,5" vs 1.5.
  useEffect(() => {
    setDraft((current) => (parseValue(current) === value ? current : String(value)));
  }, [value]);

  const change = (text: string) => {
    setDraft(text);
    const parsed = parseValue(text);
    if (parsed !== undefined) {
      setLeft(false);
      onValue(parsed);
    }
  };

  const errorId = `${id}-error`;
  // Advice, not an error. Stock Form.Input replaces aria-describedby with its own (for its
  // suffix), so the field carries the text itself (aria-description).
  // A setting that is off is not in use: no hint, and nothing is "still used".
  const hint =
    on && !invalid && value < meta.wcag
      ? `Below the WCAG test value (${meta.wcag}${meta.unit}).`
      : undefined;

  return (
    <Row>
      <CheckLabel>
        <Form.Checkbox checked={on} disabled={disabled} onChange={onToggle} />
        {meta.label}
      </CheckLabel>
      <Form.Input
        aria-description={hint}
        aria-errormessage={showError ? errorId : undefined}
        aria-invalid={showError}
        // The checkbox's label names the field visibly; this adds the unit.
        aria-label={`${meta.label} ${meta.unitName}`}
        autoComplete="off"
        disabled={disabled}
        inputMode="decimal"
        onBlur={() => setLeft(invalid)}
        onChange={(event) => change(event.currentTarget.value)}
        type="text"
        value={draft}
        {...(showError && { valid: 'error' as const })}
      />
      <Unit aria-hidden="true">{meta.unit || '×'}</Unit>
      {showError && (
        <ErrorText id={errorId} role="alert">
          Enter a number from {MIN_VALUE} to {MAX_VALUE}.
          {on && ` Still using ${value}${meta.unit}.`}
        </ErrorText>
      )}
      {hint && <Hint>{hint}</Hint>}
    </Row>
  );
}

export function Panel({
  canReset,
  resolved,
  rootFont,
  onToggleMaster,
  onToggleSetting,
  onValue,
  onReset,
  onUndoReset,
}: Readonly<PanelProps>) {
  const masterOff = !resolved.enabled;
  // Remounting the rows on reset also clears any half-typed, invalid text.
  const [resets, setResets] = useState(0);
  const resetRef = useRef<HTMLButtonElement>(null);
  const undoRef = useRef<HTMLButtonElement>(null);
  // The count makes the same text twice in a row a new text for screen readers.
  const [announcement, setAnnouncement] = useState({ count: 0, text: '' });
  const announce = (text: string) =>
    setAnnouncement((last) => ({ count: last.count + 1, text }));
  return (
    <Wrapper>
      <Heading>Text settings</Heading>
      <ToggleButton ariaLabel={false} onClick={onToggleMaster} pressed={resolved.enabled}>
        Apply text settings
      </ToggleButton>
      <Settings>
        {SETTING_KEYS.map((key) => (
          <SettingRow
            disabled={masterOff}
            key={`${key}-${resets}`}
            on={resolved.settings[key].on}
            onToggle={() => onToggleSetting(key)}
            onValue={(value) => onValue(key, value)}
            settingKey={key}
            value={resolved.settings[key].value}
          />
        ))}
      </Settings>
      {/* Always in the page, so that screen readers announce a notice when it appears. */}
      <Status role="status">
        {rootFont === 'fixed' && (
          <Notice>
            The root font size is fixed (for example in px), so it does not grow with the
            browser's text size setting. Users who rely on that setting would see no
            change. Browser zoom would still work.
          </Notice>
        )}
        {rootFont === 'unchecked' && (
          <Notice>
            The root font size could not be checked because a stylesheet is not readable
            (cross-origin). The addon scaled it anyway.
          </Notice>
        )}
        {rootFont === 'blocked' && (
          <Notice>
            The page sets the root font size with <code>!important</code> in a way the
            addon cannot override (for example in a <code>style</code> attribute), so the
            font size was not changed. The browser's own text size setting would still
            change it.
          </Notice>
        )}
        <VisuallyHidden>
          {announcement.text}
          {announcement.count % 2 === 1 ? '\u00a0' : ''}
        </VisuallyHidden>
      </Status>
      <p>
        Simulates the browser's text size setting (WCAG{' '}
        <a
          href="https://www.w3.org/TR/WCAG22/#resize-text"
          rel="noreferrer"
          target="_blank"
        >
          1.4.4
          <VisuallyHidden> (opens in a new tab)</VisuallyHidden>
        </a>
        ) and text spacing (
        <a
          href="https://www.w3.org/TR/WCAG22/#text-spacing"
          rel="noreferrer"
          target="_blank"
        >
          1.4.12
          <VisuallyHidden> (opens in a new tab)</VisuallyHidden>
        </a>
        ). A page that only works with browser zoom still passes 1.4.4; a problem shown
        here is real for users of the text size setting, but not a WCAG failure by itself.{' '}
        {/* Screen readers already hear this with each link. */}
        <span aria-hidden="true">The links open in a new tab.</span>
      </p>
      <Buttons>
        <Button
          ariaLabel={false}
          disabled={!canReset}
          onClick={() => {
            setResets((count) => count + 1);
            announce('Settings reset to defaults.');
            onReset();
            // Reset is now disabled and would drop focus: move it to Undo.
            setTimeout(() => undoRef.current?.focus(), 0);
          }}
          ref={resetRef}
        >
          Reset to defaults
        </Button>
        {onUndoReset && (
          <Button
            ariaLabel={false}
            onClick={() => {
              setResets((count) => count + 1);
              announce('Reset undone.');
              onUndoReset();
              // The undo button goes away: keep focus in the popover.
              setTimeout(() => resetRef.current?.focus(), 0);
            }}
            ref={undoRef}
          >
            Undo reset
          </Button>
        )}
      </Buttons>
    </Wrapper>
  );
}
