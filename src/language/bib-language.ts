/** Colours for .bib files. Pure data. */
import type { languages } from 'monaco-editor';

export const BIB_LANGUAGE_ID = 'bibtex';

export const bibMonarch: languages.IMonarchLanguage = {
  tokenizer: {
    root: [
      [/@\s*comment\b/i, 'comment'],
      [/(@\s*[A-Za-z]+)(\s*[{(]\s*)([^\s,={}()"]+)?/, ['keyword', '', 'type']],
      [/([A-Za-z][\w-]*)(\s*=)/, ['variable', '']],
      [/\{/, { token: 'string', next: '@braces' }],
      [/"/, { token: 'string', next: '@quotes' }],
      [/\d+/, 'number'],
    ],
    braces: [
      [/[^{}]+/, 'string'],
      [/\{/, { token: 'string', next: '@push' }],
      [/\}/, { token: 'string', next: '@pop' }],
    ],
    quotes: [
      [/[^"{]+/, 'string'],
      [/\{/, { token: 'string', next: '@braces' }],
      [/"/, { token: 'string', next: '@pop' }],
    ],
  },
};
