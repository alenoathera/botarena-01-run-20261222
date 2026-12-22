// BotArena UI controller: wires Arena, Replay, Leaderboard, Version Comparison, and Developer screens.

import {
  DEFAULT_COMPARE_SEEDS,
  DEFAULT_DUEL_SEED,
  DEFAULT_LEAGUE_SEEDS,
  INITIAL_CAPACITY,
  ORDERS_PER_PLAYING,
  compareBotVersions,
  exportDuelLogJson,
  importDuelLogJson,
  runDuel,
  runRoundRobinLeaderboard,
} from './engine.js';
import { BOT_ROSTER, getBotById } from './bots.js';

const state = {
  activeTab: 'arena',
  botXId: 'taktik-v2',
  botYId: 'ledger',
  seed: DEFAULT_DUEL_SEED,
  duel: null,
  arenaStep: 0, // 0..59 (0..29 Playing 1, 30..59 Playing 2)
  replayStep: 11, // 0..59
  playTimer: null,
};

function $(id) {
  return document.getElementById(id);
}

function populateBotSelect(selectEl, selectedId) {
  selectEl.innerHTML = '';
  for (const bot of BOT_ROSTER) {
    const opt = document.createElement('option');
    opt.value = bot.id;
    opt.textContent = `${bot.name} (${bot.version})`;
    if (bot.id === selectedId) opt.selected = true;
    selectEl.appendChild(opt);
  }
}

function switchTab(tabName) {
  state.activeTab = tabName;
  if (state.playTimer && tabName !== 'arena') stopPlayback();

  document.querySelectorAll('.tab-btn').forEach((btn) => {
    const active = btn.dataset.tab === tabName;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', String(active));
  });

  document.querySelectorAll('.screen').forEach((sec) => {
    sec.classList.toggle('active', sec.id === `screen-${tabName}`);
  });

  if (tabName === 'replay') renderReplay();
  if (tabName === 'developer') refreshDeveloperJson();
}

function computeAndLoadDuel(botXId, botYId, seed) {
  state.botXId = botXId;
  state.botYId = botYId;
  state.seed = String(seed || DEFAULT_DUEL_SEED).trim() || DEFAULT_DUEL_SEED;

  const botX = getBotById(state.botXId);
  const botY = getBotById(state.botYId);
  state.duel = runDuel(botX, botY, state.seed);

  $('arena-bot-x').value = botX.id;
  $('arena-bot-y').value = botY.id;
  $('arena-seed').value = state.seed;
  $('replay-bot-x').value = botX.id;
  $('replay-bot-y').value = botY.id;
  $('replay-seed').value = state.seed;
}

function getStepContext(duel, globalStep) {
  const clamped = Math.max(0, Math.min(59, globalStep));
  const playingIndex = clamped < ORDERS_PER_PLAYING ? 0 : 1;
  const orderIndex = clamped % ORDERS_PER_PLAYING;
  const playing = duel.playings[playingIndex];
  const step = playing.steps[orderIndex];
  return { clamped, playingIndex, orderIndex, playing, step };
}

function formatBidText(bid, valid, reason) {
  if (bid === null || bid === undefined) return { text: 'PASS', note: reason || 'Passed' };
  return { text: String(bid), note: valid ? 'Valid bid' : reason };
}

function renderTimelineStrip(containerEl, duel, playingIndex, activeOrderIndex, onClickOrder) {
  containerEl.innerHTML = '';
  const playing = duel.playings[playingIndex];
  for (let i = 0; i < playing.steps.length; i++) {
    const s = playing.steps[i];
    const cell = document.createElement('button');
    cell.type = 'button';
    cell.className = 'tl-cell';
    cell.textContent = String(s.order);
    cell.title = `Playing ${playingIndex + 1} Order ${s.order}: ${s.reason}`;

    if (s.winnerBotId === duel.botX.id) cell.classList.add('win-x');
    else if (s.winnerBotId === duel.botY.id) cell.classList.add('win-y');
    else cell.classList.add('unfilled');

    if (s.isTie) cell.classList.add('tie-order');
    if (i === activeOrderIndex) cell.classList.add('active-step');

    cell.addEventListener('click', () => onClickOrder(playingIndex, i));
    containerEl.appendChild(cell);
  }
}

