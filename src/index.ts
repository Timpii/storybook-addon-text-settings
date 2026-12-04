import { definePreviewAddon } from 'storybook/internal/csf';
import * as addonAnnotations from './preview.ts';
import type { TextSettingsInput, TextSettingsParameters } from './settings.ts';

export type {
  ResolvedSettings,
  SettingInput,
  SettingKey,
  TextSettingsInput,
  TextSettingsParameters,
} from './settings.ts';

/** Types for CSF factories: `definePreview({ addons: [textSettings()] })`. */
export default function textSettings() {
  return definePreviewAddon<{
    parameters: { textSettings?: TextSettingsParameters };
    globals: { textSettings?: TextSettingsInput };
  }>(addonAnnotations);
}
