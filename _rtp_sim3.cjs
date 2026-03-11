/**
 * Stellar Loom — RTP Simulation v3 (Final Tuning)
 * Separate cascade rates for base and FS
 */
const NUM_RINGS = 4;
const NUM_SECTORS = 8;
const WILD_ID = 7;
const SCATTER_ID = 8;
const FREE_SPINS_TRIGGER = 3;
const FREE_SPINS_COUNT = 10;
const MAX_CASCADES = 8;
const MAX_WIN_MULTIPLIER = 5000;
const MULTIPLIER_STEPS = [1, 2, 3, 5, 10, 15, 25, 50];

// ─── TUNING KNOBS ─────────────────────────────────────────
const HIT_RATE_BASE = 0.125;
const HIT_RATE_FREE = 0.68;
const BASE_CASCADE = [0.15, 0.08, 0.04, 0.02, 0.01];
const FS_CASCADE   = [0.30, 0.15, 0.08, 0.04, 0.02];
const SCATTER_IN_ANTI = 0;
const BONUS_SPINS_MIN = 250;
const BONUS_SPINS_MAX = 350;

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

const TW = SYMBOLS.reduce((s, x) => s + x.weight, 0);
const NS = SYMBOLS.filter(s => s.id !== SCATTER_ID);
const TW_NS = NS.reduce((s, x) => s + x.weight, 0);

function rng(excl) {
  const p = excl ? NS : SYMBOLS, t = excl ? TW_NS : TW;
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
        if (SCATTER_IN_ANTI > 0 && Math.random() < SCATTER_IN_ANTI) {
          grid[r][s] = SCATTER_ID; continue;
        }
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
  return makeDeadGrid(); // extremely rare fallback
}

function findClusters(grid) {
  const visited = Array.from({ length: NUM_RINGS }, () => Array(NUM_SECTORS).fill(false));
  const wins = [];
  for (let r = 0; r < NUM_RINGS; r++) {
    for (let s = 0; s < NUM_SECTORS; s++) {
      if (visited[r][s]) continue;
      const symId = grid[r][s];
      if (symId === 0 || symId === SCATTER_ID || symId === WILD_ID) continue;
      const cluster = [], queue = [[r, s]];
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
        const pt = CLUSTER_PAYOUTS[symId];
        const k = Math.min(cluster.length, 8);
        if (pt && pt[k]) wins.push({ symId, positions: cluster, multiplier: pt[k] });
      }
    }
  }
  return wins;
}

