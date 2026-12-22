// BotArena deterministic bot roster (6 strategies, including Taktik v1/v2 comparison pair).

import { fnv1a32, mulberry32 } from './engine.js';

/**
 * Standard BotArena bot interface:
 * Receives visible state for a single order and returns an integer bid in [cost + 1, ceiling] or null (pass).
 *
 * Visible state shape:
 * {
 *   order,            // 1..30
 *   ceiling,          // 8..28
 *   size,             // 1..5
 *   cost,             // 3 * size
 *   ownCapacity,      // 0..24
 *   opponentCapacity, // 0..24
 *   ordersLeft,       // 30..1 (inclusive of current order)
 *   ownScore,         // integer
 *   opponentScore,    // integer
 *   seat,             // 'A' | 'B'
 *   seed,             // string
 *   orderIndex        // 0..29
 * }
 */
export function receiveVisibleStateReturnBid(botFn, visibleState) {
  const bid = botFn(visibleState);
  if (bid === null || bid === undefined) return null;
  if (!Number.isInteger(bid)) return null;
  if (visibleState.ownCapacity < visibleState.size) return null;
  if (bid <= visibleState.cost || bid > visibleState.ceiling) return null;
  return bid;
}

function clampValidBid(candidate, cost, ceiling) {
  if (ceiling <= cost) return null;
  const floored = Math.round(candidate);
  return Math.max(cost + 1, Math.min(ceiling, floored));
}

/**
 * 1. Sprint Volume — bids just above cost to capture volume while capacity lasts.
 */
export function sprintVolumeBot(state) {
  const { size, cost, ceiling, ownCapacity } = state;
  if (ownCapacity < size || ceiling <= cost) return null;
  const bump = size <= 3 ? 1 : 2;
  return clampValidBid(cost + bump, cost, ceiling);
}

/**
 * 2. Marge Margin — targets wide-margin orders and bids near ceiling; passes thin orders.
 */
export function margeMarginBot(state) {
  const { size, cost, ceiling, ownCapacity, ordersLeft } = state;
  if (ownCapacity < size || ceiling <= cost) return null;
  const maxProfit = ceiling - cost;
  const minDesired = ordersLeft <= 4 ? 2 : Math.max(4, size + 2);
  if (maxProfit < minDesired) return null;
  const target = cost + Math.ceil(maxProfit * 0.72);
  return clampValidBid(target, cost, ceiling);
}

/**
 * 3. Taktik Adaptive v1 — scales bid markup based on remaining capacity ratio.
 */
export function taktikAdaptiveBotV1(state) {
  const { size, cost, ceiling, ownCapacity, ordersLeft } = state;
  if (ownCapacity < size || ceiling <= cost) return null;
  const maxProfit = ceiling - cost;
  if (maxProfit < 2 && ordersLeft > 6) return null;

  const capRatio = ownCapacity / 24;
  const greed = 0.25 + 0.45 * (1 - capRatio);
  const candidate = cost + Math.max(1, Math.round(maxProfit * greed));
  return clampValidBid(candidate, cost, ceiling);
}

/**
 * 4. Taktik Adaptive v2 — capacity pacing by ordersLeft, endgame spend-down, and opponent-capacity exploit.
 */
