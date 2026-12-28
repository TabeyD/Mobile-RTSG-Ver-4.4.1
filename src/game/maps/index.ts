import { GRAND_FRONTIER_MAP } from './grandFrontier';
import { HIGHLAND_BASIN_MAP } from './ironBasin';
import { CITADEL_CROSSROADS_MAP } from './openCrossroads';
import { MapDefinition } from './types';

export * from './types';
export * from './elevation';
export * from './ironBasin';
export { CITADEL_CROSSROADS_MAP } from './openCrossroads';
export { GRAND_FRONTIER_MAP } from './grandFrontier';

export const DEFAULT_MAP_ID = 'highland_basin';

export const MAPS: Record<string, MapDefinition> = {
  [HIGHLAND_BASIN_MAP.id]: HIGHLAND_BASIN_MAP,
  [CITADEL_CROSSROADS_MAP.id]: CITADEL_CROSSROADS_MAP,
  [GRAND_FRONTIER_MAP.id]: GRAND_FRONTIER_MAP,
};

export function listMaps(): MapDefinition[] {
  return [HIGHLAND_BASIN_MAP, CITADEL_CROSSROADS_MAP, GRAND_FRONTIER_MAP];
}

export function getMapById(mapId?: string | null): MapDefinition {
  if (mapId && MAPS[mapId]) return MAPS[mapId];
  return HIGHLAND_BASIN_MAP;
}
