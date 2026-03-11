/**
 * Stellar Loom — Bonus-only RTP calibrator
 * Quick sim to find HIT_RATE_FREE and FS cascade rates for 96% bonus RTP
 */
const NUM_RINGS = 4;
const NUM_SECTORS = 8;
const WILD_ID = 7;
const SCATTER_ID = 8;
const FREE_SPINS_COUNT = 10;
const MAX_CASCADES = 8;
const MAX_WIN_MULTIPLIER = 5000;
const MULTIPLIER_STEPS = [1, 2, 3, 5, 10, 15, 25, 50];

const SYMBOLS = [
  { id: 1, weight: 18 }, { id: 2, weight: 18 }, { id: 3, weight: 18 },
  { id: 4, weight: 8 }, { id: 5, weight: 8 }, { id: 6, weight: 5 },
  { id: 7, weight: 3 }, { id: 8, weight: 2 },
];
const CLUSTER_PAYOUTS = {
  1: { 3: 0.3, 4: 0.5, 5: 1, 6: 2, 7: 3, 8: 5 },
  2: { 3: 0.3, 4: 0.5, 5: 1, 6: 2, 7: 3, 8: 5 },
  3: { 3: 0.3, 4: 0.5, 5: 1, 6: 2, 7: 3, 8: 5 },
  4: { 3: 1, 4: 2, 5: 4, 6: 8, 7: 12, 8: 20 },
  5: { 3: 1.5, 4: 3, 5: 6, 6: 10, 7: 15, 8: 25 },
  6: { 3: 2, 4: 4, 5: 8, 6: 15, 7: 25, 8: 50 },
};

const TOTAL_WEIGHT = SYMBOLS.reduce((s, sym) => s + sym.weight, 0);
const NO_SCATTER = SYMBOLS.filter(s => s.id !== SCATTER_ID);
const TW_NS = NO_SCATTER.reduce((s, sym) => s + sym.weight, 0);

function rng(excl) {
  const p = excl ? NO_SCATTER : SYMBOLS;
  const t = excl ? TW_NS : TOTAL_WEIGHT;
  let r = Math.random() * t;
  for (const s of p) { r -= s.weight; if (r <= 0) return s.id; }
  return p[p.length - 1].id;
}

function getNeighbors(r, s) {
  const n = [];
  n.push([r, (s + 1) % NUM_SECTORS]);
  n.push([r, (s - 1 + NUM_SECTORS) % NUM_SECTORS]);
  if (r > 0) n.push([r - 1, s]);
  if (r < NUM_RINGS - 1) n.push([r + 1, s]);
  return n;
}

function makeRandomGrid() {
  return Array.from({ length: NUM_RINGS }, () =>
    Array.from({ length: NUM_SECTORS }, () => rng(false))
  );
}

function makeDeadGrid() {
  for (let a = 0; a < 10; a++) {
    const grid = [];
    for (let r = 0; r < NUM_RINGS; r++) {
      grid[r] = [];
      for (let s = 0; s < NUM_SECTORS; s++) {
        const avoid = new Set([WILD_ID]);
        for (const [nr, ns] of getNeighbors(r, s)) {
          const nSym = grid[nr]?.[ns];
          if (nSym !== undefined && nSym !== 0 && nSym !== SCATTER_ID) avoid.add(nSym);
        }
        let sym = rng(true);
        for (let i = 0; i < 20 && avoid.has(sym); i++) sym = rng(true);
        grid[r][s] = sym;
      }
    }
    if (findClusters(grid).length === 0) return grid;
  }
  return Array.from({ length: NUM_RINGS }, () => Array(NUM_SECTORS).fill(1));
}

function findClusters(grid) {
  const visited = Array.from({ length: NUM_RINGS }, () => Array(NUM_SECTORS).fill(false));
  const wins = [];
  for (let r = 0; r < NUM_RINGS; r++) {
    for (let s = 0; s < NUM_SECTORS; s++) {
      if (visited[r][s]) continue;
      const symId = grid[r][s];
      if (symId === 0 || symId === SCATTER_ID || symId === WILD_ID) continue;
      const cluster = [];
      const queue = [[r, s]];
      visited[r][s] = true;
      while (queue.length > 0) {
        const [cr, cs] = queue.shift();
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
        const payTable = CLUSTER_PAYOUTS[symId];
        const key = Math.min(cluster.length, 8);
        if (payTable && payTable[key]) {
          wins.push({ symId, positions: cluster, multiplier: payTable[key] });
        }
      }
    }
  }
  return wins;
}

