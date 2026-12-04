# TODO

What is still open before the first release (1.0.0), and what is worth knowing
that the code does not say. Finished items are in the git history.

## Package and release

- [ ] Create the repository `Timpii/storybook-addon-text-settings` on GitHub.
      `package.json` already has `repository`, `bugs`, `homepage` and
      `storybook.icon` (the raw URL of `icon.png` on `main`). Re-export
      `icon.png` from `icon-hq.svg` if that changes; `icon.svg` stays the 14×14
      toolbar glyph.
- [ ] GitHub settings, by hand, before the repository is public: rulesets,
      security and Actions settings, pull requests from collaborators only, the
      `npm` environment, and trusted publishing after the first release (see
      _GitHub and CI_ in the plan). The files are in since 2026-12-03:
      `.github/` (CI with gitleaks and zizmor, weekly Storybook versions,
      Scorecard, release, Dependabot, issue forms), `CONTRIBUTING.md`,
      `SECURITY.md`, and `tsconfig.sb11.json` and `tsconfig.test.sb11.json` for
      the type check on Storybook 11.
- [ ] README: a hero screenshot (toolbar and popover), and a before/after image
      (the CI, npm version and license badges are in). GitHub topics:
      `storybook`, `storybook-addon`, `accessibility`.
- [ ] Publish (`npm run release`, two-factor), tag `v1.0.0`, then check the
      catalog with `npm view storybook-addon-text-settings --json`.

## Not tested

- [ ] Safari itself. Playwright's WebKit is in the test runs, but it is not
      Safari.
- [ ] A screen reader. (Checked by hand: the dark theme on 2026-11-16 in
      Chromium, the light theme on 2026-11-17 in Firefox; contrast measured, see
      below.)
- [ ] In the manager: docs pages, switching stories.
- [ ] That screen readers read a field's hint (`aria-description`) and error
      (`aria-errormessage`). The tests only check the computed names
      (2026-11-19).
- [ ] Chromatic and the Storybook test runner: they should see the rules, since
      `beforeEach` writes them before `play`.
- [ ] Other Storybook versions in CI: `storybook-versions.yml` (10.3 to 10.5
      with TypeScript 5, the latest 10 and 11, and `next`) is written but has
      not run on GitHub yet. Its steps passed locally for 10.3 and 11 on
      2026-12-03 (10.3 needs `--legacy-peer-deps`: older
      `@storybook/addon-vitest` wants an older Vitest).

## Decisions

- `CHANGELOG.md` is not in the 1.0.0 package (`files` is only `dist`).
- The Panel stories stay in Storybook's light theme only: no dark copies or
  theme switch. Both themes are checked by axe in the manager instead
  (`e2e/a11y.test.ts`, since 2026-11-19), and were checked by hand (see "Not
  tested").
- Stock Storybook UI wherever possible (the user, 2026-11-19, for all three
  addons): no backgrounds of the addon's own in the popover; `e2e/a11y.test.ts`
  checks that only the stock form fields and buttons paint one.
- The master switch is Storybook's `ToggleButton` in its default look (small,
  outlined), like the other two addons; the action buttons are `Button`. A
  pressed `ToggleButton` is 4.2 to 4.4:1 in the light theme (stock styling):
  accepted, and allowed by the axe test (2026-11-19).
- Each setting is one row: a stock `Form.Checkbox` with the setting's name as
  its label, the field and the unit (the user, 2026-12-03; it was a
  `ToggleButton` above the field, which read as a label and showed on and off
  only by colour). The rows share the columns through `subgrid`, so the fields
  line up. `Form.Checkbox` is in Storybook 10.3.0 and 11.0.1. With the master
  switch off the checkboxes are `disabled`, so Tab skips them.
- The peer range is `^10.3.0 || ^11.0.0`, the same in all three addons (11 added
  on 2026-12-03). The source is developed and type checked against the latest
  10.x and keeps importing `storybook/theming` (see "Storybook versions").
- No keyboard shortcuts, in either addon. `api.setAddonShortcut` overwrites the
  user's stored keys with the addon's default on every load.
- Values apply on every keystroke, so typing `150` applies 1, 15 and 150 in
  turn. Fine as it is.
