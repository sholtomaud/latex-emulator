import type { ClassLayout } from '../latex/classes/layout.ts';

const TEX_POINT = 72 / 72.27;

/**
 * IEEEtran.cls \IEEEquantizevspace: the space under a title `height` tall
 * that makes the two a whole number of lines. It is the nearest such space
 * to the nominal one that isn't under the least. All in bp, but for the
 * class's own lengths, which are TeX points.
 */
export function titleGapBp(
  height: number,
  gap: NonNullable<ClassLayout['titleGap']>,
  baselineskip: number
): number {
  const line = baselineskip * TEX_POINT;
  const nominal = gap.nominal * TEX_POINT;
  let space = Math.round((height + nominal) / line) * line - height;
  if (space < gap.min * TEX_POINT) space += line;
  return Math.round(space * 1000) / 1000;
}
