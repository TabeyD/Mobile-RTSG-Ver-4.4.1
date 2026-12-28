import { Vec2 } from '../types';

export type ElevationLevel = 0 | 1;

export interface ElevationPlateau {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  cornerRadius: number;
  elevation: 1;
}

export interface RampDefinition {
  id: string;
  /** Center of the ramp crossing the cliff edge */
  x: number;
  y: number;
  /** Width of the driveable ramp surface perpendicular to slope */
  width: number;
  /** Length of the ramp along the slope direction (from high ground to low ground) */
  length: number;
  /** Direction vector angle (radians) pointing DOWNHILL (from elevation 1 toward elevation 0) */
  angle: number;
}

export interface CliffWall {
  id: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  /** Full ridge thickness (impassable barrier with no walkable top) */
  thickness: number;
  seed?: number;
}

export interface MapResourceOffset {
  kind: 'ore' | 'gas';
  dx: number;
  dy: number;
  amount: number;
}

export interface MapBaseSite {
  id: number;
  x: number;
  y: number;
  kind: 'corner' | 'natural' | 'inner';
  elevation: ElevationLevel;
  /** Outward corner signs (+1/-1) so starting bases mirror symmetrically toward center */
  dirX: 1 | -1;
  dirY: 1 | -1;
  /** Explicit exact resource coordinates (optional; falls back to symmetric offsets if omitted) */
  resources?: Array<{
    kind: 'ore' | 'gas';
    x: number;
    y: number;
    amount: number;
  }>;
}

export interface MapRiverKnot {
  x: number;
  y: number;
  halfWidth: number;
}

export interface MapBridgeDef {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface MapRoadCurve {
  name: string;
  segments: Array<{
    p0: Vec2;
    p1: Vec2;
    p2: Vec2;
    p3: Vec2;
  }>;
}

export interface MapMesaDef {
  x: number;
  y: number;
  rx: number;
  ry: number;
  angle: number;
  seed: number;
}

export interface MapGroveDef {
  cx: number;
  cy: number;
  count: number;
  spread: number;
  palette: ReadonlyArray<0 | 1 | 2 | 3>;
}

export interface MapSentinelTreeDef {
  x: number;
  y: number;
  r: number;
  h: number;
  v: 0 | 1 | 2 | 3;
}

export interface MapDefinition {
  id: string;
  name: string;
  subtitle: string;
  players: number;
  width: number;
  height: number;
  theme: 'highland' | 'desert';
  cornerStarts: ReadonlyArray<MapBaseSite>;
  baseSites: ReadonlyArray<MapBaseSite>;
  elevations: ReadonlyArray<ElevationPlateau>;
  ramps: ReadonlyArray<RampDefinition>;
  cliffWalls: ReadonlyArray<CliffWall>;
  riverKnots: ReadonlyArray<MapRiverKnot>;
  bridges: ReadonlyArray<MapBridgeDef>;
  roads: ReadonlyArray<MapRoadCurve>;
  mesas: ReadonlyArray<MapMesaDef>;
  groves: ReadonlyArray<MapGroveDef>;
  sentinels: ReadonlyArray<MapSentinelTreeDef>;
  treeSeed: number;
}
