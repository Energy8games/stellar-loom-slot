/**
 * Stellar Loom — RTP Simulation v2 (Clean Diagnostic)
 * Measures RTP components separately for precise tuning
 */

// ─── Config ───────────────────────────────────────────────
const NUM_RINGS = 4;
const NUM_SECTORS = 8;
const WILD_ID = 7;
const SCATTER_ID = 8;
const FREE_SPINS_TRIGGER = 3;
const FREE_SPINS_COUNT = 10;
const MAX_CASCADES = 8;
const MAX_WIN_MULTIPLIER = 5000;

// ─── TUNING KNOBS ─────────────────────────────────────────
const HIT_RATE_BASE = 0.05;          // % of base spins that get a random grid
const HIT_RATE_FREE = 0.50;          // % of free spins that get a hit grid
const SCATTER_IN_ANTICLUSTER = 0;    // scatters only from natural hit grids
const CASCADE_PROB = [0.15, 0.08, 0.04, 0.02, 0.01]; // prob of cascade continuation at each depth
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

// ─── Helpers ──────────────────────────────────────────────
const TOTAL_WEIGHT = SYMBOLS.reduce((s, sym) => s + sym.weight, 0);
const NO_SCATTER = SYMBOLS.filter(s => s.id !== SCATTER_ID);
const TOTAL_WEIGHT_NS = NO_SCATTER.reduce((s, sym) => s + sym.weight, 0);

function rng(excludeScatter) {
  const pool = excludeScatter ? NO_SCATTER : SYMBOLS;
  const tw = excludeScatter ? TOTAL_WEIGHT_NS : TOTAL_WEIGHT;
  let r = Math.random() * tw;
  for (const sym of pool) { r -= sym.weight; if (r <= 0) return sym.id; }
  return pool[pool.length - 1].id;
}

function getNeighbors(ring, sector) {
  const n = [];
  n.push([ring, (sector + 1) % NUM_SECTORS]);
  n.push([ring, (sector - 1 + NUM_SECTORS) % NUM_SECTORS]);
  if (ring > 0) n.push([ring - 1, sector]);
  if (ring < NUM_RINGS - 1) n.push([ring + 1, sector]);
  return n;
}

function makeRandomGrid() {
  return Array.from({ length: NUM_RINGS }, () =>
    Array.from({ length: NUM_SECTORS }, () => rng(false))
  );
}

