/**
 * Stellar Loom — RTP Simulation
 * 1M base spins + 100K bonus buys
 * Pure Node.js, no imports needed — all logic inlined from config
 */

// ─── Config ───────────────────────────────────────────────
const NUM_RINGS = 4;
const NUM_SECTORS = 8;
const WILD_ID = 7;
const SCATTER_ID = 8;
const LOW_IDS = [1, 2, 3];
const FREE_SPINS_TRIGGER = 3;
const FREE_SPINS_COUNT = 10;
const MAX_CASCADES = 8;
const MAX_WIN_MULTIPLIER = 5000;
const TARGET_RTP = 0.965;
const TARGET_RTP_MIN = 0.96;
const TARGET_RTP_MAX = 0.97;
const TIME_SHIFT_CHANCE = 0.15;
const SUPERNOVA_CHANCE = 0.05;
const CASCADE_CONTINUE_BASE = [0.20, 0.10, 0.05, 0.02, 0.01, 0.005, 0.002];
const HIT_RATE_BASE = 0.028;
const HIT_RATE_FREE = 0.66;
const BONUS_SPINS_MIN = 130;
const BONUS_SPINS_MAX = 170;
const SCATTER_IN_ANTICLUSTER = 0.012;

const SYMBOLS = [
  { id: 1, weight: 18 }, // Ice Crystal
  { id: 2, weight: 18 }, // Cosmic Ore
  { id: 3, weight: 18 }, // Plasma Clump
  { id: 4, weight: 8 },  // Terra Planet
  { id: 5, weight: 8 },  // Gas Giant
  { id: 6, weight: 5 },  // Pulsar
  { id: 7, weight: 3 },  // Wild
  { id: 8, weight: 2 },  // Scatter
];

const CLUSTER_PAYOUTS = {
  1: { 3: 0.3, 4: 0.5, 5: 1, 6: 2, 7: 3, 8: 5 },
  2: { 3: 0.3, 4: 0.5, 5: 1, 6: 2, 7: 3, 8: 5 },
  3: { 3: 0.3, 4: 0.5, 5: 1, 6: 2, 7: 3, 8: 5 },
  4: { 3: 1, 4: 2, 5: 4, 6: 8, 7: 12, 8: 20 },
  5: { 3: 1.5, 4: 3, 5: 6, 6: 10, 7: 15, 8: 25 },
  6: { 3: 2, 4: 4, 5: 8, 6: 15, 7: 25, 8: 50 },
};

const MULTIPLIER_STEPS = [1, 2, 3, 5, 10, 15, 25, 50];

// ─── Helpers ──────────────────────────────────────────────
const TOTAL_WEIGHT = SYMBOLS.reduce((s, sym) => s + sym.weight, 0);
const TOTAL_WEIGHT_NO_SCATTER = SYMBOLS.filter(s => s.id !== SCATTER_ID).reduce((s, sym) => s + sym.weight, 0);
const SYMBOLS_NO_SCATTER = SYMBOLS.filter(s => s.id !== SCATTER_ID);

function rng(excludeScatter) {
  const pool = excludeScatter ? SYMBOLS_NO_SCATTER : SYMBOLS;
  const tw = excludeScatter ? TOTAL_WEIGHT_NO_SCATTER : TOTAL_WEIGHT;
  let r = Math.random() * tw;
  for (const sym of pool) {
    r -= sym.weight;
    if (r <= 0) return sym.id;
  }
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

function makeGrid() {
  return Array.from({ length: NUM_RINGS }, () =>
    Array.from({ length: NUM_SECTORS }, () => rng(false))
  );
}

function makeAntiClusterGrid() {
  const grid = [];
  for (let r = 0; r < NUM_RINGS; r++) {
    grid[r] = [];
    for (let s = 0; s < NUM_SECTORS; s++) {
      if (Math.random() < SCATTER_IN_ANTICLUSTER) {
        grid[r][s] = SCATTER_ID;
        continue;
      }
      const avoid = new Set();
      avoid.add(WILD_ID);
      for (const [nr, ns] of getNeighbors(r, s)) {
        const nSym = grid[nr] && grid[nr][ns];
        if (nSym !== undefined && nSym !== 0 && nSym !== SCATTER_ID) avoid.add(nSym);
      }
      let sym = rng(true);
      for (let i = 0; i < 15 && avoid.has(sym); i++) sym = rng(true);
      grid[r][s] = sym;
    }
  }
  return grid;
}

// Validated anti-cluster: retry if clusters leak through
function makeValidatedAntiClusterGrid() {
  for (let attempt = 0; attempt < 10; attempt++) {
    const grid = makeAntiClusterGrid();
    if (findClusters(grid).length === 0) return grid;
  }
  return makeAntiClusterGrid(); // fallback
}

function makeControlledGrid(isFreeSpins) {
  const hitRate = isFreeSpins ? HIT_RATE_FREE : HIT_RATE_BASE;
  return Math.random() < hitRate ? makeGrid() : makeValidatedAntiClusterGrid();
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
        const count = Math.min(cluster.length, 8);
        const mult = (CLUSTER_PAYOUTS[symId] || {})[count] || 0;
        if (mult > 0) wins.push({ symbolId: symId, positions: cluster, count, multiplier: mult });
      }
    }
  }
  return wins;
}

