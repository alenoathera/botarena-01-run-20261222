# BotArena — Deterministic Auction Duel

[![make.fun · u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![rank](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/alenoathera/botarena-01-run-20261222/rank.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![reward](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/alenoathera/botarena-01-run-20261222/reward.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)

An offline, zero-dependency, deterministic sealed-bid auction arena where autonomous bots duel across 30 delivery orders with swapped seats, full step-by-step replay, round-robin league standings, version comparison, and verifiable JSON duel logs.

## How to Open

```bash
node serve.ts
# Open http://127.0.0.1:4173/ in your browser
```

Or serve `game/` with any static HTTP server (e.g. `python3 -m http.server --directory game 4173`).

## Duel Rules

- **30 delivery orders** per sequence: each order has `size` (`1..5` capacity units) and price `ceiling` (`8..28` points), deterministically generated from the duel seed via `mulberry32(fnv1a32(...))`.
- Each bot starts **each playing** with **24 capacity units**.
- Per order, both bots submit one hidden integer bid or `null` (pass).
- A bid is valid only if:
  1. It is an integer,
  2. `bid > cost` where `cost = 3 * size`,
  3. `bid <= ceiling`, and
  4. `ownCapacity >= size`.
- **Lowest valid bid wins.** Equal valid bids resolve by fixed seat priority: **Seat A has priority** (`Tie → Seat A priority`).
- Winner spends `size` capacity and earns `bid - cost` points. If neither bot submits a valid bid, the order is unfilled (`No valid bid — order unfilled`).
- **Swapped seats:** The exact same 30-order sequence is played twice (`Playing 1` and `Playing 2`). Capacities reset to `24` for Playing 2, and seats swap so both bots hold Seat A once. Higher combined score wins; equal totals draw.

## Bot Interface

Each bot is a pure function implementing `receiveVisibleStateReturnBid` in `game/src/bots.js`:

```js
export function myBot(state) {
  // state = {
  //   order, ceiling, size, cost,
  //   ownCapacity, opponentCapacity, ordersLeft,
  //   ownScore, opponentScore, seat, seed, orderIndex
  // }
  if (state.ownCapacity < state.size || state.ceiling <= state.cost) return null;
  return state.cost + 1; // integer in [cost + 1, ceiling] or null
}
```

### Included Bots (6 total)

1. `sprintVolumeBot` — bids just above cost to capture volume while capacity lasts.
2. `margeMarginBot` — targets high-margin orders near ceiling, passing thin orders.
3. `taktikAdaptiveBotV1` — scales markup from remaining capacity ratio.
4. `taktikAdaptiveBotV2` — paces capacity against `ordersLeft`, spends down spare capacity in endgame, and exploits opponent capacity lockouts.
5. `zufallSeededRandomBot` — deterministic pseudo-random bidding seeded by `(seed, seat, orderIndex)`.
6. `ledgerValueBot` — filters orders by profit-per-capacity threshold.

## How to Add a Bot

1. Export a pure function in `game/src/bots.js` accepting the visible `state` object and returning a valid integer bid or `null`.
2. Add an entry (`{ id, name, fnName, version, style, fn }`) to `BOT_ROSTER` in `game/src/bots.js`.
3. It will automatically appear in Arena, Replay, and the Round-Robin Leaderboard.

## Determinism, Seed & Log Hash

Same `seed` + same bot pair always produces the exact same 2-playing log and 8-character FNV-1a `duelLogHash`. Export any duel with `exportDuelLogJson` and verify/reload it with `importDuelLogJson` in the **Developer** tab.
