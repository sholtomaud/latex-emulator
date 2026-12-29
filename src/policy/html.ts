/**
 * The policy in the page (ADR 0065): written into index.html by
 * scripts/build-private.ts, with a CSP that names only what it allows, and
 * read back by boot.ts. In the page rather than beside it, so it can't
 * fail to load, works offline and changes with the CSP. Pure.
 */
import { LOCKED, allowedOrigins, parsePolicy } from './policy.ts';
import type { Policy } from './policy.ts';

export const POLICY_ID = 'latex-emulator-policy';

const CSP = /(http-equiv="Content-Security-Policy"\s+content=")([^"]*)(")/;
const BLOCK = new RegExp(
  `\\s*<script type="application/json" id="${POLICY_ID}">[^]*?</script>`
);

const directives = (csp: string) =>
  csp
    .split(';')
    .map((d) => d.trim())
    .filter(Boolean);

/** The connect-src of a page's CSP. */
export function connectSources(html: string): string[] {
  const connect = directives(CSP.exec(html)?.[2] ?? '').find((d) =>
    d.startsWith('connect-src ')
  );
  return connect?.split(/\s+/).slice(1) ?? [];
}

export function applyPolicy(html: string, policy: Policy): string {
  if (!CSP.test(html))
    throw new Error('The page has no Content-Security-Policy to narrow.');
  // '<' can't end the script element early.
  const json = JSON.stringify(policy).replace(/</g, '\\u003c');
  return html
    .replace(BLOCK, '')
    .replace(CSP, (_, before: string, csp: string, after: string) => {
      const others = directives(csp).filter(
        (d) => !/^(connect-src|form-action|base-uri) /.test(d)
      );
      const all = [
        ...others,
        ["connect-src 'self'", ...allowedOrigins(policy)].join(' '),
        // Neither falls back to default-src, and the app uses neither.
        "form-action 'none'",
        "base-uri 'none'",
      ];
      return `${before}${all.join('; ')};${after}`;
    })
    .replace(
      /\s*<title>/,
      (title) =>
        `\n    <script type="application/json" id="${POLICY_ID}">${json}</script>${title}`
    );
}

/** The policy in the page's block. One that can't be read allows nothing. */
export function readPolicyBlock(text: string): Policy {
  try {
    const read = parsePolicy(JSON.parse(text));
    return read.ok ? read.policy : LOCKED;
  } catch {
    return LOCKED;
  }
}