- The toolbar button has no separate `tooltip`; its `ariaLabel` doubles as one.
- The catalog category keyword stays `test`.
- Docs pages stay unsupported, which the README says.
- TypeScript stays at 7 (see "Storybook versions" below for what that rules
  out).
- A bare `npm publish` is not guarded: `.npmrc` switches lifecycle scripts off.
  Use `npm run release`.

## Worth knowing

### Storybook versions

- Tried on 2026-11-13 in a copy of the repo: 10.1.0, 10.1.11, 10.2.19, 10.3.6,
  10.4.6 and 10.5.10. The unit tests and `npm run test:e2e` pass on all of them,
  in Chromium, Firefox and WebKit. The Vitest story run was not part of it: its
  addon is tied to one Storybook version.
- 10.3.0 is the first version whose `PopoverProvider` has the `ariaLabel` prop,
  which gives the popover its accessible name. On 10.1 and 10.2 the source does
  not type check and the popover has no name of its own, so the peer range
  starts at 10.3 (2026-11-17).
- Storybook 10.3 to 10.5 do not render any story with TypeScript 7 installed:
  the React preset loads `react-docgen-typescript`, which crashes. Developing
  against those versions needs TypeScript 5.
- The console warning "The 'ariaLabel' prop on 'PopoverProvider' will become
  mandatory in Storybook 11" comes from Storybook's own zoom tool, not from this
  addon.
- Storybook 11.0.1 (2026-12-03), in a copy with `storybook` and the
  `@storybook/*` packages at 11.0.1: the unit tests, the type check and
  `npm run test:e2e` pass (unit 21, e2e 46), in Chromium, Firefox and WebKit.
  What 11 changed:
  - `storybook/theming` gives TypeScript and Node only `create` and `themes`
    (its `types` condition comes first); the manager and browser bundlers still
    get `styled` and the rest. `storybook/theming/emotion` has everything but
    does not exist in 10. So the source keeps `storybook/theming`, and on 11 the
    check type checks with `paths` pointing it at `dist/theming/emotion.d.ts`
    and runs the Node tests with `node --conditions=browser`.
  - `match` no longer gets `tabId`: `src/story-view.ts` reads it without either
    version's types.
  - Sidebar items have a generated element id; `data-item-id` holds the story id
    in both versions.
  - `BROWSER_TARGETS` dropped Opera (chrome147, edge150, firefox152, safari26.5,
    ios26.5); a known CSS gap for a browser that is not a target is not judged.
  - The CLI ignores `--no-open`; use `BROWSER=none storybook dev --ci`.

### `npx storybook add`

- Checked on 2026-11-16 with Storybook 10.6.7, from a local registry (Verdaccio)
  with the built package, in a new React and Vite project, once with a plain
  `preview.ts` and once with CSF factories (`definePreview`). It installs
  `storybook-addon-text-settings@^<latest>`, adds the name to `addons` in
  `main.ts`, and with CSF factories adds
  `import * as … from 'storybook-addon-text-settings/preview'` to
  `definePreview`'s `addons`. Both projects built, type checked, and the addon
  worked in Chromium (toolbar button, popover, rules in the story from a link).
  The postinstall step runs only for Storybook's own addons.

### Storybook's manager and preview

- axe 4.14 skips everything inside the popover unless the scan changes the
  manager first: Storybook's `<html>` has `overflow: hidden` and no height, and
  the light popover is translucent over the preview iframe. `e2e/a11y.test.ts`
  says how it works around both (2026-11-19).
- `npm run storybook` does not hot-reload the manager (toolbar and popover):
  restart it after changing them. The preview reloads by itself.
- On a hot reload of the preview, the old module removes its channel listeners
  in `hot.dispose`; they used to pile up, one more per reload (found 2026-11-19
  by `npm run check:hmr`, which is run by hand, as in
  storybook-addon-image-resolution).
- The popover is only themed in the toolbar. The Panel stories wrap it in the
  light theme themselves, so dark mode can only be checked there.
- In the dev Storybook, a story's `play` check can fail because of your own
  toolbar settings (e.g. `Untouched` expects no style element). The test runs
  start clean.
