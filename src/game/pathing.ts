import { BUILDING_SPECS, GRID_SIZE, GameState, Vec2 } from './types';
import {
  findContainingRamp,
  getElevationAt,
  isElevationTransitionAllowed,
  isPointInCliffWall,
  isPointInRampInterior,
  isPointNearCliffEdge,
} from './maps/elevation';

interface RiverPointDist {
  x: number;
  y: number;
  dist: number;
}

function closestPointOnSeg(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number
): RiverPointDist {
  const vx = x2 - x1;
  const vy = y2 - y1;
  const len2 = vx * vx + vy * vy;
  const t = len2 > 0 ? Math.max(0, Math.min(1, ((px - x1) * vx + (py - y1) * vy) / len2)) : 0;
  const cx = x1 + t * vx;
  const cy = y1 + t * vy;
  return { x: cx, y: cy, dist: Math.hypot(px - cx, py - cy) };
}

function isOnBridge(state: GameState, x: number, y: number, pad = 2): boolean {
  for (const br of state.bridges) {
    if (
      Math.abs(x - br.x) <= br.width * 0.5 + pad &&
      Math.abs(y - br.y) <= br.height * 0.5 - pad
    ) {
      return true;
    }
  }
  return false;
}

export function isWalkablePoint(
  state: GameState,
  x: number,
  y: number,
  unitRadius: number,
  ignoreBuildingId: number | null = null
): boolean {
  const pad = Math.max(6, unitRadius * 0.72);
  if (x < pad || x > state.width - pad || y < pad || y > state.height - pad) return false;

  for (const o of state.obstacles) {
    const rad = (o.rx + o.ry) * 0.48 + unitRadius * 0.85;
    const dx = x - o.x;
    const dy = y - o.y;
    if (dx * dx + dy * dy < rad * rad) return false;
  }

  // Impassable rocky cliff walls (no walkable top)
  if (isPointInCliffWall(state, x, y, unitRadius * 0.65)) {
    return false;
  }

  // Prevent ground units from clipping onto plateau cliff edges off-ramp
  if (isPointNearCliffEdge(state, x, y, unitRadius * 0.52)) {
    return false;
  }

  if (state.rivers.length > 0 && !isOnBridge(state, x, y, 2)) {
    for (const seg of state.rivers) {
      const cp = closestPointOnSeg(x, y, seg.x1, seg.y1, seg.x2, seg.y2);
      if (cp.dist < seg.halfWidth + unitRadius * 0.6) return false;
    }
  }

  for (const b of state.buildings) {
    if (ignoreBuildingId !== null && b.id === ignoreBuildingId) continue;
    const bRad = BUILDING_SPECS[b.kind].radius + unitRadius + 4;
    const dx = x - b.x;
    const dy = y - b.y;
    if (dx * dx + dy * dy < bRad * bRad) return false;
  }

  return true;
}

/**
 * Checks whether a straight line from (x1, y1) to (x2, y2) is clear of obstacles,
 * rivers, buildings, cliff rims, and off-center ramp cheeks.
 */
export function hasClearLine(
  state: GameState,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  unitRadius: number,
  ignoreBuildingId: number | null = null,
  requireSafeRampCenter = false
): boolean {
  const total = Math.hypot(x2 - x1, y2 - y1);
  if (total <= 16) {
    const e1 = getElevationAt(state, x1, y1);
    const e2 = getElevationAt(state, x2, y2);
    if (e1 !== e2 && requireSafeRampCenter) {
      const mx = (x1 + x2) * 0.5;
      const my = (y1 + y2) * 0.5;
      if (!isPointInRampInterior(state, mx, my, Math.max(12, unitRadius * 0.85))) return false;
    }
    return isElevationTransitionAllowed(state, x1, y1, x2, y2);
  }
  const step = Math.max(10, Math.min(18, unitRadius * 0.9));
  const count = Math.ceil(total / step);
  let prevX = x1;
  let prevY = y1;
  let prevElev = getElevationAt(state, x1, y1);
  const rampMargin = Math.max(14, unitRadius * 0.95);
  for (let i = 1; i <= count; i++) {
    const t = i / count;
    const px = x1 + (x2 - x1) * t;
    const py = y1 + (y2 - y1) * t;
    const curElev = getElevationAt(state, px, py);
    if (!isElevationTransitionAllowed(state, prevX, prevY, px, py)) return false;
    if (requireSafeRampCenter && curElev !== prevElev) {
      const mx = (prevX + px) * 0.5;
      const my = (prevY + py) * 0.5;
      if (!isPointInRampInterior(state, mx, my, rampMargin)) return false;
    }
    if (i < count && !isWalkablePoint(state, px, py, unitRadius, ignoreBuildingId)) return false;
    prevX = px;
    prevY = py;
    prevElev = curElev;
  }
  return true;
}

