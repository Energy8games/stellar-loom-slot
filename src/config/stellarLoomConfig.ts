/**
 * Stellar Loom — Game Configuration
 * Radial grid: 4 rings × 8 sectors = 32 cells
 * Adjacency-based wins (orbital + radial), gravity cascade toward center
 */

export const NUM_RINGS = 4;
export const NUM_SECTORS = 8;
export const TOTAL_CELLS = NUM_RINGS * NUM_SECTORS; // 32

export const DESIGN_WIDTH = 1080;
export const DESIGN_HEIGHT = 1080;

/* ─── Symbols ─────────────────────────────────────────────── */
export interface SymbolDef {
  id: number;
  name: string;
  tier: 'low' | 'high' | 'wild' | 'scatter';
  weight: number;
  alias: string;       // sprite asset alias
  color: number;       // hex color fallback
}

export const SYMBOLS: SymbolDef[] = [
  { id: 1, name: 'Ice Crystal',     tier: 'low',     weight: 18, alias: 'sym_ice',     color: 0x44aaff },
  { id: 2, name: 'Cosmic Ore',      tier: 'low',     weight: 18, alias: 'sym_ore',     color: 0xff6633 },
  { id: 3, name: 'Plasma Clump',    tier: 'low',     weight: 18, alias: 'sym_plasma',  color: 0x44ff88 },
  { id: 4, name: 'Terra Planet',    tier: 'high',    weight: 8,  alias: 'sym_terra',   color: 0x2288ff },
  { id: 5, name: 'Gas Giant',       tier: 'high',    weight: 8,  alias: 'sym_gas',     color: 0xaa44ff },
  { id: 6, name: 'Pulsar',          tier: 'high',    weight: 5,  alias: 'sym_pulsar',  color: 0xffdd00 },
  { id: 7, name: 'Comet (Wild)',    tier: 'wild',    weight: 3,  alias: 'sym_wild',    color: 0xffd700 },
  { id: 8, name: 'Quasar Shard',    tier: 'scatter', weight: 2,  alias: 'sym_scatter', color: 0xff44ff },
];

export const TOTAL_WEIGHT = SYMBOLS.reduce((s, sym) => s + sym.weight, 0);
export const ALL_SYMBOL_IDS = SYMBOLS.map(s => s.alias);
export const WILD_ID = 7;
export const SCATTER_ID = 8;
export const LOW_IDS = [1, 2, 3];

/* ─── Payouts — adjacency cluster size × bet ─────────────── */
export const CLUSTER_PAYOUTS: Record<number, Record<number, number>> = {
  // symbolId: { clusterSize: multiplier }
  1: { 3: 0.3, 4: 0.5, 5: 1, 6: 2, 7: 3, 8: 5 },       // Ice Crystal
  2: { 3: 0.3, 4: 0.5, 5: 1, 6: 2, 7: 3, 8: 5 },       // Cosmic Ore
  3: { 3: 0.3, 4: 0.5, 5: 1, 6: 2, 7: 3, 8: 5 },       // Plasma Clump
  4: { 3: 1, 4: 2, 5: 4, 6: 8, 7: 12, 8: 20 },          // Terra Planet
  5: { 3: 1.5, 4: 3, 5: 6, 6: 10, 7: 15, 8: 25 },       // Gas Giant
  6: { 3: 2, 4: 4, 5: 8, 6: 15, 7: 25, 8: 50 },         // Pulsar
};

/* ─── Singularity Multiplier progression ──────────────────── */
export const MULTIPLIER_STEPS = [1, 2, 3, 5, 10, 15, 25, 50];

/* ─── Random modifiers ───────────────────────────────────── */
export const TIME_SHIFT_CHANCE = 0.15;
export const SUPERNOVA_CHANCE = 0.05;

/* ─── Free Spins ─────────────────────────────────────────── */
export const FREE_SPINS_TRIGGER = 3;   // scatter count
export const FREE_SPINS_COUNT = 10;
export const FREE_SPINS_MAX = 50;

/* ─── RTP & limits ───────────────────────────────────────── */
export const TARGET_RTP = 0.965;
export const TARGET_RTP_MIN = 0.96;
export const TARGET_RTP_MAX = 0.97;
export const MAX_WIN_MULTIPLIER = 5000;
export const MAX_CASCADES = 8;
export const BET_STEPS = [0.20, 0.40, 0.60, 1.0, 2.0, 4.0, 8.0, 10.0, 20.0, 40.0, 100.0];

/* Cascade continuation probability by depth (index 0 = allow cascade 2, etc.) */
export const CASCADE_CONTINUE_BASE = [0.15, 0.08, 0.04, 0.02, 0.01];
export const CASCADE_CONTINUE_FREE = [0.30, 0.15, 0.08, 0.04, 0.02];

/* Hit rate control: probability that a spin's initial grid allows clusters */
export const HIT_RATE_BASE = 0.125;
export const HIT_RATE_FREE = 0.68;

/* ─── Bonus frequency (safety net — natural triggers drive RTP) ─── */
export const BONUS_SPINS_MIN = 250;
export const BONUS_SPINS_MAX = 350;

/* ─── Helpers ────────────────────────────────────────────── */
export function getWeightedRandomSymbol(excludeScatter = false): number {
  const pool = excludeScatter ? SYMBOLS.filter(s => s.id !== SCATTER_ID) : SYMBOLS;
  const totalW = pool.reduce((s, sym) => s + sym.weight, 0);
  let r = Math.random() * totalW;
  for (const sym of pool) {
    r -= sym.weight;
    if (r <= 0) return sym.id;
  }
  return pool[pool.length - 1].id;
}

