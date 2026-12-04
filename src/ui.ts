// The popover's styled parts, and the toolbar button's look.
import type { CSSObject, StorybookTheme } from 'storybook/theming';
import { styled } from 'storybook/theming';

// The Theme type is not augmented with Storybook's theme under nodenext, so say it here.
// Component props come along for styles that depend on them. The same in all three addons.
export const themed =
  <P extends object = object>(fn: (theme: StorybookTheme, props: P) => CSSObject) =>
  ({ theme, ...props }: P & { theme?: unknown }) =>
    fn(theme as StorybookTheme, props as unknown as P);

/**
 * Storybook's `negativeText` is made for light backgrounds: on the dark theme's popover
 * it falls below 4.5:1. Its plain `negative` reads well there.
 */
const errorColor = (theme: StorybookTheme) =>
  theme['base'] === 'dark' ? theme.color.negative : theme.color.negativeText;

export const Wrapper = styled.div(
  themed((theme) => ({
    // A switch keeps its own width in the column.
    '& > button': { alignSelf: 'flex-start' },
    '& p': { lineHeight: 1.4, margin: 0 },
    boxSizing: 'border-box',
    color: theme.color.defaultText,
    display: 'flex',
    flexDirection: 'column',
    fontSize: theme.typography.size.s2,
    gap: 10,
    maxHeight: '75vh',
    maxWidth: '90vw',
    overflowY: 'auto',
    padding: 12,
    width: 320,
  })),
);

/** The settings' rows share its columns: checkbox and name, field, unit. */
export const Settings = styled.div({
  alignItems: 'center',
  columnGap: 8,
  display: 'grid',
  gridTemplateColumns: 'max-content 1fr auto',
  rowGap: 10,
});

export const Row = styled.div({
  alignItems: 'center',
  display: 'grid',
  gridColumn: '1 / -1',
  gridTemplateColumns: 'subgrid',
  // Room between the row and the messages under it.
  rowGap: 4,
});

/** A setting's checkbox and name. */
export const CheckLabel = styled.label({
  alignItems: 'center',
  display: 'flex',
  gap: 6,
  whiteSpace: 'nowrap',
});

export const Unit = styled.span(
  themed((theme) => ({
    color: theme.barTextColor,
    minWidth: 18,
  })),
);

export const FieldCell = styled.div({ gridColumn: 1 });

export const Hint = styled.p(
  themed((theme) => ({
    color: theme.barTextColor,
    fontSize: theme.typography.size.s1,
    gridColumn: '1 / -1',
  })),
);

export const ErrorText = styled.p(
  themed((theme) => ({
    color: errorColor(theme),
    fontSize: theme.typography.size.s1,
    gridColumn: '1 / -1',
  })),
);

export const Notice = styled.p(
  themed((theme) => ({
    border: `1px solid ${theme.appBorderColor}`,
    borderRadius: theme.appBorderRadius,
    padding: 8,
  })),
);

export const Heading = styled.h2(
  themed((theme) => ({
    border: 0,
    fontSize: 'inherit',
    fontWeight: theme.typography.weight.bold,
    lineHeight: 'inherit',
    margin: 0,
    padding: '0 0 2px',
  })),
);

const visuallyHidden: CSSObject = {
  border: 0,
  clipPath: 'inset(50%)',
  height: 1,
  margin: -1,
  overflow: 'hidden',
  padding: 0,
  position: 'absolute',
  whiteSpace: 'nowrap',
  width: 1,
};

/** Text for screen readers only, inside visible text. */
export const VisuallyHidden = styled.span(visuallyHidden);

export const Status = styled.div({
  // Without a notice it holds only the hidden announcement: out of the flow, so that it
  // adds no gap, but still in the page as a live region.
  '&:not(:has(> p))': { position: 'absolute' },
  display: 'flex',
  flexDirection: 'column',
  gap: 10,
});
export const Buttons = styled.div({ display: 'flex', flexWrap: 'wrap', gap: '4px 12px' });

/** The toolbar button: Storybook's own highlighted look. */
export function toolButtonStyles(theme: StorybookTheme): CSSObject {
  return {
    '&[data-active="true"]': {
      background: theme.background.hoverable,
      color: theme.color.secondary,
    },
  };
}