/** Cached clearance field so all units of similar radius route down the center of ramps & bridges. */
interface ClearanceField {
  key: string;
  cols: number;
  rows: number;
  walkable: Uint8Array; // 1 = walkable, 0 = blocked
  clearance: Uint8Array; // 0 = blocked, 1 = wall-adjacent, 2..4 = progressively wider open space
  elev: Uint8Array; // cached terrain elevation level per cell
  inRamp: Uint8Array; // 1 = cell sits on any ramp (allows elevation transition)
  inRampInterior: Uint8Array; // 1 = cell sits inside a ramp's safe interior corridor
  rampBias: Float32Array; // negative bonus for ramp centerline cells, positive penalty for ramp cheeks
}

const MAX_FIELD_CACHE = 8;
const fieldCache: ClearanceField[] = [];

function getClearanceField(
  state: GameState,
  unitRadius: number,
  ignoreBuildingId: number | null
): ClearanceField | null {
  // Only cache default (no ignored building) grids to keep cache tiny and hit rate high
  const cols = Math.ceil(state.width / GRID_SIZE);
  const rows = Math.ceil(state.height / GRID_SIZE);
  const totalCells = cols * rows;
  const rBucket = Math.round(unitRadius / 3) * 3;
  const key = `${state.mapId}:${state.width}x${state.height}:${state.obstacleVersion ?? 0}:${rBucket}`;

  if (ignoreBuildingId === null) {
    for (let i = 0; i < fieldCache.length; i++) {
      if (fieldCache[i].key === key) return fieldCache[i];
    }
  }

  const walkable = new Uint8Array(totalCells);
  const clearance = new Uint8Array(totalCells);
  const elev = new Uint8Array(totalCells);
  const inRamp = new Uint8Array(totalCells);
  const inRampInterior = new Uint8Array(totalCells);
  const rampBias = new Float32Array(totalCells);
  const queue = new Int32Array(totalCells);
  let qHead = 0;
  let qTail = 0;
  const rampMargin = Math.max(14, rBucket * 0.95);

  for (let r = 0; r < rows; r++) {
    const cy = (r + 0.5) * GRID_SIZE;
    for (let c = 0; c < cols; c++) {
      const cx = (c + 0.5) * GRID_SIZE;
      const idx = r * cols + c;
      elev[idx] = getElevationAt(state, cx, cy);
      if (isWalkablePoint(state, cx, cy, rBucket, ignoreBuildingId)) {
        walkable[idx] = 1;
        clearance[idx] = 255;
      } else {
        walkable[idx] = 0;
        clearance[idx] = 0;
        queue[qTail++] = idx;
      }

      // Guide squads toward the dead center of ramps and away from side cheeks
      const ramp = findContainingRamp(state, cx, cy, 18);
      if (ramp) {
        inRamp[idx] = 1;
        const cos = Math.cos(ramp.angle);
        const sin = Math.sin(ramp.angle);
        const dx = cx - ramp.x;
        const dy = cy - ramp.y;
        const across = Math.abs(-dx * sin + dy * cos);
        const halfW = Math.max(18, ramp.width * 0.5);
        if (across <= Math.max(8, halfW - rampMargin)) {
          inRampInterior[idx] = 1;
        }
        const norm = across / halfW; // 0 = center, 1 = cheek edge
        if (norm > 0.62) {
          rampBias[idx] = 1.6 + (norm - 0.62) * 3.2;
        } else if (norm < 0.34) {
          rampBias[idx] = -0.18;
        } else {
          rampBias[idx] = (norm - 0.34) * 1.1;
        }
      }
    }
  }

  // Multi-source BFS (4-neighbor Manhattan distance, capped at 4) for fast wall/cliff clearance field
  while (qHead < qTail) {
    const cur = queue[qHead++];
    const curD = clearance[cur];
    if (curD >= 4) continue;
    const cc = cur % cols;
    const cr = (cur - cc) / cols;
    const nextD = curD + 1;
    if (cc + 1 < cols && clearance[cur + 1] > nextD) {
      clearance[cur + 1] = nextD;
      queue[qTail++] = cur + 1;
    }
    if (cc - 1 >= 0 && clearance[cur - 1] > nextD) {
      clearance[cur - 1] = nextD;
      queue[qTail++] = cur - 1;
    }
    if (cr + 1 < rows && clearance[cur + cols] > nextD) {
      clearance[cur + cols] = nextD;
      queue[qTail++] = cur + cols;
    }
    if (cr - 1 >= 0 && clearance[cur - cols] > nextD) {
      clearance[cur - cols] = nextD;
      queue[qTail++] = cur - cols;
    }
  }

  const field: ClearanceField = { key, cols, rows, walkable, clearance, elev, inRamp, inRampInterior, rampBias };
  if (ignoreBuildingId === null) {
    fieldCache.unshift(field);
    if (fieldCache.length > MAX_FIELD_CACHE) fieldCache.pop();
  }
  return field;
}

