// BotArena deterministic auction-duel engine (zero external dependencies).

export const ORDERS_PER_PLAYING = 30;
export const INITIAL_CAPACITY = 24;
export const MIN_ORDER_SIZE = 1;
export const MAX_ORDER_SIZE = 5;
export const MIN_ORDER_CEILING = 8;
export const MAX_ORDER_CEILING = 28;
export const COST_PER_CAPACITY = 3;

export const DEFAULT_DUEL_SEED = 'bravo-07';
export const DEFAULT_LEAGUE_SEEDS = ['alpha-01', 'bravo-07', 'cobalt-19', 'delta-42', 'ember-88'];
export const DEFAULT_COMPARE_SEEDS = ['alpha-01', 'cobalt-19', 'delta-42'];

/**
 * Deterministic 32-bit FNV-1a hash of a UTF-16/ASCII string.
 */
export function fnv1a32(str) {
  let hash = 0x811c9dc5;
  const input = String(str);
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/**
 * Short 8-character lowercase hex FNV-1a digest.
 */
export function fnv1aHex(str) {
  return fnv1a32(str).toString(16).padStart(8, '0');
}

/**
 * Seeded Mulberry32 PRNG returning floats in [0, 1).
 */
export function mulberry32(seedInt) {
  let state = seedInt >>> 0;
  return function nextRandom() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Deterministically generate the 30 delivery orders for a seed.
 * Each order has size 1..5, ceiling 8..28, cost = 3 * size.
 */
export function generateOrders(seed) {
  const normalizedSeed = String(seed ?? DEFAULT_DUEL_SEED);
  const rng = mulberry32(fnv1a32(`botarena-orders:${normalizedSeed}`));
  const orders = [];
  for (let i = 0; i < ORDERS_PER_PLAYING; i++) {
    const size = MIN_ORDER_SIZE + Math.floor(rng() * (MAX_ORDER_SIZE - MIN_ORDER_SIZE + 1));
    const ceiling = MIN_ORDER_CEILING + Math.floor(rng() * (MAX_ORDER_CEILING - MIN_ORDER_CEILING + 1));
    const cost = size * COST_PER_CAPACITY;
    orders.push({
      order: i + 1,
      orderIndex: i,
      size,
      ceiling,
      cost,
    });
  }
  return orders;
}

/**
 * Validate a single hidden bid against the order rules and remaining capacity.
 */
export function validateBid(rawBid, order, remainingCapacity) {
  if (rawBid === null || rawBid === undefined) {
    return { valid: false, bid: null, reason: 'Passed' };
  }
  if (typeof rawBid !== 'number' || !Number.isInteger(rawBid)) {
    return { valid: false, bid: rawBid, reason: 'Invalid: non-integer bid' };
  }
  if (remainingCapacity < order.size) {
    return { valid: false, bid: rawBid, reason: `Invalid: capacity ${remainingCapacity} < size ${order.size}` };
  }
  if (rawBid <= order.cost) {
    return { valid: false, bid: rawBid, reason: `Invalid: bid ${rawBid} <= cost ${order.cost}` };
  }
  if (rawBid > order.ceiling) {
    return { valid: false, bid: rawBid, reason: `Invalid: bid ${rawBid} > ceiling ${order.ceiling}` };
  }
  return { valid: true, bid: rawBid, reason: 'Valid bid' };
}

/**
 * Resolve one order given both bots' raw bids and capacities before the order.
 */
export function resolveOrder(order, rawBidA, rawBidB, capacityA, capacityB) {
  const valA = validateBid(rawBidA, order, capacityA);
  const valB = validateBid(rawBidB, order, capacityB);

  let winnerSeat = null;
  let winningBid = null;
  let pointsEarned = 0;
  let reason = 'No valid bid — order unfilled';
  let isTie = false;

  if (valA.valid && valB.valid) {
    if (valA.bid < valB.bid) {
      winnerSeat = 'A';
      winningBid = valA.bid;
      pointsEarned = valA.bid - order.cost;
      reason = 'Lowest valid bid wins';
    } else if (valB.bid < valA.bid) {
      winnerSeat = 'B';
      winningBid = valB.bid;
      pointsEarned = valB.bid - order.cost;
      reason = 'Lowest valid bid wins';
    } else {
      winnerSeat = 'A';
      winningBid = valA.bid;
      pointsEarned = valA.bid - order.cost;
      reason = 'Tie → Seat A priority';
      isTie = true;
    }
  } else if (valA.valid) {
    winnerSeat = 'A';
    winningBid = valA.bid;
    pointsEarned = valA.bid - order.cost;
    reason = 'Lowest valid bid wins';
  } else if (valB.valid) {
    winnerSeat = 'B';
    winningBid = valB.bid;
    pointsEarned = valB.bid - order.cost;
    reason = 'Lowest valid bid wins';
  }

  return {
    valA,
    valB,
    winnerSeat,
    winningBid,
    pointsEarned,
    reason,
    isTie,
  };
}

function invokeBotSafely(bot, state) {
  try {
    return bot.fn(state);
  } catch {
    return null;
  }
}

/**
 * Run a single 30-order playing with Seat A and Seat B assigned.
 */
export function runPlaying(botSeatA, botSeatB, orders, seed, playingNumber) {
  let capacityA = INITIAL_CAPACITY;
  let capacityB = INITIAL_CAPACITY;
  let scoreA = 0;
  let scoreB = 0;
  const steps = [];

  for (let i = 0; i < orders.length; i++) {
    const order = orders[i];
    const ordersLeft = orders.length - i;

    const stateA = {
      order: order.order,
      ceiling: order.ceiling,
      size: order.size,
      cost: order.cost,
      ownCapacity: capacityA,
      opponentCapacity: capacityB,
      ordersLeft,
      ownScore: scoreA,
      opponentScore: scoreB,
      seat: 'A',
      seed,
      orderIndex: order.orderIndex,
    };

    const stateB = {
      order: order.order,
      ceiling: order.ceiling,
      size: order.size,
      cost: order.cost,
      ownCapacity: capacityB,
      opponentCapacity: capacityA,
      ordersLeft,
      ownScore: scoreB,
      opponentScore: scoreA,
      seat: 'B',
      seed,
      orderIndex: order.orderIndex,
    };

    const rawBidA = invokeBotSafely(botSeatA, stateA);
    const rawBidB = invokeBotSafely(botSeatB, stateB);
    const outcome = resolveOrder(order, rawBidA, rawBidB, capacityA, capacityB);

    const capacityABefore = capacityA;
    const capacityBBefore = capacityB;
    const scoreABefore = scoreA;
    const scoreBBefore = scoreB;

    if (outcome.winnerSeat === 'A') {
      capacityA -= order.size;
      scoreA += outcome.pointsEarned;
    } else if (outcome.winnerSeat === 'B') {
      capacityB -= order.size;
      scoreB += outcome.pointsEarned;
    }

    const winnerBotId =
      outcome.winnerSeat === 'A'
        ? botSeatA.id
        : outcome.winnerSeat === 'B'
          ? botSeatB.id
          : null;

    steps.push({
      playing: playingNumber,
      order: order.order,
      orderIndex: order.orderIndex,
      size: order.size,
      ceiling: order.ceiling,
      cost: order.cost,
      bidA: outcome.valA.bid,
      bidB: outcome.valB.bid,
      validA: outcome.valA.valid,
      validB: outcome.valB.valid,
      reasonA: outcome.valA.reason,
      reasonB: outcome.valB.reason,
      winnerSeat: outcome.winnerSeat,
      winnerBotId,
      winningBid: outcome.winningBid,
      pointsEarned: outcome.pointsEarned,
      reason: outcome.reason,
      isTie: outcome.isTie,
      capacityABefore,
      capacityBBefore,
      capacityAAfter: capacityA,
      capacityBAfter: capacityB,
      scoreABefore,
      scoreBBefore,
      scoreAAfter: scoreA,
      scoreBAfter: scoreB,
    });
  }

  return {
    playing: playingNumber,
    seatABotId: botSeatA.id,
    seatABotName: botSeatA.name,
    seatBBotId: botSeatB.id,
    seatBBotName: botSeatB.name,
    scoreA,
    scoreB,
    capacityRemainingA: capacityA,
    capacityRemainingB: capacityB,
    steps,
  };
}

/**
 * Compute deterministic 8-char FNV-1a hash of the canonical duel log payload.
 */
export function duelLogHash(duel) {
  const payload = {
    version: duel.version || 'botarena/v1',
    seed: String(duel.seed),
    botX: duel.botX.id,
    botY: duel.botY.id,
    orders: duel.orders.map((o) => [o.order, o.size, o.ceiling, o.cost]),
    playings: duel.playings.map((p) => ({
      playing: p.playing,
      seatABotId: p.seatABotId,
      seatBBotId: p.seatBBotId,
      scoreA: p.scoreA,
      scoreB: p.scoreB,
      steps: p.steps.map((s) => [
        s.order,
        s.bidA,
        s.bidB,
        s.validA ? 1 : 0,
        s.validB ? 1 : 0,
        s.winnerSeat,
        s.pointsEarned,
        s.capacityAAfter,
        s.capacityBAfter,
        s.scoreAAfter,
        s.scoreBAfter,
      ]),
    })),
    summary: {
      totalX: duel.summary.totalX,
      totalY: duel.summary.totalY,
      winner: duel.summary.winner,
    },
  };
  return fnv1aHex(JSON.stringify(payload));
}

/**
 * Run a full 2-playing deterministic duel (same 30 orders, seats swapped in Playing 2).
 */
export function runDuel(botX, botY, seed = DEFAULT_DUEL_SEED) {
  const normalizedSeed = String(seed ?? DEFAULT_DUEL_SEED);
  const orders = generateOrders(normalizedSeed);

  const playing1 = runPlaying(botX, botY, orders, normalizedSeed, 1);
  const playing2 = runPlaying(botY, botX, orders, normalizedSeed, 2);

  const p1ScoreX = playing1.scoreA;
  const p1ScoreY = playing1.scoreB;
  const p2ScoreX = playing2.scoreB;
  const p2ScoreY = playing2.scoreA;
  const totalX = p1ScoreX + p2ScoreX;
  const totalY = p1ScoreY + p2ScoreY;

  let winner = 'DRAW';
  if (totalX > totalY) winner = 'X';
  else if (totalY > totalX) winner = 'Y';

  const duel = {
    version: 'botarena/v1',
    seed: normalizedSeed,
    botX: { id: botX.id, name: botX.name, version: botX.version },
    botY: { id: botY.id, name: botY.name, version: botY.version },
    orders,
    playings: [playing1, playing2],
    summary: {
      p1ScoreX,
      p1ScoreY,
      p2ScoreX,
      p2ScoreY,
      totalX,
      totalY,
      winner,
      winnerBotId: winner === 'X' ? botX.id : winner === 'Y' ? botY.id : null,
      winnerBotName: winner === 'X' ? botX.name : winner === 'Y' ? botY.name : 'Draw',
    },
    logHash: '',
  };

  duel.logHash = duelLogHash(duel);
  return duel;
}

/**
 * Run a full round-robin league across all bots on a fixed seed set.
 * Each pair plays a 2-playing duel (both seat orders) per seed in `seeds`.
 */
export function runRoundRobinLeaderboard(roster, seeds = DEFAULT_LEAGUE_SEEDS) {
  const statsById = new Map();
  for (const bot of roster) {
    statsById.set(bot.id, {
      id: bot.id,
      name: bot.name,
      version: bot.version,
      style: bot.style,
      wins: 0,
      draws: 0,
      losses: 0,
      leaguePoints: 0,
      totalScore: 0,
      duelsPlayed: 0,
      averageScore: 0,
    });
  }

  const matches = [];
  for (let i = 0; i < roster.length; i++) {
    for (let j = i + 1; j < roster.length; j++) {
      const botA = roster[i];
      const botB = roster[j];
      for (const seed of seeds) {
        const duel = runDuel(botA, botB, seed);
        const recA = statsById.get(botA.id);
        const recB = statsById.get(botB.id);

        recA.duelsPlayed += 1;
        recB.duelsPlayed += 1;
        recA.totalScore += duel.summary.totalX;
        recB.totalScore += duel.summary.totalY;

        if (duel.summary.winner === 'X') {
          recA.wins += 1;
          recA.leaguePoints += 3;
          recB.losses += 1;
        } else if (duel.summary.winner === 'Y') {
          recB.wins += 1;
          recB.leaguePoints += 3;
          recA.losses += 1;
        } else {
          recA.draws += 1;
          recB.draws += 1;
          recA.leaguePoints += 1;
          recB.leaguePoints += 1;
        }

        matches.push({
          seed,
          botXId: botA.id,
          botYId: botB.id,
          totalX: duel.summary.totalX,
          totalY: duel.summary.totalY,
          winner: duel.summary.winner,
          logHash: duel.logHash,
        });
      }
    }
  }

  const standings = Array.from(statsById.values()).map((entry) => ({
    ...entry,
    averageScore: entry.duelsPlayed > 0 ? Number((entry.totalScore / entry.duelsPlayed).toFixed(2)) : 0,
  }));

  standings.sort((a, b) => {
    if (b.leaguePoints !== a.leaguePoints) return b.leaguePoints - a.leaguePoints;
    if (b.averageScore !== a.averageScore) return b.averageScore - a.averageScore;
    if (b.wins !== a.wins) return b.wins - a.wins;
    return a.name.localeCompare(b.name);
  });

  return {
    seeds: [...seeds],
    standings,
    matches,
  };
}

/**
 * Compare two versions of a bot (e.g. Taktik v1 vs v2) against the same 3 opponents on the same seeds.
 */
export function compareBotVersions(botV1, botV2, opponents, seeds = DEFAULT_COMPARE_SEEDS) {
  const perOpponent = [];
  const changedOrders = [];
  let grandTotalV1 = 0;
  let grandTotalV2 = 0;

  for (const opp of opponents) {
    let v1Score = 0;
    let v2Score = 0;
    let v1OppScore = 0;
    let v2OppScore = 0;
    let v1Wins = 0;
    let v2Wins = 0;

    for (const seed of seeds) {
      const duelV1 = runDuel(botV1, opp, seed);
      const duelV2 = runDuel(botV2, opp, seed);

      v1Score += duelV1.summary.totalX;
      v1OppScore += duelV1.summary.totalY;
      v2Score += duelV2.summary.totalX;
      v2OppScore += duelV2.summary.totalY;

      if (duelV1.summary.winner === 'X') v1Wins += 1;
      if (duelV2.summary.winner === 'X') v2Wins += 1;

      for (let pIdx = 0; pIdx < 2; pIdx++) {
        const p1 = duelV1.playings[pIdx];
        const p2 = duelV2.playings[pIdx];
        for (let sIdx = 0; sIdx < p1.steps.length; sIdx++) {
          const step1 = p1.steps[sIdx];
          const step2 = p2.steps[sIdx];
          const v1Won = step1.winnerBotId === botV1.id;
          const v2Won = step2.winnerBotId === botV2.id;
          const oppWon1 = step1.winnerBotId === opp.id;
          const oppWon2 = step2.winnerBotId === opp.id;

          const winnerChanged = v1Won !== v2Won || oppWon1 !== oppWon2;
          const pointsChanged = v1Won && v2Won && step1.pointsEarned !== step2.pointsEarned;

          if (winnerChanged || pointsChanged) {
            const label1 = v1Won
              ? `${botV1.name} won (+${step1.pointsEarned})`
              : oppWon1
                ? `${opp.name} won (+${step1.pointsEarned})`
                : 'Unfilled';
            const label2 = v2Won
              ? `${botV2.name} won (+${step2.pointsEarned})`
              : oppWon2
                ? `${opp.name} won (+${step2.pointsEarned})`
                : 'Unfilled';

            changedOrders.push({
              seed,
              playing: pIdx + 1,
              order: step1.order,
              size: step1.size,
              ceiling: step1.ceiling,
              opponentId: opp.id,
              opponentName: opp.name,
              v1Outcome: label1,
              v2Outcome: label2,
              scoreDelta: (v2Won ? step2.pointsEarned : 0) - (v1Won ? step1.pointsEarned : 0),
              summary: `${label1} → ${label2}`,
            });
          }
        }
      }
    }

    grandTotalV1 += v1Score;
    grandTotalV2 += v2Score;

    perOpponent.push({
      opponentId: opp.id,
      opponentName: opp.name,
      v1Total: v1Score,
      v2Total: v2Score,
      delta: v2Score - v1Score,
      v1OppTotal: v1OppScore,
      v2OppTotal: v2OppScore,
      v1Wins,
      v2Wins,
      duelsCount: seeds.length,
    });
  }

  changedOrders.sort((a, b) => {
    if (a.seed !== b.seed) return a.seed.localeCompare(b.seed);
    if (a.playing !== b.playing) return a.playing - b.playing;
    if (a.order !== b.order) return a.order - b.order;
    return a.opponentName.localeCompare(b.opponentName);
  });

  return {
    botV1: { id: botV1.id, name: botV1.name, version: botV1.version },
    botV2: { id: botV2.id, name: botV2.name, version: botV2.version },
    seeds: [...seeds],
    perOpponent,
    grandTotalV1,
    grandTotalV2,
    grandDelta: grandTotalV2 - grandTotalV1,
    changedOrders,
  };
}

/**
 * Export a full duel log to deterministic JSON string.
 */
export function exportDuelLogJson(duel) {
  return JSON.stringify(duel, null, 2);
}

/**
 * Import and validate a duel log JSON string, verifying rules integrity and logHash.
 */
export function importDuelLogJson(jsonText) {
  let parsed;
  try {
    parsed = JSON.parse(jsonText);
  } catch (err) {
    return {
      ok: false,
      hashVerified: false,
      error: `Invalid JSON: ${err.message}`,
    };
  }

  if (!parsed || typeof parsed !== 'object') {
    return { ok: false, hashVerified: false, error: 'Duel log must be a JSON object.' };
  }
  if (!parsed.botX?.id || !parsed.botY?.id || typeof parsed.seed !== 'string') {
    return { ok: false, hashVerified: false, error: 'Missing seed, botX, or botY fields.' };
  }
  if (!Array.isArray(parsed.orders) || parsed.orders.length !== ORDERS_PER_PLAYING) {
    return { ok: false, hashVerified: false, error: `Expected ${ORDERS_PER_PLAYING} orders.` };
  }
  if (!Array.isArray(parsed.playings) || parsed.playings.length !== 2) {
    return { ok: false, hashVerified: false, error: 'Expected 2 playings.' };
  }

  for (let p = 0; p < 2; p++) {
    const playing = parsed.playings[p];
    if (!playing || !Array.isArray(playing.steps) || playing.steps.length !== ORDERS_PER_PLAYING) {
      return { ok: false, hashVerified: false, error: `Playing ${p + 1} must contain ${ORDERS_PER_PLAYING} steps.` };
    }
    for (const s of playing.steps) {
      if (s.capacityAAfter < 0 || s.capacityBAfter < 0) {
        return { ok: false, hashVerified: false, error: `Negative capacity detected in playing ${p + 1} order ${s.order}.` };
      }
    }
  }

  const computedHash = duelLogHash(parsed);
  const expectedHash = typeof parsed.logHash === 'string' ? parsed.logHash : '';
  const hashVerified = computedHash === expectedHash;

  return {
    ok: hashVerified,
    duel: parsed,
    hashVerified,
    computedHash,
    expectedHash,
    error: hashVerified
      ? null
      : `Log hash mismatch: expected ${expectedHash || '(none)'}, computed ${computedHash}.`,
  };
}
