import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildArgsParam } from 'storybook/internal/router';
import { sanitize } from '../src/settings.ts';

// The reading side (`parseArgsParam`) is not exported; it is checked in a browser, in
// e2e/storybook.test.ts.

test('a sparse global survives Storybook URL encoding on the writing side', () => {
  const global = {
    enabled: false,
    fontSize: { on: true, value: 200 },
    letterSpacing: { on: true, value: 0.12 },
    paragraphSpacing: { value: 2.5 },
  };
  const param = buildArgsParam({}, { textSettings: global });
  assert.ok(param, 'the global was dropped from the URL');
  assert.match(param, /^textSettings\./);
  assert.doesNotMatch(param, /%/, 'no unit characters in the URL');
  assert.deepEqual(sanitize(global), global);
});

test('values with units would be dropped, which is why numbers are stored', () => {
  const param = buildArgsParam(
    {},
    { textSettings: { fontSize: { on: true, value: '200%' } } },
  );
  assert.equal(param, '');
});
