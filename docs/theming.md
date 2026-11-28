# Theming

Built-in themes: `aurum` (brand dark, default), `ivory` (brand light), `light`, `dark`, `material`, `fluent`, `bootstrap`, `high-contrast`, and the style themes `neumorphism`, `liquid-glass` and `claymorphism`. The style themes add depth with CSS scoped to `.agr-root[data-agr-theme="…"]`; their colours pass the same WCAG AA audit, liquid glass falls back to solid surfaces under `prefers-reduced-transparency` or without `backdrop-filter`, and all three drop their shadows in forced-colours mode.

Each theme is a coordinated token set (`ThemeTokens`) written to CSS custom properties on `.agr-root`
(`--agr-bg`, `--agr-fg`, `--agr-row-bg`, `--agr-header-bg`, `--agr-header-fg`, `--agr-accent`, `--agr-border`, …).
CSS variables are the source of truth: charts, Gantt and the demo shell read the same tokens.

```ts
grid.setTheme('dark');                                  // switch
grid.setTheme({ name: 'dark', accent: '#c9a227' });      // override tokens on a base theme
applyThemeVars(document.documentElement, THEMES.ivory); // theme your own UI with the same tokens
auditThemeContrast(tokens);                              // WCAG AA checks for the pairs the grid draws
```
Every built-in theme passes AA for row text, header text, text on accent, selected rows and muted text (unit-tested).
Use the Theme Studio page in the demo to edit tokens and copy the CSS.