function cascadeAntiCluster(grid) {
  const next = grid.map(r => [...r]);
  for (let s = 0; s < NUM_SECTORS; s++) {
    const alive = [];
    for (let r = 0; r < NUM_RINGS; r++) if (next[r][s] !== 0) alive.push(next[r][s]);
    for (let r = 0; r < NUM_RINGS; r++) {
      if (r < alive.length) {
        next[r][s] = alive[r];
      } else {
        const avoid = new Set([WILD_ID]);
        for (const [nr, ns] of getNeighbors(r, s)) {
          const nSym = next[nr]?.[ns];
          if (nSym && nSym !== 0 && nSym !== SCATTER_ID) avoid.add(nSym);
        }
        let sym = rng(true);
        for (let i = 0; i < 15 && avoid.has(sym); i++) sym = rng(true);
        next[r][s] = sym;
      }
    }
  }
  return next;
}

function cascadeRandom(grid) {
  const next = grid.map(r => [...r]);
  for (let s = 0; s < NUM_SECTORS; s++) {
    const alive = [];
    for (let r = 0; r < NUM_RINGS; r++) if (next[r][s] !== 0) alive.push(next[r][s]);
    for (let r = 0; r < NUM_RINGS; r++) {
      if (r < alive.length) {
        next[r][s] = alive[r];
      } else {
        next[r][s] = rng(true);
      }
    }
  }
  return next;
}

// ─── Test different FS configs ──────────────────────────
const BONUS_COST = 100;
const N = 50_000;

function testFSConfig(hitRate, cascadeProbs) {
  let totalReturn = 0;
  for (let i = 0; i < N; i++) {
    let fsWin = 0;
    let persistMult = 0;
    
    for (let spin = 0; spin < FREE_SPINS_COUNT; spin++) {
      const isHit = Math.random() < hitRate;
      let grid = isHit ? makeRandomGrid() : makeDeadGrid();

      if (isHit) {
        const rA = Math.floor(Math.random() * NUM_RINGS);
        let rB = Math.floor(Math.random() * NUM_RINGS);
        while (rB === rA) rB = Math.floor(Math.random() * NUM_RINGS);
        for (let s = 0; s < NUM_SECTORS; s++) grid[rB][s] = grid[rA][s];
      }

      let multIdx = persistMult;
      for (let step = 0; step < MAX_CASCADES; step++) {
        const wins = findClusters(grid);
        if (wins.length === 0) break;

        let stepWin = 0;
        for (const w of wins) stepWin += w.multiplier;
        stepWin *= MULTIPLIER_STEPS[Math.min(multIdx, MULTIPLIER_STEPS.length - 1)];
        fsWin += stepWin;

        for (const w of wins)
          for (const [r, s] of w.positions) grid[r][s] = 0;

        if (step < MAX_CASCADES - 1) {
          const prob = cascadeProbs[Math.min(step, cascadeProbs.length - 1)];
          if (Math.random() < prob) {
            grid = cascadeRandom(grid);
          } else {
            grid = cascadeAntiCluster(grid);
            break;
          }
        }
        multIdx++;
      }
      persistMult = multIdx;
    }
    fsWin = Math.min(fsWin, MAX_WIN_MULTIPLIER);
    totalReturn += fsWin;
  }
  return (totalReturn / (N * BONUS_COST) * 100);
}

console.log('═══════════════════════════════════════════════');
console.log(' Stellar Loom — Bonus RTP Calibrator');
console.log(`═══════════════════════════════════════════════\n`);

// Test grid of parameters
const hitRates = [0.40, 0.50, 0.60, 0.70, 0.80];
const cascadeConfigs = [
  { name: 'low',  probs: [0.15, 0.08, 0.04, 0.02, 0.01] },
  { name: 'med',  probs: [0.30, 0.15, 0.08, 0.04, 0.02] },
  { name: 'high', probs: [0.50, 0.30, 0.15, 0.08, 0.04] },
  { name: 'vhi',  probs: [0.70, 0.50, 0.30, 0.15, 0.08] },
];

console.log('HitRate\\Cascade | low          | med          | high         | vhi');
console.log('─'.repeat(75));

for (const hr of hitRates) {
  const row = [`  ${(hr*100).toFixed(0)}%`.padEnd(16)];
  for (const cc of cascadeConfigs) {
    const rtp = testFSConfig(hr, cc.probs);
    row.push(`${rtp.toFixed(1)}%`.padStart(12));
  }
  console.log(row.join(' | '));
}

console.log('\nTarget: 96%');
