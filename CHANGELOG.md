# Changelog

## 1.0.1

Minor release just to test release pipeline. Cleaned up README a bit.

## 1.0.0

First release. The shape of the `textSettings` global follows semantic
versioning: an incompatible change comes with a new major version.

- Works with Storybook 10 (10.3 or later) and Storybook 11.
- Toolbar button and popover with a master switch and five settings: font size,
  line height, letter spacing, word spacing and paragraph spacing.
- Font size simulates the browser's text size setting, keeping the project's own
  root font size as the starting point, and reports a fixed root size.
- Text spacing uses the same rules as the WCAG text spacing bookmarklet.
- Settings live in the `textSettings` global (shareable by URL); per-story
  defaults and opt-out through `parameters.textSettings`.
- The root font size is found in `@import`ed and script-made stylesheets and in
  a `font` shorthand with a variable, is scaled past the page's own
  `!important`, and is measured again when the window or the page's styles
  change.
- The popover says when the page's own `!important` keeps the root font size
  from changing.
- Values are limited to 0.01–1000. Reset can be undone.
