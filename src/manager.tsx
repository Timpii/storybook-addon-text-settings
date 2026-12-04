import React, { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { Button, PopoverProvider } from 'storybook/internal/components';
import {
  addons,
  types,
  useChannel,
  useGlobals,
  useParameter,
  useStorybookState,
} from 'storybook/manager-api';
import { styled } from 'storybook/theming';
import type { RootStatus, StatusPayload } from './constants.ts';
import {
  ADDON_ID,
  GLOBAL_KEY,
  PARAM_KEY,
  REQUEST_STATUS_EVENT,
  STATUS_EVENT,
} from './constants.ts';
import { usePanelHandlers } from './handlers.ts';
import { TextSettingsIcon } from './Icon.tsx';
import { afterGlobal, afterWrite, latestFrom, storedForm } from './latest.ts';
import { Panel } from './Panel.tsx';
import type { TextSettingsInput, TextSettingsParameters } from './settings.ts';
import { isActive, resolve, sanitize } from './settings.ts';
import { inStoryView } from './story-view.ts';
import { themed, toolButtonStyles } from './ui.ts';

const TOOL_ID = `${ADDON_ID}/tool`;

// The Button `active` prop is deprecated in 10.6.
const ToolButton = styled(Button)(themed(toolButtonStyles));

function Tool() {
  const [globals, updateGlobals] = useGlobals();
  const params = useParameter<TextSettingsParameters>(PARAM_KEY, {});
  const { previewInitialized } = useStorybookState();
  const [open, setOpen] = useState(false);
  const [rootFont, setRootFont] = useState<RootStatus>('ok');
  const buttonRef = useRef<HTMLButtonElement>(null);

  const emit = useChannel({
    [STATUS_EVENT]: (payload: StatusPayload) => setRootFont(payload.rootFont),
  });

  const defaults = sanitize(params.defaults);
  const sparse = sanitize(globals?.[GLOBAL_KEY]);
  // A write changes `latest` only: re-render so that the popover shows it at once.
  const [, rerender] = useReducer((count: number) => count + 1, 0);

  // Changes build on the newest settings, which can be a write that has not come back
  // from the preview yet (see latest.ts).
  const stored = storedForm(globals?.[GLOBAL_KEY]);
  const latest = useRef(latestFrom(sparse));
  const seen = useRef(stored);
  if (seen.current !== stored) {
    seen.current = stored;
    latest.current = afterGlobal(latest.current, stored, sparse);
  }
  // The popover shows the newest settings too. Showing the rendered globals would put
  // a field back to an older value when that value's write comes back, while the user
  // is already typing the next one ("15" on the way to "150").
  const resolved = resolve(defaults, latest.current.value);
  const active = isActive(resolved);
  // The global is sparse and updateGlobals only merges at the top level: always
  // write the whole object.
  const write = (next: TextSettingsInput | undefined) => {
    latest.current = afterWrite(latest.current, storedForm(next), next ?? {});
    updateGlobals({ [GLOBAL_KEY]: next });
    rerender();
  };
  const handlers = usePanelHandlers({
    current: () => resolve(defaults, latest.current.value),
    latest: () => latest.current.value,
    write,
  });

  const onVisibleChange = useCallback((visible: boolean) => {
    setOpen(visible);
    if (visible) {
      return;
    }
    // Bring focus back to the button when closing the popover left it nowhere. That is
    // every way of closing it today: the popover is modal, so a click outside only
    // closes it and never reaches another control. Should that change, focus stays
    // where the user put it.
    setTimeout(() => {
      const focused = document.activeElement;
      if (!focused || focused === document.body || !focused.isConnected) {
        buttonRef.current?.focus();
      }
    }, 0);
  }, []);

  useEffect(() => {
    emit(REQUEST_STATUS_EVENT);
  }, [emit]);

  // Before the preview has loaded, updateGlobals goes nowhere and the preview's first
  // globals would replace the change. Storybook's own toolbar globals wait too.
  if (!previewInitialized || params.disable === true) {
    return null;
  }

  const label = active ? 'Text settings (active)' : 'Text settings';

  return (
    <PopoverProvider
      ariaLabel="Text settings"
      onVisibleChange={onVisibleChange}
      placement="bottom"
      popover={<Panel {...handlers} resolved={resolved} rootFont={rootFont} />}
      visible={open}
    >
      <ToolButton
        ariaLabel={label}
        data-active={active}
        padding="small"
        ref={buttonRef}
        variant="ghost"
      >
        <TextSettingsIcon />
      </ToolButton>
    </PopoverProvider>
  );
}

addons.register(ADDON_ID, () => {
  addons.add(TOOL_ID, {
    match: inStoryView,
    render: () => <Tool />,
    title: 'Text settings',
    type: types.TOOL,
  });
});