export function getSymbolDef(id: number): SymbolDef | undefined {
  return SYMBOLS.find(s => s.id === id);
}
/** Generate grid with hit rate control */
export function makeControlledGrid(allowHit: boolean): number[][] {
  if (allowHit) {
    // Normal random grid — clusters form naturally
    return Array.from({ length: NUM_RINGS }, () =>
      Array.from({ length: NUM_SECTORS }, () => getWeightedRandomSymbol())
    );
  }
  // Validated anti-cluster grid — retry if clusters leak through
  for (let attempt = 0; attempt < 10; attempt++) {
    const grid = _makeAntiClusterGrid();
    if (findClusters(grid).length === 0) return grid;
  }
  return _makeAntiClusterGrid(); // fallback
}

function _makeAntiClusterGrid(): number[][] {
  const grid: number[][] = [];
  for (let r = 0; r < NUM_RINGS; r++) {
    grid[r] = [];
    for (let s = 0; s < NUM_SECTORS; s++) {
      const avoid = new Set<number>();
      avoid.add(WILD_ID); // no wilds in dead grids
      for (const [nr, ns] of getNeighbors(r, s)) {
        const nSym = grid[nr]?.[ns];
        if (nSym !== undefined && nSym !== 0 && nSym !== SCATTER_ID) avoid.add(nSym);
      }
      let sym = getWeightedRandomSymbol(true);
      for (let i = 0; i < 20 && avoid.has(sym); i++) {
        sym = getWeightedRandomSymbol(true);
      }
      grid[r][s] = sym;
    }
  }
  return grid;
}
/* ─── Adjacency for radial grid ──────────────────────────── */
export function getNeighbors(ring: number, sector: number): Array<[number, number]> {
  const neighbors: Array<[number, number]> = [];
  // Orbital: same ring, adjacent sectors (wrapping)
  neighbors.push([ring, (sector + 1) % NUM_SECTORS]);
  neighbors.push([ring, (sector - 1 + NUM_SECTORS) % NUM_SECTORS]);
  // Radial: same sector, adjacent rings
  if (ring > 0) neighbors.push([ring - 1, sector]);
  if (ring < NUM_RINGS - 1) neighbors.push([ring + 1, sector]);
  return neighbors;
}

/* ─── Find all adjacency clusters (BFS/flood fill) ──────── */
export interface ClusterWin {
  symbolId: number;
  positions: Array<[number, number]>; // [ring, sector]
  count: number;
  multiplier: number; // × bet
}

export function findClusters(grid: number[][]): ClusterWin[] {
  const visited: boolean[][] = Array.from({ length: NUM_RINGS }, () => Array(NUM_SECTORS).fill(false));
  const wins: ClusterWin[] = [];

  // Pass 1: mark wilds as not-starting-points (they only join existing clusters)
  for (let r = 0; r < NUM_RINGS; r++) {
    for (let s = 0; s < NUM_SECTORS; s++) {
      if (visited[r][s]) continue;
      const symId = grid[r][s];
      if (symId === 0 || symId === SCATTER_ID || symId === WILD_ID) continue;

      // BFS: only match same symbol + wilds as jokers
      const cluster: Array<[number, number]> = [];
      const queue: Array<[number, number]> = [[r, s]];
      visited[r][s] = true;

      while (queue.length > 0) {
        const [cr, cs] = queue.shift()!;
        cluster.push([cr, cs]);
        for (const [nr, ns] of getNeighbors(cr, cs)) {
          if (visited[nr][ns]) continue;
          const nSym = grid[nr][ns];
          if (nSym === symId || nSym === WILD_ID) {
            visited[nr][ns] = true;
            queue.push([nr, ns]);
          }
        }
      }

      if (cluster.length >= 3) {
        const count = Math.min(cluster.length, 8);
        const mult = CLUSTER_PAYOUTS[symId]?.[count] ?? 0;
        if (mult > 0) {
          wins.push({ symbolId: symId, positions: cluster, count, multiplier: mult });
        }
      }
    }
  }
  return wins;
}

/* ─── Gravity cascade: shift toward center (ring 0) ──────── */
export function gravityCascade(grid: number[][], antiCluster = false): number[][] {
  const next = grid.map(ring => [...ring]);
  for (let s = 0; s < NUM_SECTORS; s++) {
    // Collect non-empty from inner to outer
    const alive: number[] = [];
    for (let r = 0; r < NUM_RINGS; r++) {
      if (next[r][s] !== 0) alive.push(next[r][s]);
    }
    // Fill from inner ring outward
    for (let r = 0; r < NUM_RINGS; r++) {
      if (r < alive.length) {
        next[r][s] = alive[r];
      } else if (antiCluster) {
        // Place symbols that avoid matching neighbors
        const avoid = new Set<number>();
        for (const [nr, ns] of getNeighbors(r, s)) {
          const nSym = next[nr]?.[ns];
          if (nSym && nSym !== 0) avoid.add(nSym);
        }
        avoid.add(WILD_ID);
        let sym = getWeightedRandomSymbol(true);
        for (let i = 0; i < 10 && avoid.has(sym); i++) {
          sym = getWeightedRandomSymbol(true);
        }
        next[r][s] = sym;
      } else {
        // Refill empty cells — always exclude scatter from refills
        next[r][s] = getWeightedRandomSymbol(true);
      }
    }
  }
  return next;
}

/* ─── Count scatters ─────────────────────────────────────── */
export function countScatters(grid: number[][]): number {
  let count = 0;
  for (let r = 0; r < NUM_RINGS; r++)
    for (let s = 0; s < NUM_SECTORS; s++)
      if (grid[r][s] === SCATTER_ID) count++;
  return count;
}
