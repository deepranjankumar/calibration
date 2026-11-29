/**
 * Formats an anatomical region with an optional laterality prefix while
 * avoiding duplicated labels such as "RIGHT RIGHT KNEE" when the region name
 * already includes the side.
 */
export function formatRegionLabel(region?: string | null, side?: string | null): string {
  const cleanRegion = (region || '').trim().replace(/_/g, ' ');
  const cleanSide = (side || '').trim();
  if (!cleanRegion) return cleanSide;
  if (!cleanSide || cleanRegion.toUpperCase().startsWith(cleanSide.toUpperCase())) {
    return cleanRegion;
  }
  return `${cleanSide} ${cleanRegion}`;
}