function renderArena() {
  const duel = state.duel;
  const { playingIndex, orderIndex, step } = getStepContext(duel, state.arenaStep);
  const botX = getBotById(duel.botX.id);
  const botY = getBotById(duel.botY.id);

  $('arena-seed-display').textContent = duel.seed;
  $('arena-hash-display').textContent = duel.logHash;

  // In Playing 1: Bot X is Seat A, Bot Y is Seat B.
  // In Playing 2: Bot Y is Seat A, Bot X is Seat B.
  const xIsSeatA = playingIndex === 0;
  const seatLabelX = xIsSeatA ? 'SEAT A · TIE PRIORITY' : 'SEAT B';
  const seatLabelY = xIsSeatA ? 'SEAT B' : 'SEAT A · TIE PRIORITY';

  const seatElX = $('arena-seat-x');
  const seatElY = $('arena-seat-y');
  seatElX.textContent = seatLabelX;
  seatElX.className = `seat-badge ${xIsSeatA ? 'seat-a' : 'seat-b'}`;
  seatElY.textContent = seatLabelY;
  seatElY.className = `seat-badge ${xIsSeatA ? 'seat-b' : 'seat-a'}`;

  $('arena-name-x').textContent = botX.name;
  $('arena-style-x').textContent = botX.style;
  $('arena-name-y').textContent = botY.name;
  $('arena-style-y').textContent = botY.style;

  const scoreX = xIsSeatA ? step.scoreAAfter : step.scoreBAfter;
  const scoreY = xIsSeatA ? step.scoreBAfter : step.scoreAAfter;
  const capX = xIsSeatA ? step.capacityAAfter : step.capacityBAfter;
  const capY = xIsSeatA ? step.capacityBAfter : step.capacityAAfter;

  const bidXRaw = xIsSeatA ? step.bidA : step.bidB;
  const validX = xIsSeatA ? step.validA : step.validB;
  const reasonX = xIsSeatA ? step.reasonA : step.reasonB;
  const bidYRaw = xIsSeatA ? step.bidB : step.bidA;
  const validY = xIsSeatA ? step.validB : step.validA;
  const reasonY = xIsSeatA ? step.reasonB : step.reasonA;

  $('arena-score-x').textContent = String(scoreX);
  $('arena-score-y').textContent = String(scoreY);
  $('arena-cap-text-x').textContent = `${capX} / ${INITIAL_CAPACITY}`;
  $('arena-cap-text-y').textContent = `${capY} / ${INITIAL_CAPACITY}`;
  $('arena-cap-bar-x').style.width = `${(capX / INITIAL_CAPACITY) * 100}%`;
  $('arena-cap-bar-y').style.width = `${(capY / INITIAL_CAPACITY) * 100}%`;

  const fmtX = formatBidText(bidXRaw, validX, reasonX);
  const fmtY = formatBidText(bidYRaw, validY, reasonY);
  $('arena-bid-x').textContent = fmtX.text;
  $('arena-bid-note-x').textContent = fmtX.note;
  $('arena-bid-y').textContent = fmtY.text;
  $('arena-bid-note-y').textContent = fmtY.note;

  const xWonOrder = step.winnerBotId === botX.id;
  const yWonOrder = step.winnerBotId === botY.id;

  $('arena-card-x').classList.toggle('winner-glow', xWonOrder);
  $('arena-card-y').classList.toggle('winner-glow', yWonOrder);
  $('arena-bid-box-x').classList.toggle('winner-bid', xWonOrder);
  $('arena-bid-box-y').classList.toggle('winner-bid', yWonOrder);

  // Playing & totals banner
  $('arena-playing-badge').textContent = `PLAYING ${playingIndex + 1} / 2`;
  $('arena-swap-note').textContent = xIsSeatA
    ? `Seat A = ${botX.name} (Tie Priority) · Seat B = ${botY.name}`
    : `Seats Swapped — Seat A = ${botY.name} (Tie Priority) · Seat B = ${botX.name}`;

  const p1X = playingIndex === 0 ? scoreX : duel.summary.p1ScoreX;
  const p1Y = playingIndex === 0 ? scoreY : duel.summary.p1ScoreY;
  const p2X = playingIndex === 1 ? scoreX : 0;
  const p2Y = playingIndex === 1 ? scoreY : 0;
  const runningX = p1X + p2X;
  const runningY = p1Y + p2Y;

  $('arena-p1-x').textContent = String(p1X);
  $('arena-p1-y').textContent = String(p1Y);
  $('arena-p2-x').textContent = playingIndex === 1 ? String(p2X) : '—';
  $('arena-p2-y').textContent = playingIndex === 1 ? String(p2Y) : '—';
  $('arena-total-x').textContent = String(runningX);
  $('arena-total-y').textContent = String(runningY);
  $('arena-match-status').textContent = `Running Duel Total: ${botX.name} ${runningX} — ${runningY} ${botY.name}`;

  // Center order card
  $('arena-order-num').textContent = `ORDER ${step.order} / ${ORDERS_PER_PLAYING}`;
  $('arena-orders-left').textContent = `${ORDERS_PER_PLAYING - orderIndex} left in playing`;
  $('arena-order-size').textContent = String(step.size);
  $('arena-order-cost').textContent = String(step.cost);
  $('arena-order-ceiling').textContent = String(step.ceiling);

  const outcomeBox = $('arena-outcome-box');
  outcomeBox.className = 'outcome-box';
  if (!step.winnerSeat) {
    outcomeBox.classList.add('outcome-unfilled');
    $('arena-outcome-winner').textContent = 'Order Unfilled (0 pts)';
  } else {
    outcomeBox.classList.add(step.isTie ? 'outcome-tie' : 'outcome-win');
    const winBotName = xWonOrder ? botX.name : botY.name;
    $('arena-outcome-winner').textContent = `${winBotName} (Seat ${step.winnerSeat}) wins +${step.pointsEarned} pts`;
  }
  $('arena-outcome-reason').textContent = step.reason;

  $('arena-p1-switch').classList.toggle('active', playingIndex === 0);
  $('arena-p2-switch').classList.toggle('active', playingIndex === 1);
  $('leg-name-x').textContent = botX.name;
  $('leg-name-y').textContent = botY.name;

  renderTimelineStrip($('arena-timeline'), duel, playingIndex, orderIndex, (pIdx, oIdx) => {
    state.replayStep = pIdx * ORDERS_PER_PLAYING + oIdx;
    switchTab('replay');
  });
}

