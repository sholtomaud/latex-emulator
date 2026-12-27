/** A few helpers for writing XML as text. Pure. */

/** Characters XML 1.0 doesn't allow, even escaped. */
const INVALID =
  // oxlint-disable-next-line no-control-regex
  /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g;

export function escapeXml(text: string): string {
  return text
    .replace(INVALID, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export type Attrs = Record<string, string | number | undefined>;

/**
 * One element. The content is XML already: text goes through escapeXml.
 * Attributes that are undefined are left out.
 */
export function x(tag: string, attrs: Attrs = {}, ...content: string[]) {
  const list = Object.entries(attrs)
    .filter(([, v]) => v !== undefined)
    .map(([k, v]) => ` ${k}="${escapeXml(String(v))}"`)
    .join('');
  const inner = content.join('');
  return inner ? `<${tag}${list}>${inner}</${tag}>` : `<${tag}${list}/>`;
}

export const XML_HEADER =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
