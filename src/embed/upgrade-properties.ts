/**
 * A host may set a property on the element before its definition loads
 * (the embed is loaded on demand). That value sits on the instance and
 * hides the class's setter: take it off and set it again through the setter.
 */
export function upgradeProperties(el: object, names: string[]): void {
  const own = el as Record<string, unknown>;
  for (const name of names) {
    if (!Object.prototype.hasOwnProperty.call(el, name)) continue;
    const value = own[name];
    delete own[name];
    own[name] = value;
  }
}
