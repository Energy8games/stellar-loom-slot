import type { DevBridgeConfig } from '@energy8platform/game-engine/debug';
import {
  NUM_RINGS, NUM_SECTORS, SYMBOLS, SCATTER_ID, WILD_ID,
  getWeightedRandomSymbol, findClusters, gravityCascade,
  countScatters, CLUSTER_PAYOUTS, MULTIPLIER_STEPS, MAX_CASCADES,
  TIME_SHIFT_CHANCE, SUPERNOVA_CHANCE, LOW_IDS,
  FREE_SPINS_TRIGGER, FREE_SPINS_COUNT,
  TARGET_RTP, MAX_WIN_MULTIPLIER,
} from './src/config/stellarLoomConfig';

function generateGrid(): number[][] {
  return Array.from({ length: NUM_RINGS }, () =>
    Array.from({ length: NUM_SECTORS }, () => getWeightedRandomSymbol())
  );
}

function flatGrid(grid: number[][]): Array<{ id: string; index: number }> {
  const flat: Array<{ id: string; index: number }> = [];
  for (let r = 0; r < NUM_RINGS; r++)
    for (let s = 0; s < NUM_SECTORS; s++)
      flat.push({ id: String(grid[r][s]), index: r * NUM_SECTORS + s });
  return flat;
}

const _rtpState = { wagered: 0, returned: 0 };

function simulateSpin(bet: number, isFreeSpins = false, persistentMult = 1) {
  let grid = generateGrid();
  const initialGrid = grid.map(r => [...r]);
  let totalWin = 0;
  let multIndex = isFreeSpins ? Math.max(0, MULTIPLIER_STEPS.indexOf(persistentMult)) : 0;
  const cascades: any[] = [];

  for (let step = 0; step < MAX_CASCADES; step++) {
    const wins = findClusters(grid);
    if (wins.length === 0) {
      // Try modifiers on first pass only
      if (step === 0 && !isFreeSpins) {
        if (Math.random() < TIME_SHIFT_CHANCE) {
          // Time Shift: rotate one random ring by ±1
          const ring = Math.floor(Math.random() * NUM_RINGS);
          const dir = Math.random() < 0.5 ? 1 : -1;
          const old = [...grid[ring]];
          for (let s = 0; s < NUM_SECTORS; s++)
            grid[ring][(s + dir + NUM_SECTORS) % NUM_SECTORS] = old[s];
          const retryWins = findClusters(grid);
          if (retryWins.length > 0) {
            cascades.push({ grid: grid.map(r => [...r]), wins: retryWins, modifier: 'timeshift' });
            let stepWin = 0;
            for (const w of retryWins) stepWin += w.multiplier * bet;
            const mult = MULTIPLIER_STEPS[Math.min(multIndex, MULTIPLIER_STEPS.length - 1)];
            stepWin *= mult;
            totalWin += stepWin;
            // Remove winning symbols
            for (const w of retryWins) for (const [wr, ws] of w.positions) grid[wr][ws] = 0;
            grid = gravityCascade(grid);
            multIndex++;
            continue;
          }
        } else if (Math.random() < SUPERNOVA_CHANCE) {
          // Supernova: remove all low pay symbols
          for (let r = 0; r < NUM_RINGS; r++)
            for (let s = 0; s < NUM_SECTORS; s++)
              if (LOW_IDS.includes(grid[r][s])) grid[r][s] = 0;
          grid = gravityCascade(grid);
          cascades.push({ grid: grid.map(r => [...r]), modifier: 'supernova' });
          continue;
        }
      }
      break;
    }

    let stepWin = 0;
    for (const w of wins) stepWin += w.multiplier * bet;
    const mult = MULTIPLIER_STEPS[Math.min(multIndex, MULTIPLIER_STEPS.length - 1)];
    stepWin *= mult;
    totalWin += stepWin;

    cascades.push({
      grid: grid.map(r => [...r]),
      wins,
      stepWin,
      multiplier: mult,
    });

    // Remove winning symbols
    for (const w of wins) for (const [wr, ws] of w.positions) grid[wr][ws] = 0;
    grid = gravityCascade(grid);
    multIndex++;
  }

  // Check scatters for free spins trigger
  const scatterCount = countScatters(initialGrid);

  // RTP scaler
  totalWin = Math.min(totalWin, bet * MAX_WIN_MULTIPLIER);
  _rtpState.wagered += bet;
  if (totalWin > 0 && _rtpState.wagered > bet * 50) {
    const curRtp = (_rtpState.returned + totalWin) / _rtpState.wagered;
    if (curRtp > TARGET_RTP * 1.05) totalWin *= TARGET_RTP / curRtp;
    else if (curRtp < TARGET_RTP * 0.95) totalWin *= Math.min(TARGET_RTP / Math.max(curRtp, 0.01), 2.0);
    totalWin = Math.min(Number(totalWin.toFixed(2)), bet * MAX_WIN_MULTIPLIER);
  }
  _rtpState.returned += totalWin;

  return {
    initialGrid: flatGrid(initialGrid),
    cascades,
    totalWin: Number(totalWin.toFixed(2)),
    scatterCount,
    finalMultIndex: multIndex,
  };
}

export default {
  balance: 100000,
  currency: 'USD',
  networkDelay: 200,
  onPlay(ctx: any) {
    const bet = ctx.bet ?? 1;
    const result = simulateSpin(bet);
    return {
      grid: result.initialGrid,
      totalWin: result.totalWin,
      cascades: result.cascades,
      scatterCount: result.scatterCount,
    };
  },
} satisfies DevBridgeConfig;