/**
 * Ultra-fast O(distance_in_cells) grid-space supercover line-of-sight check
 * used inside Theta*'s inner loop and path smoothing (avoids world-space polygon raycasts).
 */
function hasGridClearLine(
  field: ClearanceField,
  c0: number,
  r0: number,
  c1: number,
  r1: number,
  requireSafeRampCenter: boolean
): boolean {
  const { cols, rows, walkable, elev, inRamp, inRampInterior } = field;
  let x = c0;
  let y = r0;
  const dx = Math.abs(c1 - c0);
  const dy = Math.abs(r1 - r0);
  const sx = c0 < c1 ? 1 : -1;
  const sy = r0 < r1 ? 1 : -1;
  let err = dx - dy;
  let prevIdx = y * cols + x;

  while (true) {
    const idx = y * cols + x;
    if (walkable[idx] !== 1) return false;
    if (idx !== prevIdx) {
      const ePrev = elev[prevIdx];
      const eCur = elev[idx];
      if (ePrev !== eCur) {
        if (inRamp[prevIdx] !== 1 && inRamp[idx] !== 1) return false;
        if (requireSafeRampCenter && inRampInterior[prevIdx] !== 1 && inRampInterior[idx] !== 1) {
          return false;
        }
      }
      prevIdx = idx;
    }
    if (x === c1 && y === r1) return true;
    const e2 = err << 1;
    const stepX = e2 > -dy;
    const stepY = e2 < dx;
    // Prevent cutting diagonally between two blocked orthogonal cells
    if (stepX && stepY) {
      const ix1 = y * cols + (x + sx);
      const ix2 = (y + sy) * cols + x;
      if (x + sx < 0 || x + sx >= cols || y + sy < 0 || y + sy >= rows) return false;
      if (walkable[ix1] !== 1 || walkable[ix2] !== 1) return false;
    }
    if (stepX) {
      err -= dy;
      x += sx;
    }
    if (stepY) {
      err += dx;
      y += sy;
    }
    if (x < 0 || x >= cols || y < 0 || y >= rows) return false;
  }
}

/** Lightweight binary min-heap keyed by priority array for Theta-Star / A*. */
class MinHeap {
  private items: number[] = [];
  constructor(private readonly score: Float32Array) {}

  get size(): number {
    return this.items.length;
  }

  push(node: number): void {
    const items = this.items;
    items.push(node);
    let idx = items.length - 1;
    while (idx > 0) {
      const parent = (idx - 1) >> 1;
      if (this.score[items[idx]] >= this.score[items[parent]]) break;
      const tmp = items[idx];
      items[idx] = items[parent];
      items[parent] = tmp;
      idx = parent;
    }
  }

  pop(): number {
    const items = this.items;
    const top = items[0];
    const last = items.pop()!;
    if (items.length > 0) {
      items[0] = last;
      let idx = 0;
      const n = items.length;
      while (true) {
        let smallest = idx;
        const left = (idx << 1) + 1;
        const right = left + 1;
        if (left < n && this.score[items[left]] < this.score[items[smallest]]) smallest = left;
        if (right < n && this.score[items[right]] < this.score[items[smallest]]) smallest = right;
        if (smallest === idx) break;
        const tmp = items[idx];
        items[idx] = items[smallest];
        items[smallest] = tmp;
        idx = smallest;
      }
    }
    return top;
  }
}

const NEIGHBORS: ReadonlyArray<readonly [number, number, number]> = [
  [1, 0, 1],
  [-1, 0, 1],
  [0, 1, 1],
  [0, -1, 1],
  [1, 1, Math.SQRT2],
  [1, -1, Math.SQRT2],
  [-1, 1, Math.SQRT2],
  [-1, -1, Math.SQRT2],
];

/**
 * Computes obstacle-, river-, building-, and ramp-centerline-aware any-angle waypoints
 * using Clearance-Weighted Theta* on the 40px map grid.
 * Returns an empty array if the straight line is already clear with safe ramp margin.
 */
