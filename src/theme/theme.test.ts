import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { editorColors, parseTheme, themeProperties } from './theme.ts';

const hex = (c: string) => (/^#[0-9a-f]{6}$/.test(c) ? c : null);

describe('a host’s theme (#304)', () => {
  test('its colours set the app’s properties', () => {
    const theme = parseTheme(
      {
        scheme: 'dark',
        colors: { background: '#1a1a19', accent: '#3987e5', text: undefined },
        fontFamily: 'Inter, sans-serif',
      },
      hex
    );
    assert.deepEqual(themeProperties(theme), {
      '--boba-bg': '#1a1a19',
      '--boba-nav-bg': '#1a1a19',
      '--boba-accent': '#3987e5',
      '--boba-accent-hover': '#3987e5',
      '--boba-primary': '#3987e5',
      '--app-font': 'Inter, sans-serif',
    });
    assert.deepEqual(editorColors(theme), {
      'editor.background': '#1a1a19',
      'editorGutter.background': '#1a1a19',
      focusBorder: '#3987e5',
    });
  });

  test('light or dark alone is enough', () => {
    const theme = parseTheme({ scheme: 'light' }, hex);
    assert.deepEqual(themeProperties(theme), {});
    assert.deepEqual(editorColors({ scheme: 'light' }), {});
  });

  test('anything else is refused, saying what is wrong', () => {
    const refused = (given: unknown, why: RegExp) =>
      assert.throws(() => parseTheme(given, hex), why);
    refused(null, /scheme/);
    refused({ scheme: 'sepia' }, /scheme/);
    refused({ scheme: 'dark', colors: { toString: '#000000' } }, /no colour/);
    refused({ scheme: 'dark', colors: { text: 'url(x)' } }, /text is not/);
    refused({ scheme: 'dark', colors: { text: 3 } }, /text is not/);
    refused({ scheme: 'dark', fontFamily: 3 }, /fontFamily/);
  });
});

test('dark is the same by the system’s setting and by the host’s', () => {
  const css = readFileSync(
    new URL('../styles/app.css', import.meta.url),
    'utf8'
  );
  const block = (selector: string) => {
    const at = css.indexOf(`${selector} {`);
    assert.ok(at > 0, selector);
    return css
      .slice(css.indexOf('{', at) + 1, css.indexOf('}', at))
      .trim()
      .split(/\s*\n\s*/);
  };
  assert.deepEqual(
    block(":root:not([data-scheme='light'])"),
    block(":root[data-scheme='dark']")
  );
});