- Storybook's `negativeText` is the same in both themes and falls to 3.08:1 on
  the dark popover. `ui.ts` uses its plain `negative` there (measured
  2026-11-16: errors 5.55:1 light, 4.94:1 dark).

- `updateGlobals` only sends the change to the preview. The manager's `globals`
  change when the preview sends them back, a moment later. A second change built
  on the rendered globals before then undid the first, so the manager builds on
  its own newest write (`src/latest.ts`). An e2e test makes two changes at once
  to keep it that way.
- For the same reason a switch or checkbox flips the newest state, not the
  rendered one: two quick clicks on one switch used to repeat the first change
  instead of undoing it (found 2026-11-19, as in
  storybook-addon-image-resolution). An e2e test clicks twice at once ("two
  quick toggles are not lost").
- The popover shows the newest write as well, not the rendered globals: the echo
  of "15" used to put the field back while the user was typing "150" (found
  2026-11-23, e2e test "typing is not undone by earlier values coming back").
- Before the preview has loaded, `updateGlobals` goes nowhere and the preview's
  first globals replace the change, so the toolbar button appears only once
  `previewInitialized` is set (an e2e test holds the preview back to check).
  That flag never goes back to false: a change made while the preview iframe
  reloads as a whole (for example after a change to `.storybook/preview.ts`) can
  still be lost.
- Storybook's URL format only lets keys and strings made of `[a-zA-Z0-9 _-]`
  through (plus numbers, booleans, `null`, dates and simple colours); anything
  else in a global is dropped from the link.
- The popover's rows are remounted on reset, to clear half-typed text. A test
  that holds a field from before a reset holds a detached element: look fields
  up again.

### Tests

- Vitest runs a decorator's effects before `play`; Storybook itself runs them
  after it. A story can pass in one and fail in the other, which is why
  `npm run test:e2e` runs every story again in the built Storybook.
- `userEvent.clear` followed by `type` leaves the old text in a built Storybook,
  in fields whose first value came from React. The stories use a `retype`
  helper. Typing by a real user is not affected.
- The manager tests depend on Storybook's own UI, so a Storybook upgrade can
  break them without the addon being wrong.
- The `UnreadableStylesheet` story needs a stylesheet from another origin. It
  loads one from the test server's other local name (`localhost` / `127.0.0.1`),
  from `staticDirs`. A `data:` stylesheet does not work: its rules are readable,
  and Vite turns a small imported asset into a `data:` address in a build.
- After a Playwright update, install its browsers by hand
  (`npx playwright install chromium firefox webkit`): `.npmrc` switches install
  scripts off, so they don't download by themselves.
- WebKit needs system libraries (`sudo npx playwright install-deps webkit`).
  After an Ubuntu release upgrade the cached build is for the old release:
  `npx playwright install --force webkit`.

### Limits of the root font measurement

- It finds the rule that decides the root size by briefly changing each
  candidate rule and putting it back. That is done in one script run, so nothing
  is painted in between.
- It runs again only while the font size setting is on, after the window or the
  page's styles have changed, and only if something the root size depends on is
  different. Styles are watched in the whole document (a story can render
  `<style>` and `<link>` in the body), any attribute of `<html>`, and a `<link>`
  stylesheet, or a `<style>` with `@import`, when it has loaded (2026-11-23;
  before, only `<head>` was watched, and a slow stylesheet was missed). A
  stylesheet changed only through the CSS object model (`insertRule`) is not
  noticed. Every resize measures again, as a breakpoint can switch the root
  between a relative and a fixed size without anything else changing
  (2026-11-23). A media query on something other than the window (such as
  `prefers-color-scheme`) that starts or stops applying is not noticed until
  something else changes.
- The sizes it tries are above 24px: Chromium clamps the computed size to the
  user's minimum font size (up to 24px in its settings), and a smaller one never
  showed on the root (2026-11-23, e2e test). Firefox clamps only when painting.
  WebKit's minimum is not checked: Playwright can't set it.
- An inline `!important` font size on `<html>` cannot be overridden. The popover
  says so.
- The addon's root rule uses `:root:root:root` to beat a page rule such as
  `:root { font-size: 62.5% !important }`. A page rule with more than that still
  wins.
- The popover is modal: a click outside only closes it and never reaches another
  control, and Tab stays inside.
