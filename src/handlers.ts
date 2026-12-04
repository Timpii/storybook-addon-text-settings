import { useState } from 'react';
import type { PanelProps } from './Panel.tsx';
import type { ResolvedSettings, TextSettingsInput } from './settings.ts';
import { withEnabled, withSetting } from './settings.ts';

interface Store {
  /** The newest settings resolved over the defaults, as the switches should show them. */
  current: () => ResolvedSettings;
  /** The newest settings, including writes that have not come back yet. */
  latest: () => TextSettingsInput;
  /** Stores the settings; undefined goes back to the defaults. */
  write: (next: TextSettingsInput | undefined) => void;
}

type Handlers = Pick<
  PanelProps,
  | 'canReset'
  | 'onReset'
  | 'onToggleMaster'
  | 'onToggleSetting'
  | 'onUndoReset'
  | 'onValue'
>;

/**
 * The popover's handlers, for the toolbar and for the stories alike. A reset can be
 * undone until the next change.
 */
export function usePanelHandlers({ current, latest, write }: Readonly<Store>): Handlers {
  const [undo, setUndo] = useState<TextSettingsInput>();
  const change = (next: TextSettingsInput) => {
    setUndo(undefined);
    write(next);
  };
  return {
    // Only something to reset (and so to undo) while the user has changed something.
    canReset: Object.keys(latest()).length > 0,
    onReset: () => {
      setUndo(latest());
      write(undefined);
    },
    // Switches flip the newest state, not the rendered one: two quick clicks come before
    // the first write is back from the preview, and the second must undo the first.
    onToggleMaster: () => change(withEnabled(latest(), !current().enabled)),
    onToggleSetting: (key) =>
      change(withSetting(latest(), key, { on: !current().settings[key].on })),
    onUndoReset:
      undo &&
      (() => {
        write(undo);
        setUndo(undefined);
      }),
    onValue: (key, value) => change(withSetting(latest(), key, { value })),
  };
}