function makeAntiClusterGrid() {
  const grid = [];
  for (let r = 0; r < NUM_RINGS; r++) {
    grid[r] = [];
    for (let s = 0; s < NUM_SECTORS; s++) {
      if (SCATTER_IN_ANTICLUSTER > 0 && Math.random() < SCATTER_IN_ANTICLUSTER) {
        grid[r][s] = SCATTER_ID;
        continue;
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
  return grid;
}

function makeValidatedDeadGrid() {
  for (let attempt = 0; attempt < 10; attempt++) {
    const grid = makeAntiClusterGrid();
    if (findClusters(grid).length === 0) return grid;
  }
  return makeAntiClusterGrid();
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

function gravityCascadeAntiCluster(grid) {
  const next = grid.map(ring => [...ring]);
  for (let s = 0; s < NUM_SECTORS; s++) {
    const alive = [];
    for (let r = 0; r < NUM_RINGS; r++) {
      if (next[r][s] !== 0) alive.push(next[r][s]);
    }
    for (let r = 0; r < NUM_RINGS; r++) {
      if (r < alive.length) {
        next[r][s] = alive[r];
      } else {
        // Anti-cluster refill: avoid neighbors, no wilds, no scatters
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

function gravityCascadeRandom(grid) {
  const next = grid.map(ring => [...ring]);
  for (let s = 0; s < NUM_SECTORS; s++) {
    const alive = [];
    for (let r = 0; r < NUM_RINGS; r++) {
      if (next[r][s] !== 0) alive.push(next[r][s]);
    }
    for (let r = 0; r < NUM_RINGS; r++) {
      if (r < alive.length) {
        next[r][s] = alive[r];
      } else {
        next[r][s] = rng(true); // random, no scatter
      }
    }
  }
  return next;
}

function countScatters(grid) {
  let c = 0;
  for (let r = 0; r < NUM_RINGS; r++)
    for (let s = 0; s < NUM_SECTORS; s++)
      if (grid[r][s] === SCATTER_ID) c++;
  return c;
}

// ─── Phase 1: Measure avg payout per random grid (no cascades) ───────
console.log('═══════════════════════════════════════════════');
console.log(' Stellar Loom — RTP Simulation v2 (Diagnostic)');
console.log('═══════════════════════════════════════════════');
console.log(`HIT_RATE_BASE=${HIT_RATE_BASE}, HIT_RATE_FREE=${HIT_RATE_FREE}`);
console.log(`CASCADE_PROB=${JSON.stringify(CASCADE_PROB)}`);
console.log('');

const N_MEASURE = 100_000;
let sumInitialPay = 0;
let scatterTriggerCount = 0;
let sumClustersPerGrid = 0;
let sumClusterSize = 0;
let clusterCount = 0;

for (let i = 0; i < N_MEASURE; i++) {
  const grid = makeRandomGrid();
  const wins = findClusters(grid);
  let pay = 0;
  for (const w of wins) pay += w.multiplier;
  sumInitialPay += pay;
  sumClustersPerGrid += wins.length;
  for (const w of wins) { sumClusterSize += w.positions.length; clusterCount++; }
  if (countScatters(grid) >= FREE_SPINS_TRIGGER) scatterTriggerCount++;
}

const avgInitialPay = sumInitialPay / N_MEASURE;
const avgClusters = sumClustersPerGrid / N_MEASURE;
const avgClusterSize = clusterCount > 0 ? sumClusterSize / clusterCount : 0;
const naturalFSTrigger = scatterTriggerCount / N_MEASURE;

console.log('─── GRID ANALYSIS (100K random grids) ──────');
console.log(`  Avg initial payout (×1 mult): ${avgInitialPay.toFixed(3)}x`);
console.log(`  Avg clusters per grid: ${avgClusters.toFixed(2)}`);
console.log(`  Avg cluster size: ${avgClusterSize.toFixed(2)} cells`);
console.log(`  Natural FS trigger rate: ${(naturalFSTrigger * 100).toFixed(2)}% (1 in ${Math.round(1/naturalFSTrigger)})`);
console.log('');

// ─── Phase 2: Measure avg payout per winning spin WITH cascades ──────
let sumTotalPay = 0;
let sumCascadeDepth = 0;
const N_WINS = 100_000;

for (let i = 0; i < N_WINS; i++) {
  let grid = makeRandomGrid();
  let totalPay = 0;
  let multIdx = 0;

  for (let step = 0; step < MAX_CASCADES; step++) {
    const wins = findClusters(grid);
    if (wins.length === 0) break;

    let stepPay = 0;
    for (const w of wins) stepPay += w.multiplier;
    stepPay *= MULTIPLIER_STEPS[Math.min(multIdx, MULTIPLIER_STEPS.length - 1)];
    totalPay += stepPay;

    // Remove winning cells
    for (const w of wins)
      for (const [r, s] of w.positions) grid[r][s] = 0;

    // Cascade decision
    if (step < MAX_CASCADES - 1) {
      const prob = CASCADE_PROB[Math.min(step, CASCADE_PROB.length - 1)];
      if (Math.random() < prob) {
        grid = gravityCascadeRandom(grid); // random refill → can create new clusters
      } else {
        grid = gravityCascadeAntiCluster(grid); // anti-cluster → stops cascading
        break; // break the cascade chain
      }
    }
    multIdx++;
  }
  sumCascadeDepth += 1; // at least 1
  sumTotalPay += totalPay;
}

const avgPayWithCascade = sumTotalPay / N_WINS;
console.log('─── WINNING SPIN ANALYSIS (100K random grids with cascades) ──────');
console.log(`  Avg total payout per winning spin: ${avgPayWithCascade.toFixed(3)}x`);
console.log('');

// ─── Phase 3: Calculate expected RTP ──────────────────────
// Base spin-only RTP = HIT_RATE_BASE * avgPayWithCascade
const baseSpinRTP = HIT_RATE_BASE * avgPayWithCascade;
// FS trigger rate in base = HIT_RATE_BASE * naturalFSTrigger  
const fsTriggerRate = HIT_RATE_BASE * naturalFSTrigger;
console.log('─── EXPECTED RTP MODEL ─────────────────────');
console.log(`  Base spin-only RTP: ${(baseSpinRTP * 100).toFixed(2)}%`);
console.log(`  FS trigger rate: 1 in ${Math.round(1/fsTriggerRate)} spins`);
console.log('');

// ─── Phase 4: Full base game simulation ──────────────────
const BASE_SPINS = 1_000_000;
const BET = 1;
let baseWagered = 0, baseReturned = 0, fsTriggered = 0;
let baseSpinOnly = 0;
let cascadeHist = new Array(MAX_CASCADES + 1).fill(0);
let maxWinX = 0, bigWins = 0;

const t0 = Date.now();
for (let i = 0; i < BASE_SPINS; i++) {
  baseWagered += BET;
  const isHit = Math.random() < HIT_RATE_BASE;
  let grid = isHit ? makeRandomGrid() : makeValidatedDeadGrid();
  
  let totalWin = 0;
  let multIdx = 0;
  let cascades = 0;

  for (let step = 0; step < MAX_CASCADES; step++) {
    const wins = findClusters(grid);
    if (wins.length === 0) break;
    cascades++;

    let stepWin = 0;
    for (const w of wins) stepWin += w.multiplier * BET;
    stepWin *= MULTIPLIER_STEPS[Math.min(multIdx, MULTIPLIER_STEPS.length - 1)];
    totalWin += stepWin;

    for (const w of wins)
      for (const [r, s] of w.positions) grid[r][s] = 0;

    if (step < MAX_CASCADES - 1) {
      const prob = CASCADE_PROB[Math.min(step, CASCADE_PROB.length - 1)];
      if (Math.random() < prob) {
        grid = gravityCascadeRandom(grid);
      } else {
        grid = gravityCascadeAntiCluster(grid);
        break;
      }
    }
    multIdx++;
  }

  cascadeHist[cascades]++;
  totalWin = Math.min(totalWin, BET * MAX_WIN_MULTIPLIER);
  baseSpinOnly += totalWin;
  baseReturned += totalWin;

  // Check FS trigger
  let fsTrigger = false;
  if (countScatters(grid) >= FREE_SPINS_TRIGGER) fsTrigger = true;

  if (fsTrigger) {
    fsTriggered++;
    // Simulate FS session
    let fsWin = 0;
    let persistMult = 0;
    for (let fs = 0; fs < FREE_SPINS_COUNT; fs++) {
      const fsHit = Math.random() < HIT_RATE_FREE;
      let fsGrid = fsHit ? makeRandomGrid() : makeValidatedDeadGrid();

      // Orbital sync only on hit grids
      if (fsHit) {
        const rA = Math.floor(Math.random() * NUM_RINGS);
        let rB = Math.floor(Math.random() * NUM_RINGS);
        while (rB === rA) rB = Math.floor(Math.random() * NUM_RINGS);
        for (let s = 0; s < NUM_SECTORS; s++) fsGrid[rB][s] = fsGrid[rA][s];
      }

      let spinWin = 0;
      let fsMultIdx = persistMult;
      for (let step = 0; step < MAX_CASCADES; step++) {
        const wins = findClusters(fsGrid);
        if (wins.length === 0) break;

        let stepWin = 0;
        for (const w of wins) stepWin += w.multiplier * BET;
        stepWin *= MULTIPLIER_STEPS[Math.min(fsMultIdx, MULTIPLIER_STEPS.length - 1)];
        spinWin += stepWin;

        for (const w of wins)
          for (const [r, s] of w.positions) fsGrid[r][s] = 0;

        if (step < MAX_CASCADES - 1) {
          const prob = CASCADE_PROB[Math.min(step, CASCADE_PROB.length - 1)];
          if (Math.random() < prob) {
            fsGrid = gravityCascadeRandom(fsGrid);
          } else {
            fsGrid = gravityCascadeAntiCluster(fsGrid);
            break;
          }
        }
        fsMultIdx++;
      }
      persistMult = fsMultIdx;
      fsWin += spinWin;
    }
    fsWin = Math.min(fsWin, BET * MAX_WIN_MULTIPLIER);
    baseReturned += fsWin;
    const totalX = (totalWin + fsWin) / BET;
    if (totalX > maxWinX) maxWinX = totalX;
    if (totalX >= 100) bigWins++;
  } else {
    const winX = totalWin / BET;
    if (winX > maxWinX) maxWinX = winX;
    if (winX >= 100) bigWins++;
  }

  if ((i + 1) % 250_000 === 0) {
    process.stdout.write(`  ${((i + 1)/1000).toFixed(0)}K spins... RTP: ${(baseReturned/baseWagered*100).toFixed(2)}%\n`);
  }
}
const baseTime = ((Date.now() - t0) / 1000).toFixed(1);

console.log('─── BASE GAME (1M spins) ──────────────────');
console.log(`  Base spin-only RTP: ${(baseSpinOnly/baseWagered*100).toFixed(3)}%`);
console.log(`  FS contribution: ${((baseReturned - baseSpinOnly)/baseWagered*100).toFixed(3)}%`);
console.log(`  Total RTP: ${(baseReturned/baseWagered*100).toFixed(3)}%`);
console.log(`  FS triggered: ${fsTriggered} (1 in ${Math.round(BASE_SPINS/Math.max(fsTriggered,1))})`);
console.log(`  Max win: ${maxWinX.toFixed(1)}x, Big(100x+): ${bigWins}`);
console.log(`  Time: ${baseTime}s`);
console.log('  Cascades:');
for (let i = 0; i <= 5; i++) {
  if (cascadeHist[i] > 0) console.log(`    ${i}: ${cascadeHist[i].toLocaleString()} (${(cascadeHist[i]/BASE_SPINS*100).toFixed(2)}%)`);
}

// ─── Phase 5: Bonus buy simulation ──────────────────
console.log('');
console.log('Phase 5: Bonus Buys (100K)...');
const BONUS_BUYS = 100_000;
const BONUS_COST = BET * 100;
let bonusWagered = 0, bonusReturned = 0, bonusMaxX = 0, bonusBig = 0;

const t1 = Date.now();
for (let i = 0; i < BONUS_BUYS; i++) {
  bonusWagered += BONUS_COST;
  let fsWin = 0;
  let persistMult = 0;
  
  for (let fs = 0; fs < FREE_SPINS_COUNT; fs++) {
    const fsHit = Math.random() < HIT_RATE_FREE;
    let fsGrid = fsHit ? makeRandomGrid() : makeValidatedDeadGrid();

    if (fsHit) {
      const rA = Math.floor(Math.random() * NUM_RINGS);
      let rB = Math.floor(Math.random() * NUM_RINGS);
      while (rB === rA) rB = Math.floor(Math.random() * NUM_RINGS);
      for (let s = 0; s < NUM_SECTORS; s++) fsGrid[rB][s] = fsGrid[rA][s];
    }

    let spinWin = 0;
    let fsMultIdx = persistMult;
    for (let step = 0; step < MAX_CASCADES; step++) {
      const wins = findClusters(fsGrid);
      if (wins.length === 0) break;

      let stepWin = 0;
      for (const w of wins) stepWin += w.multiplier * BET;
      stepWin *= MULTIPLIER_STEPS[Math.min(fsMultIdx, MULTIPLIER_STEPS.length - 1)];
      spinWin += stepWin;

      for (const w of wins)
        for (const [r, s] of w.positions) fsGrid[r][s] = 0;

      if (step < MAX_CASCADES - 1) {
        const prob = CASCADE_PROB[Math.min(step, CASCADE_PROB.length - 1)];
        if (Math.random() < prob) {
          fsGrid = gravityCascadeRandom(fsGrid);
        } else {
          fsGrid = gravityCascadeAntiCluster(fsGrid);
          break;
        }
      }
      fsMultIdx++;
    }
    persistMult = fsMultIdx;
    fsWin += spinWin;
  }
  
  fsWin = Math.min(fsWin, BET * MAX_WIN_MULTIPLIER);
  bonusReturned += fsWin;
  const winX = fsWin / BONUS_COST;
  if (winX > bonusMaxX) bonusMaxX = winX;
  if (fsWin / BET >= 100) bonusBig++;

  if ((i + 1) % 25_000 === 0) {
    process.stdout.write(`  ${((i+1)/1000).toFixed(0)}K buys... RTP: ${(bonusReturned/bonusWagered*100).toFixed(2)}%\n`);
  }
}
const bonusTime = ((Date.now() - t1) / 1000).toFixed(1);

console.log('');
console.log('─── BONUS BUY (100K) ──────────────────────');
console.log(`  Bonus RTP: ${(bonusReturned/bonusWagered*100).toFixed(3)}%`);
console.log(`  Max win: ${bonusMaxX.toFixed(1)}x of buy, Big(100x+): ${bonusBig}`);
console.log(`  Time: ${bonusTime}s`);

// ─── Summary ──────────────────────────────────────────────
console.log('');
console.log('═══════════════════════════════════════════════');
console.log(`  BASE RTP:     ${(baseReturned/baseWagered*100).toFixed(3)}%`);
console.log(`  BONUS RTP:    ${(bonusReturned/bonusWagered*100).toFixed(3)}%`);
console.log('═══════════════════════════════════════════════');