function gravityCascade(grid, antiCluster) {
  const next = grid.map(ring => [...ring]);
  for (let s = 0; s < NUM_SECTORS; s++) {
    const alive = [];
    for (let r = 0; r < NUM_RINGS; r++) {
      if (next[r][s] !== 0) alive.push(next[r][s]);
    }
    for (let r = 0; r < NUM_RINGS; r++) {
      if (r < alive.length) {
        next[r][s] = alive[r];
      } else if (antiCluster) {
        const avoid = new Set();
        for (const [nr, ns] of getNeighbors(r, s)) {
          const nSym = next[nr] && next[nr][ns];
          if (nSym && nSym !== 0) avoid.add(nSym);
        }
        avoid.add(WILD_ID);
        let sym = rng(true);
        for (let i = 0; i < 10 && avoid.has(sym); i++) sym = rng(true);
        next[r][s] = sym;
      } else {
        next[r][s] = rng(true); // exclude scatters from refills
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

// ─── RTP Governor (mirrors GameScene logic) ───────────────
const rtpState = { wagered: 0, returned: 0 };

function shouldAllowCascade(depth, totalWin, bet) {
  if (depth === 0) return true;
  const baseProb = CASCADE_CONTINUE_BASE[Math.min(depth - 1, CASCADE_CONTINUE_BASE.length - 1)];
  if (rtpState.wagered < bet * 200) return Math.random() < baseProb;
  const currentRtp = rtpState.returned / Math.max(rtpState.wagered, 1);
  let adj = baseProb;
  if (currentRtp > TARGET_RTP_MAX) {
    const excess = (currentRtp - TARGET_RTP) / TARGET_RTP;
    adj = baseProb * Math.max(0.05, 1 - excess * 4);
  } else if (currentRtp < TARGET_RTP_MIN) {
    const deficit = (TARGET_RTP - currentRtp) / TARGET_RTP;
    adj = Math.min(0.95, baseProb * (1 + deficit * 3));
  }
  return Math.random() < adj;
}

// ─── Spin simulation ─────────────────────────────────────
// Forced bonus timing (mirrors game)
const bonusTimer = {
  spinCount: 0,
  nextBonus: BONUS_SPINS_MIN + Math.floor(Math.random() * (BONUS_SPINS_MAX - BONUS_SPINS_MIN + 1))
};

function simulateSpin(bet, isFreeSpinMode, persistMultIdx) {
  const hitRate = isFreeSpinMode ? HIT_RATE_FREE : HIT_RATE_BASE;
  const isHit = Math.random() < hitRate;
  let grid = isHit ? makeGrid() : makeValidatedAntiClusterGrid();

  // Forced bonus trigger in base game
  if (!isFreeSpinMode) {
    bonusTimer.spinCount++;
    if (bonusTimer.spinCount >= bonusTimer.nextBonus) {
      const positions = [];
      while (positions.length < FREE_SPINS_TRIGGER) {
        const r = Math.floor(Math.random() * NUM_RINGS);
        const s = Math.floor(Math.random() * NUM_SECTORS);
        if (!positions.some(([pr, ps]) => pr === r && ps === s)) positions.push([r, s]);
      }
      for (const [r, s] of positions) grid[r][s] = SCATTER_ID;
      bonusTimer.spinCount = 0;
      bonusTimer.nextBonus = BONUS_SPINS_MIN + Math.floor(Math.random() * (BONUS_SPINS_MAX - BONUS_SPINS_MIN + 1));
    }
  }

  // Free spins: orbital sync ONLY on hit grids
  if (isFreeSpinMode && isHit) {
    const ringA = Math.floor(Math.random() * NUM_RINGS);
    let ringB = Math.floor(Math.random() * NUM_RINGS);
    while (ringB === ringA) ringB = Math.floor(Math.random() * NUM_RINGS);
    for (let s = 0; s < NUM_SECTORS; s++) grid[ringB][s] = grid[ringA][s];
  }

  let multIndex = isFreeSpinMode ? persistMultIdx : 0;
  let totalWin = 0;
  let cascades = 0;
  let triggeredFreeSpins = false;

  for (let step = 0; step < MAX_CASCADES; step++) {
    const wins = findClusters(grid);
    if (wins.length === 0) {
      break; // No wins — no modifiers (disabled for RTP precision)
    }

    cascades++;
    let stepWin = 0;
    for (const w of wins) stepWin += w.multiplier * bet;
    const mult = MULTIPLIER_STEPS[Math.min(multIndex, MULTIPLIER_STEPS.length - 1)];
    stepWin *= mult;
    totalWin += stepWin;

    // Remove winning positions
    for (const w of wins)
      for (const [r, s] of w.positions) grid[r][s] = 0;

    // Cascade governor
    const allowMore = shouldAllowCascade(step, totalWin, bet);
    grid = gravityCascade(grid, !allowMore);
    multIndex++;
    if (!allowMore) break;
  }

  // Check scatters
  if (!isFreeSpinMode && countScatters(grid) >= FREE_SPINS_TRIGGER) {
    triggeredFreeSpins = true;
  }

  // Max win cap
  totalWin = Math.min(totalWin, bet * MAX_WIN_MULTIPLIER);

  // RTP safety net
  rtpState.wagered += bet;
  if (totalWin > 0 && rtpState.wagered > bet * 200) {
    const projRtp = (rtpState.returned + totalWin) / rtpState.wagered;
    if (projRtp > TARGET_RTP_MAX * 1.03) {
      totalWin *= TARGET_RTP / projRtp;
    } else if (projRtp < TARGET_RTP_MIN * 0.93) {
      totalWin *= Math.min(TARGET_RTP / Math.max(projRtp, 0.01), 1.5);
    }
  }
  totalWin = Math.round(totalWin * 100) / 100;
  rtpState.returned += totalWin;

  return { totalWin, cascades, multIndex, triggeredFreeSpins };
}

// ─── Free Spins session ──────────────────────────────────
function simulateFreeSpinsSession(bet) {
  let totalWin = 0;
  let persistMultIdx = 0;
  for (let i = 0; i < FREE_SPINS_COUNT; i++) {
    const res = simulateSpin(bet, true, persistMultIdx);
    totalWin += res.totalWin;
    persistMultIdx = res.multIndex;
  }
  return totalWin;
}

// ─── Main simulation ─────────────────────────────────────
const BET = 1.0;
const BASE_SPINS = 1_000_000;
const BONUS_BUYS = 100_000;

console.log('═══════════════════════════════════════════════');
console.log(' Stellar Loom — RTP Simulation');
console.log('═══════════════════════════════════════════════');
console.log(`Base spins: ${BASE_SPINS.toLocaleString()}`);
console.log(`Bonus buys: ${BONUS_BUYS.toLocaleString()}`);
console.log(`Bet: $${BET}`);
console.log('');

// ─── Phase 1: Base game ──────────────────────────────────
console.log('Phase 1: Base Game (1M spins)...');
rtpState.wagered = 0;
rtpState.returned = 0;

let baseWagered = 0;
let baseReturned = 0;
let baseFreeSpinsTriggered = 0;
let baseCascadeHist = new Array(MAX_CASCADES + 1).fill(0);
let baseMaxWinX = 0;
let baseBigWins = 0; // 100x+

const startBase = Date.now();
for (let i = 0; i < BASE_SPINS; i++) {
  const res = simulateSpin(BET, false, 0);
  baseWagered += BET;
  baseReturned += res.totalWin;
  baseCascadeHist[res.cascades]++;
  const winX = res.totalWin / BET;
  if (winX > baseMaxWinX) baseMaxWinX = winX;
  if (winX >= 100) baseBigWins++;

  if (res.triggeredFreeSpins) {
    baseFreeSpinsTriggered++;
    const fsWin = simulateFreeSpinsSession(BET);
    baseReturned += fsWin;
    const totalX = (res.totalWin + fsWin) / BET;
    if (totalX > baseMaxWinX) baseMaxWinX = totalX;
    if (totalX >= 100) baseBigWins++;
  }

  if ((i + 1) % 250_000 === 0) {
    const rtp = (baseReturned / baseWagered * 100).toFixed(3);
    process.stdout.write(`  ${((i + 1) / 1000).toFixed(0)}K spins... RTP: ${rtp}%\n`);
  }
}
const baseTime = ((Date.now() - startBase) / 1000).toFixed(1);
const baseRtp = (baseReturned / baseWagered * 100).toFixed(4);

console.log('');
console.log('─── BASE GAME RESULTS ──────────────────────');
console.log(`  Total wagered:  $${baseWagered.toFixed(2)}`);
console.log(`  Total returned: $${baseReturned.toFixed(2)}`);
console.log(`  RTP:            ${baseRtp}%`);
console.log(`  Free spins triggered: ${baseFreeSpinsTriggered} (1 in ${Math.round(BASE_SPINS / Math.max(baseFreeSpinsTriggered, 1))})`);
console.log(`  Max win:        ${baseMaxWinX.toFixed(1)}x`);
console.log(`  Big wins (100x+): ${baseBigWins}`);
console.log(`  Time:           ${baseTime}s`);
console.log('  Cascade distribution:');
for (let i = 0; i <= MAX_CASCADES; i++) {
  if (baseCascadeHist[i] > 0) {
    const pct = (baseCascadeHist[i] / BASE_SPINS * 100).toFixed(2);
    console.log(`    ${i} cascades: ${baseCascadeHist[i].toLocaleString()} (${pct}%)`);
  }
}

// ─── Phase 2: Bonus buys ─────────────────────────────────
console.log('');
console.log('Phase 2: Bonus Buys (100K)...');
rtpState.wagered = 0;
rtpState.returned = 0;

const BONUS_COST = BET * 100;
let bonusWagered = 0;
let bonusReturned = 0;
let bonusMaxWinX = 0;
let bonusBigWins = 0;
let bonusCascadeTotal = 0;

const startBonus = Date.now();
for (let i = 0; i < BONUS_BUYS; i++) {
  bonusWagered += BONUS_COST;

  // Simulate the initial spin with forced scatters
  let grid = makeGrid();
  const positions = [];
  while (positions.length < FREE_SPINS_TRIGGER) {
    const r = Math.floor(Math.random() * NUM_RINGS);
    const s = Math.floor(Math.random() * NUM_SECTORS);
    if (!positions.some(([pr, ps]) => pr === r && ps === s)) positions.push([r, s]);
  }
  for (const [r, s] of positions) grid[r][s] = SCATTER_ID;

  // Run free spins session
  const fsWin = simulateFreeSpinsSession(BET);
  bonusReturned += fsWin;

  const winX = fsWin / BONUS_COST;
  if (winX > bonusMaxWinX) bonusMaxWinX = winX;
  if (fsWin / BET >= 100) bonusBigWins++;

  if ((i + 1) % 25_000 === 0) {
    const rtp = (bonusReturned / bonusWagered * 100).toFixed(3);
    process.stdout.write(`  ${((i + 1) / 1000).toFixed(0)}K buys... RTP: ${rtp}%\n`);
  }
}
const bonusTime = ((Date.now() - startBonus) / 1000).toFixed(1);
const bonusRtp = (bonusReturned / bonusWagered * 100).toFixed(4);

console.log('');
console.log('─── BONUS BUY RESULTS ──────────────────────');
console.log(`  Total wagered:  $${bonusWagered.toFixed(2)} (${BONUS_BUYS.toLocaleString()} × $${BONUS_COST})`);
console.log(`  Total returned: $${bonusReturned.toFixed(2)}`);
console.log(`  RTP:            ${bonusRtp}%`);
console.log(`  Max win:        ${bonusMaxWinX.toFixed(1)}x (of buy cost)`);
console.log(`  Big wins (100x+ of bet): ${bonusBigWins}`);
console.log(`  Time:           ${bonusTime}s`);

// ─── Summary ─────────────────────────────────────────────
console.log('');
console.log('═══════════════════════════════════════════════');
const totalW = baseWagered + bonusWagered;
const totalR = baseReturned + bonusReturned;
console.log(`  COMBINED RTP: ${(totalR / totalW * 100).toFixed(4)}%`);
console.log(`  Base RTP:     ${baseRtp}%`);
console.log(`  Bonus RTP:    ${bonusRtp}%`);
console.log('═══════════════════════════════════════════════');