function renderReplay() {
  const duel = state.duel;
  const { clamped, playingIndex, orderIndex, playing, step } = getStepContext(duel, state.replayStep);

  $('replay-seed-big').textContent = duel.seed;
  $('replay-hash-big').textContent = duel.logHash;
  $('replay-matchup-label').textContent = `${duel.botX.name} vs ${duel.botY.name}`;
  const winLabel =
    duel.summary.winner === 'DRAW' ? 'Draw' : `${duel.summary.winnerBotName} wins`;
  $('replay-final-label').textContent = `Final: ${duel.summary.totalX} — ${duel.summary.totalY} (${winLabel})`;

  $('replay-step-label').textContent = `P${playingIndex + 1} · Order ${step.order}/30`;
  $('replay-slider').value = String(clamped);
  $('replay-p1-btn').classList.toggle('active', playingIndex === 0);
  $('replay-p2-btn').classList.toggle('active', playingIndex === 1);

  $('replay-name-a').textContent = playing.seatABotName;
  $('replay-name-b').textContent = playing.seatBBotName;
  $('replay-score-a').textContent = String(step.scoreAAfter);
  $('replay-score-b').textContent = String(step.scoreBAfter);

  const fmtA = formatBidText(step.bidA, step.validA, step.reasonA);
  const fmtB = formatBidText(step.bidB, step.validB, step.reasonB);
  $('replay-bid-a').textContent = fmtA.text;
  $('replay-bid-b').textContent = fmtB.text;

  const validAEl = $('replay-valid-a');
  validAEl.textContent = step.validA ? 'Valid bid' : step.reasonA;
  validAEl.className = `valid-pill ${step.validA ? 'valid' : 'invalid'}`;

  const validBEl = $('replay-valid-b');
  validBEl.textContent = step.validB ? 'Valid bid' : step.reasonB;
  validBEl.className = `valid-pill ${step.validB ? 'valid' : 'invalid'}`;

  $('replay-cap-a').textContent = `${step.capacityABefore} → ${step.capacityAAfter}`;
  $('replay-cap-b').textContent = `${step.capacityBBefore} → ${step.capacityBAfter}`;
  $('replay-delta-a').textContent = step.winnerSeat === 'A' ? `+${step.pointsEarned}` : '+0';
  $('replay-delta-b').textContent = step.winnerSeat === 'B' ? `+${step.pointsEarned}` : '+0';

  $('replay-seat-a-card').classList.toggle('winner-glow', step.winnerSeat === 'A');
  $('replay-seat-b-card').classList.toggle('winner-glow', step.winnerSeat === 'B');

  $('replay-order-badge').textContent = `PLAYING ${playingIndex + 1} · ORDER ${step.order} / ${ORDERS_PER_PLAYING}`;
  $('replay-size').textContent = String(step.size);
  $('replay-cost').textContent = String(step.cost);
  $('replay-ceiling').textContent = String(step.ceiling);

  const outcomeBox = $('replay-outcome-box');
  outcomeBox.className = 'outcome-box';
  if (!step.winnerSeat) {
    outcomeBox.classList.add('outcome-unfilled');
    $('replay-winner-line').textContent = 'Order Unfilled (0 pts)';
  } else {
    outcomeBox.classList.add(step.isTie ? 'outcome-tie' : 'outcome-win');
    const seatName = step.winnerSeat === 'A' ? playing.seatABotName : playing.seatBBotName;
    $('replay-winner-line').textContent = `${seatName} (Seat ${step.winnerSeat}) wins +${step.pointsEarned} pts`;
  }
  $('replay-reason-line').textContent = step.reason;
  $('replay-playing-breakdown').textContent =
    `Playing 1 (Seat A=${duel.botX.name}): ${duel.summary.p1ScoreX} — ${duel.summary.p1ScoreY}  |  Playing 2 (Seat A=${duel.botY.name}): ${duel.summary.p2ScoreX} — ${duel.summary.p2ScoreY}`;
  $('replay-hash-verified').textContent = `Hash ${duel.logHash} Verified`;

  renderTimelineStrip($('replay-timeline'), duel, playingIndex, orderIndex, (pIdx, oIdx) => {
    state.replayStep = pIdx * ORDERS_PER_PLAYING + oIdx;
    renderReplay();
  });
}