export function taktikAdaptiveBotV2(state) {
  const {
    size,
    cost,
    ceiling,
    ownCapacity,
    opponentCapacity,
    ordersLeft,
    ownScore,
    opponentScore,
    seat,
  } = state;

  if (ownCapacity < size || ceiling <= cost) return null;
  const maxProfit = ceiling - cost;

  // If opponent lacks capacity for this order, we win unopposed at ceiling.
  if (opponentCapacity < size) {
    return ceiling;
  }

  // Pace capacity against remaining orders; loosen in endgame so capacity isn't stranded.
  const paceReserve = ordersLeft * 1.15;
  const excessCapacity = ownCapacity - paceReserve;
  const profitPerUnit = maxProfit / size;

  if (ordersLeft > 10 && excessCapacity < -2 && profitPerUnit < 1.6) {
    return null;
  }

  let fraction;
  if (ordersLeft <= 6 && ownCapacity >= size * 2) {
    // Endgame spend-down: bid aggressively to convert remaining capacity into points.
    fraction = 0.16;
  } else if (excessCapacity > 4) {
    // Plenty of spare capacity: undercut opponent aggressively.
    fraction = 0.24;
  } else if (excessCapacity < -3) {
    // Tight capacity: demand higher margin.
    fraction = 0.58;
  } else {
    fraction = 0.36;
  }

  // Trailing late or sitting in Seat B (loses ties): shave 1 point when safe.
  let target = cost + Math.max(1, Math.round(maxProfit * fraction));
  if (seat === 'B' && target > cost + 1 && (ordersLeft <= 12 || ownScore < opponentScore)) {
    target -= 1;
  }

  return clampValidBid(target, cost, ceiling);
}

/**
 * 5. Zufall Seeded Random — deterministic pseudo-random bid per seed + seat + orderIndex.
 */
export function zufallSeededRandomBot(state) {
  const { size, cost, ceiling, ownCapacity, seat, seed, orderIndex } = state;
  if (ownCapacity < size || ceiling <= cost) return null;

  const rng = mulberry32(fnv1a32(`zufall:${seed}:${seat}:${orderIndex}`));
  const maxProfit = ceiling - cost;

  // Deterministically pass 20% of low-margin orders.
  if (maxProfit <= 2 && rng() < 0.25) return null;
  if (rng() < 0.1) return null;

  const minBid = cost + 1;
  const span = ceiling - minBid + 1;
  return minBid + Math.floor(rng() * span);
}

/**
 * 6. Ledger Value — bids strictly by profit-per-capacity threshold.
 */
export function ledgerValueBot(state) {
  const { size, cost, ceiling, ownCapacity, ordersLeft } = state;
  if (ownCapacity < size || ceiling <= cost) return null;

  const maxProfit = ceiling - cost;
  const efficiency = maxProfit / size;
  const threshold = ordersLeft <= 7 && ownCapacity >= 6 ? 1.0 : 1.75;
  if (efficiency < threshold) return null;

  const bid = cost + Math.max(1, Math.round(maxProfit * 0.42));
  return clampValidBid(bid, cost, ceiling);
}

export const BOT_ROSTER = [
  {
    id: 'sprint',
    name: 'Sprint Volume',
    fnName: 'sprintVolumeBot',
    version: 'v1',
    style: 'Low-margin volume rush',
    fn: sprintVolumeBot,
  },
  {
    id: 'marge',
    name: 'Marge Margin',
    fnName: 'margeMarginBot',
    version: 'v1',
    style: 'High-margin selective',
    fn: margeMarginBot,
  },
  {
    id: 'taktik-v1',
    name: 'Taktik v1',
    fnName: 'taktikAdaptiveBotV1',
    version: 'v1',
    style: 'Capacity-ratio adaptive',
    fn: taktikAdaptiveBotV1,
  },
  {
    id: 'taktik-v2',
    name: 'Taktik v2',
    fnName: 'taktikAdaptiveBotV2',
    version: 'v2',
    style: 'Paced adaptive + endgame spend-down',
    fn: taktikAdaptiveBotV2,
  },
  {
    id: 'zufall',
    name: 'Zufall RNG',
    fnName: 'zufallSeededRandomBot',
    version: 'v1',
    style: 'Seeded pseudo-random',
    fn: zufallSeededRandomBot,
  },
  {
    id: 'ledger',
    name: 'Ledger Value',
    fnName: 'ledgerValueBot',
    version: 'v1',
    style: 'Profit-per-capacity threshold',
    fn: ledgerValueBot,
  },
];

export function getBotById(id) {
  return BOT_ROSTER.find((b) => b.id === id) || BOT_ROSTER[0];
}