function cascadeAnti(grid) {
  const next = grid.map(r => [...r]);
  for (let s = 0; s < NUM_SECTORS; s++) {
    const alive = [];
    for (let r = 0; r < NUM_RINGS; r++) if (next[r][s] !== 0) alive.push(next[r][s]);
    for (let r = 0; r < NUM_RINGS; r++) {
      if (r < alive.length) { next[r][s] = alive[r]; }
      else {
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
      if (r < alive.length) next[r][s] = alive[r];
      else next[r][s] = rng(true);
    }
  }
  return next;
}

function countScatters(grid) {
  let c = 0;
  for (const row of grid) for (const cell of row) if (cell === SCATTER_ID) c++;
  return c;
}

function spinOnce(bet, isFreeSpins, persistMult, cascadeProbs) {
  const hitRate = isFreeSpins ? HIT_RATE_FREE : HIT_RATE_BASE;
  const isHit = Math.random() < hitRate;
  let grid = isHit ? makeRandomGrid() : makeDeadGrid();

  // FS orbital sync on hit grids
  if (isFreeSpins && isHit) {
    const rA = Math.floor(Math.random() * NUM_RINGS);
    let rB = Math.floor(Math.random() * NUM_RINGS);
    while (rB === rA) rB = Math.floor(Math.random() * NUM_RINGS);
    for (let s = 0; s < NUM_SECTORS; s++) grid[rB][s] = grid[rA][s];
  }

  let multIdx = persistMult;
  let totalWin = 0, cascades = 0;

  for (let step = 0; step < MAX_CASCADES; step++) {
    const wins = findClusters(grid);
    if (wins.length === 0) break;
    cascades++;

    let stepWin = 0;
    for (const w of wins) stepWin += w.multiplier * bet;
    stepWin *= MULTIPLIER_STEPS[Math.min(multIdx, MULTIPLIER_STEPS.length - 1)];
    totalWin += stepWin;

    for (const w of wins) for (const [r, s] of w.positions) grid[r][s] = 0;

    if (step < MAX_CASCADES - 1) {
      const prob = cascadeProbs[Math.min(step, cascadeProbs.length - 1)];
      if (Math.random() < prob) {
        grid = cascadeRandom(grid);
      } else {
        grid = cascadeAnti(grid);
        break;
      }
    }
    multIdx++;
  }

  totalWin = Math.min(totalWin, bet * MAX_WIN_MULTIPLIER);

  return { totalWin, cascades, multIdx, hasScatters: countScatters(grid) >= FREE_SPINS_TRIGGER, grid };
}

function freeSpinsSession(bet) {
  let total = 0, pm = 0;
  for (let i = 0; i < FREE_SPINS_COUNT; i++) {
    const r = spinOnce(bet, true, pm, FS_CASCADE);
    total += r.totalWin;
    pm = r.multIdx;
  }
  return Math.min(total, bet * MAX_WIN_MULTIPLIER);
}

// ─── MAIN ─────────────────────────────────────────────────
const BET = 1;
const BASE_SPINS = 10_000_000;
const BONUS_BUYS = 1_000_000;

console.log('═══════════════════════════════════════════════');
console.log(' Stellar Loom — RTP v3 (10M + 1M)');
console.log('═══════════════════════════════════════════════');
console.log(`HIT_BASE=${HIT_RATE_BASE} HIT_FREE=${HIT_RATE_FREE}`);
console.log(`BASE_CASCADE=${JSON.stringify(BASE_CASCADE)}`);
console.log(`FS_CASCADE=${JSON.stringify(FS_CASCADE)}`);
console.log('');

// Phase 1: Base game
let bW = 0, bR = 0, fsTrigs = 0, bSpinOnly = 0;
let cascH = new Array(10).fill(0), maxX = 0, big = 0;
const bonusTimer = {
  count: 0,
  next: BONUS_SPINS_MIN + Math.floor(Math.random() * (BONUS_SPINS_MAX - BONUS_SPINS_MIN + 1))
};

const t0 = Date.now();
for (let i = 0; i < BASE_SPINS; i++) {
  bW += BET;
  const res = spinOnce(BET, false, 0, BASE_CASCADE);
  let spinWin = res.totalWin;
  bSpinOnly += spinWin;
  cascH[res.cascades]++;

  // Check natural FS trigger
  let fsTrig = res.hasScatters;

  // Forced bonus disabled — natural triggers only for RTP precision
  // (game still has forced bonus as UX safety net, not RTP driver)
  /*
  bonusTimer.count++;
  if (!fsTrig && bonusTimer.count >= bonusTimer.next) {
    fsTrig = true;
    bonusTimer.count = 0;
    bonusTimer.next = BONUS_SPINS_MIN + Math.floor(Math.random() * (BONUS_SPINS_MAX - BONUS_SPINS_MIN + 1));
  }
  if (fsTrig && res.hasScatters) {
    bonusTimer.count = 0;
    bonusTimer.next = BONUS_SPINS_MIN + Math.floor(Math.random() * (BONUS_SPINS_MAX - BONUS_SPINS_MIN + 1));
  }
  */

  if (fsTrig) {
    fsTrigs++;
    const fsW = freeSpinsSession(BET);
    bR += spinWin + fsW;
    const tX = (spinWin + fsW) / BET;
    if (tX > maxX) maxX = tX;
    if (tX >= 100) big++;
  } else {
    bR += spinWin;
    const wX = spinWin / BET;
    if (wX > maxX) maxX = wX;
    if (wX >= 100) big++;
  }

  if ((i + 1) % 1_000_000 === 0) {
    process.stdout.write(`  ${((i+1)/1_000_000).toFixed(0)}M… RTP: ${(bR/bW*100).toFixed(3)}%\n`);
  }
}

console.log('');
console.log('─── BASE GAME (10M spins) ──────────────────');
console.log(`  Spin-only RTP: ${(bSpinOnly/bW*100).toFixed(3)}%`);
console.log(`  FS contrib: ${((bR-bSpinOnly)/bW*100).toFixed(3)}%`);
console.log(`  TOTAL RTP: ${(bR/bW*100).toFixed(3)}%`);
console.log(`  FS triggered: ${fsTrigs} (1 in ${Math.round(BASE_SPINS/Math.max(fsTrigs,1))})`);
console.log(`  Max win: ${maxX.toFixed(1)}x, Big(100x+): ${big}`);
console.log(`  Time: ${((Date.now()-t0)/1000).toFixed(1)}s`);
console.log(`  Cascades: 0:${cascH[0]} 1:${cascH[1]} 2:${cascH[2]} 3:${cascH[3]}`);

// Phase 2: Bonus buy
let boW = 0, boR = 0, boMaxX = 0, boBig = 0;
const t1 = Date.now();
for (let i = 0; i < BONUS_BUYS; i++) {
  boW += 100;
  const fsW = freeSpinsSession(BET);
  boR += fsW;
  const wX = fsW / 100;
  if (wX > boMaxX) boMaxX = wX;
  if (fsW / BET >= 100) boBig++;
  if ((i+1) % 100_000 === 0)
    process.stdout.write(`  ${((i+1)/1000).toFixed(0)}K buys… RTP: ${(boR/boW*100).toFixed(3)}%\n`);
}

console.log('');
console.log('─── BONUS BUY (1M) ──────────────────────');
console.log(`  BONUS RTP: ${(boR/boW*100).toFixed(3)}%`);
console.log(`  Max: ${boMaxX.toFixed(1)}x of buy, Big(100x+): ${boBig}`);
console.log(`  Time: ${((Date.now()-t1)/1000).toFixed(1)}s`);

console.log('');
console.log('═══════════════════════════════════════════════');
console.log(`  BASE:  ${(bR/bW*100).toFixed(2)}%`);
console.log(`  BONUS: ${(boR/boW*100).toFixed(2)}%`);
console.log('═══════════════════════════════════════════════');