function renderLeaderboard() {
  const result = runRoundRobinLeaderboard(BOT_ROSTER, DEFAULT_LEAGUE_SEEDS);
  $('leaderboard-subtitle').textContent = `All ${BOT_ROSTER.length} bots · every pair plays both seat orders on ${result.seeds.length} fixed seeds (${result.seeds.join(', ')}) · 3 pts Win / 1 pt Draw / 0 pts Loss.`;
  $('leaderboard-meta').textContent = `${result.matches.length} Duels · ${result.matches.length * 2} Playings`;

  const tbody = $('leaderboard-tbody');
  tbody.innerHTML = '';
  result.standings.forEach((row, idx) => {
    const tr = document.createElement('tr');
    const rankCls = idx < 3 ? `rank-${idx + 1}` : '';
    tr.innerHTML = `
      <td><span class="rank-badge ${rankCls}">#${idx + 1}</span></td>
      <td><strong>${row.name}</strong> <span class="muted-note">(${row.version})</span></td>
      <td>${row.style}</td>
      <td class="num">${row.wins}</td>
      <td class="num">${row.draws}</td>
      <td class="num">${row.losses}</td>
      <td class="num"><strong>${row.leaguePoints}</strong></td>
      <td class="num">${row.averageScore.toFixed(2)}</td>
      <td class="num">${row.totalScore}</td>
    `;
    tbody.appendChild(tr);
  });
}