export function findPath(
  state: GameState,
  startX: number,
  startY: number,
  goalX: number,
  goalY: number,
  unitRadius: number,
  ignoreBuildingId: number | null = null,
  maxExpansions = 2600
): Vec2[] {
  const distGoal = Math.hypot(goalX - startX, goalY - startY);
  if (distGoal < GRID_SIZE * 0.85) return [];

  const goalWalkable = isWalkablePoint(state, goalX, goalY, unitRadius, ignoreBuildingId);

  // Fast straight-line path only when destination is reachable AND crosses any ramp cleanly through its interior
  if (
    goalWalkable &&
    hasClearLine(state, startX, startY, goalX, goalY, unitRadius, ignoreBuildingId, true)
  ) {
    return [];
  }

  const field = getClearanceField(state, unitRadius, ignoreBuildingId);
  const cols = field ? field.cols : Math.ceil(state.width / GRID_SIZE);
  const rows = field ? field.rows : Math.ceil(state.height / GRID_SIZE);
  const totalCells = cols * rows;

  const toCol = (x: number) => Math.max(0, Math.min(cols - 1, Math.floor(x / GRID_SIZE)));
  const toRow = (y: number) => Math.max(0, Math.min(rows - 1, Math.floor(y / GRID_SIZE)));
  const cellCenterX = (c: number) => (c + 0.5) * GRID_SIZE;
  const cellCenterY = (r: number) => (r + 0.5) * GRID_SIZE;

  const sCol = toCol(startX);
  const sRow = toRow(startY);
  const gCol = toCol(goalX);
  const gRow = toRow(goalY);

  const isCellWalkable = (c: number, r: number): boolean => {
    if (c < 0 || c >= cols || r < 0 || r >= rows) return false;
    const idx = r * cols + c;
    if (field) return field.walkable[idx] === 1;
    return isWalkablePoint(state, cellCenterX(c), cellCenterY(r), unitRadius, ignoreBuildingId);
  };

  // Find nearest walkable start/goal cells in case unit starts clipped or goal sits inside a building/cliff/river
  const findNearestWalkable = (col: number, row: number, maxRad = 12): [number, number] | null => {
    if (isCellWalkable(col, row)) return [col, row];
    for (let rad = 1; rad <= maxRad; rad++) {
      let bestC = -1;
      let bestR = -1;
      let bestD2 = Infinity;
      for (let dr = -rad; dr <= rad; dr++) {
        for (let dc = -rad; dc <= rad; dc++) {
          if (Math.abs(dc) !== rad && Math.abs(dr) !== rad) continue;
          const nc = col + dc;
          const nr = row + dr;
          if (!isCellWalkable(nc, nr)) continue;
          const d2 = dc * dc + dr * dr;
          if (d2 < bestD2) {
            bestD2 = d2;
            bestC = nc;
            bestR = nr;
          }
        }
      }
      if (bestC >= 0) return [bestC, bestR];
    }
    return null;
  };

  const startCell = findNearestWalkable(sCol, sRow, 8);
  const goalCell = findNearestWalkable(gCol, gRow, 12);
  if (!startCell || !goalCell) return [];
  const [sc, sr] = startCell;
  const [gc, gr] = goalCell;
  if (sc === gc && sr === gr) return [];

  const gScore = new Float32Array(totalCells);
  gScore.fill(Infinity);
  const fScore = new Float32Array(totalCells);
  fScore.fill(Infinity);
  const cameFrom = new Int32Array(totalCells);
  cameFrom.fill(-1);
  const closed = new Uint8Array(totalCells);

  // Euclidean heuristic keeps Theta* admissible and smooth for any-angle headings
  const heuristic = (c: number, r: number): number => Math.hypot(c - gc, r - gr);

  const startIdx = sr * cols + sc;
  const goalIdx = gr * cols + gc;
  gScore[startIdx] = 0;
  fScore[startIdx] = heuristic(sc, sr);

  const open = new MinHeap(fScore);
  open.push(startIdx);

  let bestIdx = startIdx;
  let bestH = heuristic(sc, sr);
  let expanded = 0;
  let reached = false;

  while (open.size > 0 && expanded < maxExpansions) {
    const cur = open.pop();
    if (closed[cur]) continue;
    closed[cur] = 1;
    expanded += 1;

    if (cur === goalIdx) {
      reached = true;
      bestIdx = cur;
      break;
    }

    const cc = cur % cols;
    const cr = (cur - cc) / cols;
    const hCur = heuristic(cc, cr);
    if (hCur < bestH) {
      bestH = hCur;
      bestIdx = cur;
    }

    const parent = cameFrom[cur];
    const pc = parent >= 0 ? parent % cols : -1;
    const pr = parent >= 0 ? (parent - pc) / cols : -1;
    const curG = gScore[cur];
    const curWx = cellCenterX(cc);
    const curWy = cellCenterY(cr);

    for (let i = 0; i < NEIGHBORS.length; i++) {
      const [dc, dr, stepCost] = NEIGHBORS[i];
      const nc = cc + dc;
      const nr = cr + dr;
      if (nc < 0 || nc >= cols || nr < 0 || nr >= rows) continue;
      const nIdx = nr * cols + nc;
      if (closed[nIdx]) continue;
      if (!isCellWalkable(nc, nr)) continue;

      const nWx = cellCenterX(nc);
      const nWy = cellCenterY(nr);

      // Enforce ramp-only transitions between high ground and low ground using O(1) cached grid lookup
      if (field) {
        if (field.elev[cur] !== field.elev[nIdx] && field.inRamp[cur] !== 1 && field.inRamp[nIdx] !== 1) {
          continue;
        }
      } else if (!isElevationTransitionAllowed(state, curWx, curWy, nWx, nWy)) {
        continue;
      }

      // Prevent squeezing diagonally between two blocked orthogonal cells
      if (dc !== 0 && dr !== 0) {
        if (!isCellWalkable(cc + dc, cr) || !isCellWalkable(cc, cr + dr)) continue;
      }

      // Strong clearance-aware & ramp-centerline cost keeps units away from ramp cheeks & cliff lips
      let cellPenalty = 0;
      if (field) {
        const cl = field.clearance[nIdx];
        if (cl <= 1) cellPenalty += 0.58;
        else if (cl === 2) cellPenalty += 0.14;
        cellPenalty += field.rampBias[nIdx];
      }

      let bestParent = cur;
      let tentativeG = Math.max(curG + 0.05, curG + stepCost + cellPenalty);

      // Theta* any-angle shortcutting from cur's parent directly to neighbor using fast O(1)-step grid LOS
      if (
        field &&
        parent >= 0 &&
        parent !== nIdx &&
        field.rampBias[nIdx] <= 0.2 &&
        field.clearance[nIdx] >= 2
      ) {
        const directDist = Math.hypot(nc - pc, nr - pr);
        const directG = Math.max(
          gScore[parent] + 0.05,
          gScore[parent] + directDist + Math.max(0, cellPenalty) * 0.65
        );
        if (
          directG < tentativeG &&
          directDist <= 9.5 &&
          hasGridClearLine(field, pc, pr, nc, nr, true)
        ) {
          bestParent = parent;
          tentativeG = directG;
        }
      }

      if (tentativeG < gScore[nIdx]) {
        cameFrom[nIdx] = bestParent;
        gScore[nIdx] = tentativeG;
        fScore[nIdx] = tentativeG + heuristic(nc, nr);
        open.push(nIdx);
      }
    }
  }

  const endIdx = reached ? goalIdx : bestIdx;
  if (endIdx === startIdx) return [];

  const raw: Vec2[] = [];
  let cursor = endIdx;
  let guard = 0;
  while (cursor !== -1 && cursor !== startIdx && guard++ < totalCells) {
    const cc = cursor % cols;
    const cr = (cursor - cc) / cols;
    raw.push({ x: cellCenterX(cc), y: cellCenterY(cr) });
    cursor = cameFrom[cursor];
  }
  raw.reverse();
  if (raw.length === 0) return [];

  // Only replace the very last waypoint with the exact goal coordinate when it is genuinely walkable
  if (reached && goalWalkable) {
    raw[raw.length - 1] = { x: goalX, y: goalY };
  }

  // Final conservative line-of-sight pass using fast grid-space check (fallback to world check only without field)
  const smoothed: Vec2[] = [];
  let anchorC = toCol(startX);
  let anchorR = toRow(startY);
  let anchorX = startX;
  let anchorY = startY;
  let i = 0;
  while (i < raw.length) {
    let farthest = i;
    for (let j = raw.length - 1; j > i; j--) {
      const targetPt = raw[j];
      const clear = field
        ? hasGridClearLine(field, anchorC, anchorR, toCol(targetPt.x), toRow(targetPt.y), true)
        : hasClearLine(
            state,
            anchorX,
            anchorY,
            targetPt.x,
            targetPt.y,
            unitRadius,
            ignoreBuildingId,
            true
          );
      if (clear) {
        farthest = j;
        break;
      }
    }
    const nextPt = raw[farthest];
    smoothed.push(nextPt);
    anchorX = nextPt.x;
    anchorY = nextPt.y;
    anchorC = toCol(nextPt.x);
    anchorR = toRow(nextPt.y);
    i = farthest + 1;
  }

  return smoothed;
}
