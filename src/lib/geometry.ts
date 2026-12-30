import type { DirectionMode, NormalizedPoint, ZoneConfig } from '@/src/types/anpr';

const STORAGE_PREFIX = 'vahansight_zone_v1_';

export const DEFAULT_ROI_POLYGON: NormalizedPoint[] = [
  { x: 0.14, y: 0.24 },
  { x: 0.86, y: 0.24 },
  { x: 0.96, y: 0.94 },
  { x: 0.04, y: 0.94 },
];

export function createDefaultZoneConfig(
  entryLineY = 0.62,
  directionMode: DirectionMode = 'top-to-bottom-entry',
): ZoneConfig {
  return {
    entryLineY,
    exitLineY: Math.max(0.18, Math.min(0.86, Number((entryLineY > 0.5 ? entryLineY - 0.18 : entryLineY + 0.18).toFixed(3)))),
    dualLineEnabled: false,
    directionMode,
    roiPolygon: DEFAULT_ROI_POLYGON.map((p) => ({ ...p })),
    roiEnabled: false,
  };
}

/**
 * Ray-casting point-in-polygon check on normalized [0..1] coordinates.
 */
export function pointInPolygon(x: number, y: number, polygon: NormalizedPoint[]): boolean {
  if (polygon.length < 3) return true;
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i].x;
    const yi = polygon[i].y;
    const xj = polygon[j].x;
    const yj = polygon[j].y;

    const intersects =
      yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi || 1e-9) + xi;
    if (intersects) inside = !inside;
  }
  return inside;
}

export function loadZoneConfig(
  cameraId: string,
  fallbackEntryY = 0.62,
  fallbackDirection: DirectionMode = 'top-to-bottom-entry',
): ZoneConfig {
  const fallback = createDefaultZoneConfig(fallbackEntryY, fallbackDirection);
  try {
    const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${cameraId}`);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<ZoneConfig>;
    return {
      entryLineY:
        typeof parsed.entryLineY === 'number'
          ? Math.max(0.1, Math.min(0.9, parsed.entryLineY))
          : fallback.entryLineY,
      exitLineY:
        typeof parsed.exitLineY === 'number'
          ? Math.max(0.1, Math.min(0.9, parsed.exitLineY))
          : fallback.exitLineY,
      dualLineEnabled: Boolean(parsed.dualLineEnabled),
      directionMode:
        parsed.directionMode === 'bottom-to-top-entry' || parsed.directionMode === 'top-to-bottom-entry'
          ? parsed.directionMode
          : fallback.directionMode,
      roiPolygon:
        Array.isArray(parsed.roiPolygon) && parsed.roiPolygon.length >= 3
          ? parsed.roiPolygon
              .filter((p) => typeof p?.x === 'number' && typeof p?.y === 'number')
              .map((p) => ({
                x: Math.max(0, Math.min(1, p.x)),
                y: Math.max(0, Math.min(1, p.y)),
              }))
          : fallback.roiPolygon,
      roiEnabled: Boolean(parsed.roiEnabled),
    };
  } catch {
    return fallback;
  }
}

export function saveZoneConfig(cameraId: string, config: ZoneConfig): void {
  try {
    window.localStorage.setItem(`${STORAGE_PREFIX}${cameraId}`, JSON.stringify(config));
  } catch {
    // Ignore storage quota or private-mode errors silently
  }
}
