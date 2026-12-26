/** Test helper: reads the custom properties each theme declares in `tokens.css`. */

export type Theme = 'matte' | 'oled' | 'light';

export function parseThemeBlock(css: string, theme: Theme): Record<string, string> {
  const withoutComments = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const rulePattern = /([^{}]+)\{([^{}]*)\}/g;
  const declarations: Record<string, string> = {};

  for (const match of withoutComments.matchAll(rulePattern)) {
    const selector = (match[1] ?? '').trim();
    const body = match[2] ?? '';
    const isThemeBlock =
      selector.includes(`[data-theme='${theme}']`) ||
      selector.includes(`[data-theme="${theme}"]`) ||
      (theme === 'matte' && /(^|,)\s*:root\s*(,|$)/.test(selector));
    if (!isThemeBlock) {
      continue;
    }

    for (const declaration of body.matchAll(/(--[a-z-]+)\s*:\s*([^;]+);/g)) {
      const name = declaration[1];
      const value = (declaration[2] ?? '').trim();
      if (name !== undefined) {
        declarations[name] = value;
      }
    }
  }

  return declarations;
}
