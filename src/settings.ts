/** Pure logic for the text settings: defaults, parsing, merging. No DOM, no Storybook. */

export const SETTING_KEYS = [
  'fontSize',
  'lineHeight',
  'letterSpacing',
  'wordSpacing',
  'paragraphSpacing',
] as const;

export type SettingKey = (typeof SETTING_KEYS)[number];

/** One setting as the user (or a story's parameters) may state it. Both fields optional. */
export interface SettingInput {
  on?: boolean;
  value?: number;
}

/** The shape of the `textSettings` global and of `parameters.textSettings.defaults`. */
export type TextSettingsInput = {
  /** The master switch. Missing means on. */
  enabled?: boolean;
} & { [K in SettingKey]?: SettingInput };

export interface TextSettingsParameters {
  /** Per-story defaults; same shape as the global. */
  defaults?: TextSettingsInput;
  /** Hide the addon and apply nothing for this story. */
  disable?: boolean;
}

interface ResolvedSetting {
  on: boolean;
  value: number;
}

export interface ResolvedSettings {
  enabled: boolean;
  settings: { [K in SettingKey]: ResolvedSetting };
}

interface SettingMeta {
  label: string;
  /** Unit shown next to the input. Empty for unitless values. */
  unit: string;
  /** The unit in words, added to the field's name for screen readers. */
  unitName: string;
  /** The WCAG test value, also the built-in default. */
  wcag: number;
}

export const SETTING_META: { [K in SettingKey]: SettingMeta } = {
  fontSize: {
    label: 'Font size',
    unit: '%',
    unitName: 'in percent',
    wcag: 200,
  },
  letterSpacing: {
    label: 'Letter spacing',
    unit: 'em',
    unitName: 'in em',
    wcag: 0.12,
  },
  lineHeight: {
    label: 'Line height',
    unit: '',
    unitName: 'as a multiple of the font size',
    wcag: 1.5,
  },
  paragraphSpacing: {
    label: 'Paragraph spacing',
    unit: 'em',
    unitName: 'in em',
    wcag: 2,
  },
  wordSpacing: {
    label: 'Word spacing',
    unit: 'em',
    unitName: 'in em',
    wcag: 0.16,
  },
};

type Warn = (message: string) => void;

/**
 * The range for every value. It is far wider than any real text setting, and keeps the
 * numbers in plain decimal form: outside it they print as `1e+21` or `1e-7`, which the
 * field does not accept back.
 */
export const MIN_VALUE = 0.01;
export const MAX_VALUE = 1000;

function isValidValue(value: unknown): value is number {
  return typeof value === 'number' && value >= MIN_VALUE && value <= MAX_VALUE;
}

/**
 * Plain decimal notation, with "." or "," as the decimal separator: no sign, exponent or
 * 0x, 0b and 0o prefixes, which `Number` would also read.
 */
const DECIMAL = /^\s*(?:\d+(?:[.,]\d*)?|[.,]\d+)\s*$/;

/**
 * Parses what a user typed, in plain decimal notation ({@link DECIMAL}). Anything else, or
 * a number outside {@link MIN_VALUE} to {@link MAX_VALUE}, is undefined.
 */
export function parseValue(text: string): number | undefined {
  if (!DECIMAL.test(text)) {
    return undefined;
  }
  const value = Number(text.replace(',', '.'));
  return isValidValue(value) ? value : undefined;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isSettingKey = (key: string): key is SettingKey =>
  (SETTING_KEYS as readonly string[]).includes(key);

function readBoolean(value: unknown, warn: Warn, where: string): boolean | undefined {
  if (typeof value === 'boolean') {
    return value;
  }
  warn(`${where} is not a boolean and was ignored.`);
  return undefined;
}

function readSetting(
  raw: Record<string, unknown>,
  warn: Warn,
  where: string,
): SettingInput {
  const setting: SettingInput = {};
  for (const [field, value] of Object.entries(raw)) {
    if (field === 'on') {
      const on = readBoolean(value, warn, `${where}.on`);
      if (on !== undefined) {
        setting.on = on;
      }
    } else if (field === 'value') {
      if (isValidValue(value)) {
        setting.value = value;
      } else {
        warn(
          `${where}.value is not a number from ${MIN_VALUE} to ${MAX_VALUE} and was ignored.`,
        );
      }
    } else {
      warn(`${where}.${field} is not a known field and was ignored.`);
    }
  }
  return setting;
}

/**
 * Reads a global or `parameters.textSettings.defaults` defensively. Anything unknown or
 * invalid is dropped with a warning.
 */
export function sanitize(
  input: unknown,
  { warn = () => undefined, where = 'settings' }: { warn?: Warn; where?: string } = {},
): TextSettingsInput {
  const out: TextSettingsInput = {};
  if (input === undefined || input === null) {
    return out;
  }
  if (!isObject(input)) {
    warn(`${where} is not an object and was ignored.`);
    return out;
  }
  for (const [key, value] of Object.entries(input)) {
    if (key === 'enabled') {
      const enabled = readBoolean(value, warn, `${where}.enabled`);
      if (enabled !== undefined) {
        out.enabled = enabled;
      }
    } else if (!isSettingKey(key)) {
      warn(`${where}.${key} is not a known setting and was ignored.`);
    } else if (isObject(value)) {
      out[key] = readSetting(value, warn, `${where}.${key}`);
    } else {
      warn(`${where}.${key} is not an object and was ignored.`);
    }
  }
  return out;
}

/** Built-in defaults: master on, every setting off at its WCAG test value. */
function builtInDefaults(): ResolvedSettings {
  const settings = {} as ResolvedSettings['settings'];
  for (const key of SETTING_KEYS) {
    settings[key] = { on: false, value: SETTING_META[key].wcag };
  }
  return { enabled: true, settings };
}

/** Merges the defaults and the user's settings, per field (the user's win), over the built-in defaults. */
export function resolve(
  defaults: TextSettingsInput,
  user: TextSettingsInput,
): ResolvedSettings {
  const result = builtInDefaults();
  for (const layer of [defaults, user]) {
    if (layer.enabled !== undefined) {
      result.enabled = layer.enabled;
    }
    for (const key of SETTING_KEYS) {
      const input = layer[key];
      if (!input) {
        continue;
      }
      if (input.on !== undefined) {
        result.settings[key].on = input.on;
      }
      if (input.value !== undefined) {
        result.settings[key].value = input.value;
      }
    }
  }
  return result;
}

/** True when the addon is changing the page: master on and at least one setting on. */
export function isActive(resolved: ResolvedSettings): boolean {
  return resolved.enabled && SETTING_KEYS.some((key) => resolved.settings[key].on);
}

/** Returns a new sparse object with one setting's fields changed. */
export function withSetting(
  sparse: TextSettingsInput,
  key: SettingKey,
  patch: SettingInput,
): TextSettingsInput {
  return { ...sparse, [key]: { ...sparse[key], ...patch } };
}

export function withEnabled(
  sparse: TextSettingsInput,
  enabled: boolean,
): TextSettingsInput {
  return { ...sparse, enabled };
}