function renderVersionComparison() {
  const v1 = getBotById('taktik-v1');
  const v2 = getBotById('taktik-v2');
  const opponents = [getBotById('sprint'), getBotById('marge'), getBotById('ledger')];
  const cmp = compareBotVersions(v1, v2, opponents, DEFAULT_COMPARE_SEEDS);

  $('compare-subtitle').textContent = `${v1.name} vs ${v2.name} against ${opponents.map((o) => o.name).join(', ')} on fixed seeds: ${cmp.seeds.join(', ')}.`;
  $('cmp-v1-total').textContent = String(cmp.grandTotalV1);
  $('cmp-v2-total').textContent = String(cmp.grandTotalV2);
  const deltaEl = $('cmp-delta-total');
  deltaEl.textContent = `${cmp.grandDelta >= 0 ? '+' : ''}${cmp.grandDelta}`;
  deltaEl.className = `kpi-val ${cmp.grandDelta >= 0 ? 'pos-text' : 'neg-text'}`;
  $('cmp-changed-count').textContent = String(cmp.changedOrders.length);

  const oppBody = $('compare-opp-tbody');
  oppBody.innerHTML = '';
  for (const row of cmp.perOpponent) {
    const tr = document.createElement('tr');
    const sign = row.delta >= 0 ? '+' : '';
    const cls = row.delta >= 0 ? 'pos-text' : 'neg-text';
    tr.innerHTML = `
      <td style="white-space: nowrap;"><strong>${row.opponentName}</strong></td>
      <td class="num">${row.v1Total}</td>
      <td class="num"><strong>${row.v2Total}</strong></td>
      <td class="num ${cls}"><strong>${sign}${row.delta}</strong></td>
      <td class="num" style="white-space: nowrap;">${row.v1Wins}/${row.duelsCount} &rarr; ${row.v2Wins}/${row.duelsCount}</td>
    `;
    oppBody.appendChild(tr);
  }

  const diffBody = $('compare-diff-tbody');
  diffBody.innerHTML = '';
  for (const ch of cmp.changedOrders.slice(0, 60)) {
    const tr = document.createElement('tr');
    const sign = ch.scoreDelta >= 0 ? '+' : '';
    const cls = ch.scoreDelta >= 0 ? 'pos-text' : 'neg-text';
    tr.innerHTML = `
      <td><code>${ch.seed}</code> · P${ch.playing} #${ch.order}</td>
      <td>${ch.opponentName}</td>
      <td>${ch.summary}</td>
      <td class="num ${cls}"><strong>${sign}${ch.scoreDelta}</strong></td>
    `;
    diffBody.appendChild(tr);
  }
}

function setDevStatus(msg, isError = false) {
  const el = $('dev-status');
  el.textContent = msg;
  el.classList.toggle('error', isError);
}

function refreshDeveloperJson() {
  $('dev-json-area').value = exportDuelLogJson(state.duel);
  setDevStatus(`Loaded active duel (${state.duel.seed}) — hash ${state.duel.logHash} verified.`);
}

