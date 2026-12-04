// Loads the addon from src/ (compiled by Storybook itself), or from dist/ for the
// pre-release smoke test: TEXT_SETTINGS_DIST=1 npm run storybook
import { fileURLToPath } from 'node:url';

const fromDist = process.env['TEXT_SETTINGS_DIST'] === '1';
const file = (name: string) =>
  fileURLToPath(
    new URL(
      fromDist ? `../dist/${name.replace(/\.tsx?$/, '')}.js` : `../src/${name}`,
      import.meta.url,
    ),
  );

export function managerEntries(entry: string[] = []) {
  return [...entry, file('manager.tsx')];
}

export function previewAnnotations(entry: string[] = []) {
  return [...entry, file('preview.ts')];
}
