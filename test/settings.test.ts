import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  isActive,
  MAX_VALUE,
  MIN_VALUE,
  parseValue,
  resolve,
  sanitize,
  withEnabled,
  withSetting,
} from '../src/settings.ts';

test('parseValue accepts decimal point and comma', () => {
  assert.equal(parseValue('0.12'), 0.12);
  assert.equal(parseValue('0,12'), 0.12);
  assert.equal(parseValue(' 200 '), 200);
  assert.equal(parseValue('.5'), 0.5);
});

test('parseValue reads plain decimal notation only', () => {
  for (const other of ['1e3', '1E2', '0x10', '0X10', '0b1', '0o7', '+1', '1_0']) {
    assert.equal(parseValue(other), undefined, `"${other}"`);
  }
  assert.equal(parseValue('1.'), 1);
  assert.equal(parseValue('007'), 7);
});

test('parseValue rejects invalid input', () => {
  for (const bad of [
    '',
    'abc',
    '0',
    '-1',
    '1e4',
    '1.2.3',
    '1,2,3',
    'Infinity',
    '200%',
    '0.0',
  ]) {
    assert.equal(parseValue(bad), undefined, `"${bad}"`);
  }
});

test('built-in defaults: master on, every setting off at its WCAG value', () => {
  const resolved = resolve({}, {});
  assert.equal(resolved.enabled, true);
  assert.deepEqual(resolved.settings.fontSize, { on: false, value: 200 });
  assert.deepEqual(resolved.settings.paragraphSpacing, { on: false, value: 2 });
  assert.equal(isActive(resolved), false);
});

test('layers merge per field, later wins', () => {
  const resolved = resolve(
    { letterSpacing: { on: true, value: 0.2 } },
    { fontSize: { on: true }, letterSpacing: { value: 0.3 } },
  );
  assert.deepEqual(resolved.settings.letterSpacing, { on: true, value: 0.3 });
  assert.deepEqual(resolved.settings.fontSize, { on: true, value: 200 });
  assert.equal(isActive(resolved), true);
});

test('the user can turn off what the defaults turned on, and the master switch wins', () => {
  const defaults = { lineHeight: { on: true } };
  assert.equal(
    resolve(defaults, { lineHeight: { on: false } }).settings.lineHeight.on,
    false,
  );
  assert.equal(isActive(resolve(defaults, { enabled: false })), false);
});

test('sanitize drops invalid fields and warns', () => {
  const warnings: string[] = [];
  const result = sanitize(
    {
      bogus: {},
      enabled: 'yes',
      fontSize: { on: true, value: -3 },
      letterSpacing: { extra: 1, value: 0.12 },
      lineHeight: 'x',
    },
    { warn: (message) => warnings.push(message) },
  );
  assert.deepEqual(result, { fontSize: { on: true }, letterSpacing: { value: 0.12 } });
  assert.deepEqual(warnings, [
    'settings.bogus is not a known setting and was ignored.',
    'settings.enabled is not a boolean and was ignored.',
    'settings.fontSize.value is not a number from 0.01 to 1000 and was ignored.',
    'settings.letterSpacing.extra is not a known field and was ignored.',
    'settings.lineHeight is not an object and was ignored.',
  ]);
});

test('sanitize copes with non-objects', () => {
  assert.deepEqual(sanitize(undefined), {});
  assert.deepEqual(sanitize(null), {});
  assert.deepEqual(sanitize('x'), {});
  assert.deepEqual(sanitize([1]), {});
});

test('withSetting and withEnabled keep the object sparse and do not mutate', () => {
  const original = { fontSize: { on: true } };
  const next = withSetting(original, 'fontSize', { value: 250 });
  assert.deepEqual(next, { fontSize: { on: true, value: 250 } });
  assert.deepEqual(original, { fontSize: { on: true } });
  assert.deepEqual(withEnabled({}, false), { enabled: false });
});

test('values stay within the range that prints as a plain decimal', () => {
  assert.equal(parseValue(String(MIN_VALUE)), MIN_VALUE);
  assert.equal(parseValue(String(MAX_VALUE)), MAX_VALUE);
  for (const bad of ['0.001', '1001', '1000000000000000000000', '0.0000001']) {
    assert.equal(parseValue(bad), undefined, bad);
  }
  const warnings: string[] = [];
  const read = sanitize(
    { fontSize: { value: 1e21 }, lineHeight: { value: 1e-7 }, wordSpacing: { value: 2 } },
    { warn: (message) => warnings.push(message), where: 'textSettings' },
  );
  assert.deepEqual(read, { fontSize: {}, lineHeight: {}, wordSpacing: { value: 2 } });
  assert.deepEqual(warnings, [
    'textSettings.fontSize.value is not a number from 0.01 to 1000 and was ignored.',
    'textSettings.lineHeight.value is not a number from 0.01 to 1000 and was ignored.',
  ]);
  // Whatever is accepted comes back from its own text.
  for (const value of [MIN_VALUE, 0.12, 1.5, 200, MAX_VALUE]) {
    assert.equal(parseValue(String(value)), value);
  }
});