function downloadCurrentDuelJson() {
  const json = exportDuelLogJson(state.duel);
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `botarena-${state.duel.seed}-${state.duel.logHash}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

function handleImportJsonText(rawText) {
  const res = importDuelLogJson(rawText);
  if (!res.ok) {
    setDevStatus(res.error || 'Import failed.', true);
    return;
  }
  state.duel = res.duel;
  state.seed = res.duel.seed;
  state.botXId = res.duel.botX.id;
  state.botYId = res.duel.botY.id;
  state.replayStep = 0;
  setDevStatus(`Imported duel ${res.duel.seed} — logHash ${res.computedHash} verified.`);
  switchTab('replay');
}

function stopPlayback() {
  if (state.playTimer) {
    clearInterval(state.playTimer);
    state.playTimer = null;
  }
  $('arena-play-btn').textContent = 'Play';
}

function togglePlayback() {
  if (state.playTimer) {
    stopPlayback();
    return;
  }
  if (state.arenaStep >= 59) state.arenaStep = 0;
  $('arena-play-btn').textContent = 'Pause';
  state.playTimer = setInterval(() => {
    if (state.arenaStep >= 59) {
      stopPlayback();
      return;
    }
    state.arenaStep += 1;
    renderArena();
  }, 450);
}

function applyShotMode() {
  const params = new URLSearchParams(window.location.search);
  const shot = params.get('shot');
  if (!shot) return;

  if (shot === 'arena') {
    computeAndLoadDuel('taktik-v2', 'ledger', DEFAULT_DUEL_SEED);
    state.arenaStep = 14; // Playing 1 Order 15
    switchTab('arena');
    renderArena();
  } else if (shot === 'replay') {
    computeAndLoadDuel('taktik-v2', 'ledger', DEFAULT_DUEL_SEED);
    state.replayStep = 11; // Playing 1 Order 12 (Tie → Seat A priority)
    switchTab('replay');
    renderReplay();
  } else if (shot === 'leaderboard') {
    switchTab('leaderboard');
  } else if (shot === 'compare') {
    switchTab('compare');
  }
}

function init() {
  populateBotSelect($('arena-bot-x'), state.botXId);
  populateBotSelect($('arena-bot-y'), state.botYId);
  populateBotSelect($('replay-bot-x'), state.botXId);
  populateBotSelect($('replay-bot-y'), state.botYId);

  computeAndLoadDuel(state.botXId, state.botYId, state.seed);
  state.arenaStep = 14; // Start on an interesting mid-duel order

  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  $('arena-run-btn').addEventListener('click', () => {
    stopPlayback();
    computeAndLoadDuel($('arena-bot-x').value, $('arena-bot-y').value, $('arena-seed').value);
    state.arenaStep = 0;
    renderArena();
  });

  $('arena-back-btn').addEventListener('click', () => {
    stopPlayback();
    state.arenaStep = Math.max(0, state.arenaStep - 1);
    renderArena();
  });

  $('arena-fwd-btn').addEventListener('click', () => {
    stopPlayback();
    state.arenaStep = Math.min(59, state.arenaStep + 1);
    renderArena();
  });

  $('arena-play-btn').addEventListener('click', togglePlayback);

  $('arena-p1-switch').addEventListener('click', () => {
    stopPlayback();
    state.arenaStep = state.arenaStep % ORDERS_PER_PLAYING;
    renderArena();
  });

  $('arena-p2-switch').addEventListener('click', () => {
    stopPlayback();
    state.arenaStep = ORDERS_PER_PLAYING + (state.arenaStep % ORDERS_PER_PLAYING);
    renderArena();
  });

  $('replay-load-btn').addEventListener('click', () => {
    computeAndLoadDuel($('replay-bot-x').value, $('replay-bot-y').value, $('replay-seed').value);
    state.replayStep = 0;
    renderReplay();
  });

  $('replay-prev-btn').addEventListener('click', () => {
    state.replayStep = Math.max(0, state.replayStep - 1);
    renderReplay();
  });

  $('replay-next-btn').addEventListener('click', () => {
    state.replayStep = Math.min(59, state.replayStep + 1);
    renderReplay();
  });

  $('replay-slider').addEventListener('input', (e) => {
    state.replayStep = Number(e.target.value);
    renderReplay();
  });

  $('replay-p1-btn').addEventListener('click', () => {
    state.replayStep = state.replayStep % ORDERS_PER_PLAYING;
    renderReplay();
  });

  $('replay-p2-btn').addEventListener('click', () => {
    state.replayStep = ORDERS_PER_PLAYING + (state.replayStep % ORDERS_PER_PLAYING);
    renderReplay();
  });

  $('cmp-export-btn').addEventListener('click', downloadCurrentDuelJson);
  $('cmp-import-btn').addEventListener('click', () => switchTab('developer'));

  $('dev-refresh-btn').addEventListener('click', refreshDeveloperJson);
  $('dev-download-btn').addEventListener('click', downloadCurrentDuelJson);
  $('dev-copy-btn').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText($('dev-json-area').value);
      setDevStatus('Copied duel JSON to clipboard.');
    } catch {
      setDevStatus('Clipboard unavailable; select and copy from the textarea.');
    }
  });

  $('dev-import-btn').addEventListener('click', () => {
    handleImportJsonText($('dev-json-area').value);
  });

  $('dev-file-input').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    $('dev-json-area').value = text;
    handleImportJsonText(text);
  });

  renderArena();
  renderReplay();
  renderLeaderboard();
  renderVersionComparison();
  refreshDeveloperJson();
  applyShotMode();
}

init();
