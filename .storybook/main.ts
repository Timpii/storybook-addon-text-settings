import type { StorybookConfig } from '@storybook/react-vite';

const config: StorybookConfig = {
  addons: ['./local-preset.ts'],
  framework: '@storybook/react-vite',
  // For the story that needs a stylesheet from another origin.
  staticDirs: ['../stories/fixtures'],
  stories: ['../stories/**/*.stories.@(ts|tsx)'],
};

export default config;
