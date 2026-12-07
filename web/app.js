'use strict';
const $ = id => document.getElementById(id);
const LEVELS = { easy: ['Dễ', 2, '0,5'], medium: ['Vừa', 3, '1'], hard: ['Khó', 4, '1,5'] };
// 3×3 levels are plain search depths; 'hard' searches the whole game tree.
const SMALL_HINTS = { easy: 'Nhìn trước 1 nước', medium: 'Nhìn trước 2 nước', hard: 'Duyệt toàn bộ cây' };
// 3×3 is the recommended board, so it is the default until the player picks 15×15.
function savedSize() {
  try { return localStorage.getItem('caroSize') === '15' ? 15 : 3; } catch { return 3; }
}
// Claude (LLM) is opt-in: the game stays offline unless it is configured in .env and switched on in Settings.
function savedLlm() {
  try { return localStorage.getItem('caroLlm') === 'on'; } catch { return false; }
}
// The AI's artificial thinking delay is on by default and can be switched off in Settings.
function savedAiDelay() {
  try { return localStorage.getItem('caroAiDelay') !== 'off'; } catch { return true; }
}
function savedLevel() {
  try { const value = localStorage.getItem('caroLevel'); return LEVELS[value] ? value : 'hard'; } catch { return 'hard'; }
}
const state = { game: null, busy: false, counting: false, mode: null, focus: 112, level: savedLevel(), size: savedSize(), aiDelay: savedAiDelay(), useLlm: savedLlm(), llmConfigured: false, zoom: false, n: 0 };
// Cell size (px) of the zoomed 15×15 board: a comfortable touch target.
const ZOOM_CELL = 34;
// With the delay setting on, the AI always takes at least this long (plus a little jitter) so its moves are easy to follow.
const AI_MIN_DELAY = 1100, AI_JITTER = 500;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
// The 15×15 sidebar rule text, restored when leaving a 3×3 game.
const RULE_15 = ['ruleTitle', 'ruleMarks', 'ruleText'].map(id => $(id).innerHTML);
const RULE_3 = ['Đủ 3 là thắng', '× × ×', 'Ngang, dọc hoặc chéo.<br>Bàn đầy là hòa.'];

function toast(message) {
  $('toast').textContent = message; $('toast').hidden = false;
  clearTimeout(toast.timer); toast.timer = setTimeout(() => $('toast').hidden = true, 6000);
}
async function api(path, data) {
  const response = await fetch(path, data === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
  let body;
  try { body = await response.json(); } catch { throw new Error('Không đọc được phản hồi từ máy chủ.'); }
  if (!response.ok) throw new Error(body.error || 'Không kết nối được máy chủ.');
  return body;
}
// The app never resizes the native window (that would also drop full screen);
// the game screen fills whatever size the window has and the board scales to it.
function fitBoard() {
  const panel = $('boardPanel'), content = panel.parentElement, n = state.n;
  if ($('gameScreen').hidden || !n) return;
  const style = getComputedStyle(content), row = style.flexDirection === 'row';
  const px = name => parseFloat(style[name]) || 0;
  // Side by side: the board gets the content width minus the sidebar; stacked
  // (narrow screens): the panel's own share of the height.
  const width = row ? content.clientWidth - px('paddingLeft') - px('paddingRight') - $('boardPanel').nextElementSibling.offsetWidth - px('columnGap') : panel.clientWidth;
  const height = row ? content.clientHeight - px('paddingTop') - px('paddingBottom') : panel.clientHeight;
  // Board frame: coordinates + borders + padding = 33px wide, 35px tall; legend ≈ 24px.
  const natural = Math.max(n === 3 ? 48 : 14, Math.floor(Math.min(width - 33, height - 35 - 24) / n));
  const zoomed = state.zoom && n === 15;
  // The zoom button only appears while the cells are smaller than a comfortable touch target.
  $('zoomBtn').hidden = n !== 15 || (!zoomed && natural >= ZOOM_CELL);
  const cell = zoomed ? Math.max(natural, ZOOM_CELL) : natural;
  panel.style.setProperty('--cell', `${cell}px`); panel.style.setProperty('--n', n);
  panel.classList.toggle('zoomed', zoomed);
  // Size the panel to the board so board + sidebar stay centred together; a zoomed board takes the
  // remaining width and scrolls instead.
  panel.style.flex = row ? (zoomed ? '1 1 0' : `0 0 ${n * cell + 33}px`) : '';
}
function showGame(open) {
  $('mainWindow').hidden = open; $('gameScreen').hidden = !open;
  if (open) fitBoard();
}
function leaveGame() {
  if (state.busy) return;
  showGame(false); showStep('mode', false);
  $(state.mode === 'pvp' ? 'pvpBtn' : 'pveBtn').focus();
}
function syncBusy() {
  for (const id of ['pvpBtn', 'pveBtn', 'restartBtn', 'gameBack', 'closeGame', 'levelSelect', 'sizeSelect', 'explainBtn', 'zoomBtn', 'confirmStart', 'restartConfirm']) $(id).disabled = state.busy;
  $('board').setAttribute('aria-busy', String(state.busy));
}
function buildBoard(size) {
  state.n = size; state.focus = Math.floor(size * size / 2);
  for (const id of ['topCoords', 'leftCoords', 'board']) $(id).replaceChildren();
  $('boardWrap').dataset.size = size;
  $('board').setAttribute('aria-label', `Bàn cờ Caro ${size} nhân ${size}`);
  for (let n = 1; n <= size; n++) {
    for (const id of ['topCoords', 'leftCoords']) { const span = document.createElement('span'); span.textContent = n; $(id).append(span); }
  }
  fitBoard();
  for (let row = 0; row < size; row++) {
    const rowEl = document.createElement('div'); rowEl.className = 'board-row'; rowEl.setAttribute('role', 'row');
    for (let col = 0; col < size; col++) {
      const cell = document.createElement('button'); cell.type = 'button'; cell.className = 'cell'; cell.setAttribute('role', 'gridcell');
      cell.tabIndex = row * size + col === state.focus ? 0 : -1;
      cell.addEventListener('click', () => move(row, col));
      cell.addEventListener('keydown', event => {
        const deltas = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
        if (!deltas[event.key]) return;
        event.preventDefault(); const [dr, dc] = deltas[event.key];
        const r = Math.max(0, Math.min(size - 1, row + dr)), c = Math.max(0, Math.min(size - 1, col + dc));
        state.focus = r * size + c;
        document.querySelectorAll('.cell').forEach((el, i) => { el.tabIndex = i === state.focus ? 0 : -1; if (i === state.focus) el.focus(); });
      });
      rowEl.append(cell);
    }
    $('board').append(rowEl);
  }
}
function render() {
  syncBusy(); const game = state.game; if (!game) return;
  const pve = game.mode === 'pve', finished = !!game.winner, n = game.size, small = n === 3;
  if (state.n !== n) buildBoard(n);
  $('explainBtn').hidden = !(pve && small);
  $('sizePicker').hidden = !pve; $('sizeSelect').value = String(n);
  (small ? RULE_3 : RULE_15).forEach((html, i) => { $(['ruleTitle', 'ruleMarks', 'ruleText'][i]).innerHTML = html; });
  $('modeLabel').textContent = pve ? 'NGƯỜI vs AI' : 'NGƯỜI vs NGƯỜI';
  $('starterLabel').textContent = `Bốc thăm: ${pve ? (game.starter === 'X' ? 'bạn' : 'AI') : game.starter} đi trước`;
  $('playerXName').textContent = pve ? 'Bạn' : 'Người chơi X';
  $('playerOName').textContent = pve ? 'Máy tính' : 'Người chơi O';
  const [levelName, depth, seconds] = LEVELS[state.level];
  $('levelPicker').hidden = !pve; $('levelSelect').value = state.level;
  $('levelHint').textContent = small ? SMALL_HINTS[state.level] : `Độ sâu ${depth} · ${seconds} giây`;
  $('oDetail').textContent = pve ? `${game.llm_enabled && !small ? 'Minimax + LLM' : 'Minimax'} · ${levelName}` : 'Quân O';
  $('playerX').classList.toggle('active', !finished && game.turn === 'X');
  $('playerO').classList.toggle('active', !finished && game.turn === 'O');
  const wins = new Set((game.win_cells || []).map(([r, c]) => r * n + c));
  document.querySelectorAll('.cell').forEach((cell, i) => {
    const row = Math.floor(i / n), col = i % n, mark = game.board[row][col];
    cell.textContent = mark === '.' ? '' : mark;
    cell.className = `cell ${mark === '.' ? '' : mark}${game.last_move?.[0] === row && game.last_move?.[1] === col ? ' last' : ''}${wins.has(i) ? ' winning' : ''}`;
    cell.setAttribute('aria-disabled', String(state.busy || finished || mark !== '.' || (pve && game.turn !== 'X')));
    cell.setAttribute('aria-label', `Hàng ${row + 1}, cột ${col + 1}, ${mark === '.' ? 'trống' : mark}${wins.has(i) ? ', chuỗi thắng' : ''}`);
  });
  $('moveCount').textContent = `${game.moves} / ${n * n} nước`;
  const symbol = $('turnSymbol'), status = $('statusText'), sub = $('statusSub');
  symbol.className = `turn-symbol ${game.turn.toLowerCase()}`;
  if (game.winner === 'draw') { symbol.textContent = '='; status.textContent = 'Hòa rồi!'; sub.textContent = 'Bàn cờ đã đầy. Thử lại một ván nữa nhé.'; }
  else if (finished) { symbol.textContent = game.winner; status.textContent = pve ? (game.winner === 'X' ? 'Bạn chiến thắng!' : 'Máy tính thắng!') : `${game.winner} chiến thắng!`; sub.textContent = `${small ? 'Đủ 3' : 'Đúng 5'} quân liên tiếp. Chọn Ván mới để chơi tiếp.`; }
  else if (state.counting) { symbol.textContent = game.turn; status.textContent = 'Chuẩn bị…'; sub.textContent = 'Ván đấu sắp bắt đầu.'; }
  else if (state.busy && pve && game.turn === 'O') { symbol.textContent = '⋯'; symbol.classList.add('thinking'); status.textContent = 'AI đang suy nghĩ'; sub.textContent = 'Đang tìm nước đi tốt nhất…'; }
  else if (pve && game.turn === 'O') { symbol.textContent = 'O'; status.textContent = 'Đến lượt AI'; sub.textContent = 'Nhấn thử lại để tiếp tục ván đấu.'; }
  else { symbol.textContent = game.turn; status.textContent = pve ? 'Đến lượt bạn' : `Đến lượt ${game.turn}`; sub.textContent = state.busy ? 'Đang ghi nhận nước đi…' : 'Chọn một ô trống để đánh.'; }
  $('retryAiBtn').hidden = state.busy || finished || !pve || game.turn !== 'O';
  $('aiNote').hidden = !pve; $('aiNote').textContent = game.ai_note || (game.llm_enabled && !small ? 'Đã kết nối cấu hình LLM.' : 'AI sẵn sàng chơi offline.');
  const timing = [game.search_ms != null && `tìm kiếm ${game.search_ms} ms`, game.llm_ms != null && `LLM ${game.llm_ms} ms`].filter(Boolean);
  $('aiTime').hidden = !pve || !timing.length || !game.ai_note;
  if (timing.length) $('aiTime').textContent = `Thời gian AI: ${timing.join(' · ')}.`;
  $('gameFooter').textContent = finished ? 'Ván đấu đã kết thúc' : state.counting ? 'Ván đấu sắp bắt đầu…' : state.busy ? 'Đang xử lý nước đi…' : 'Chúc bạn có một ván cờ vui!';
  $('gameDot').classList.toggle('busy', state.busy);
}
async function aiTurn() {
  if (state.game.mode === 'pve' && state.game.turn === 'O' && !state.game.winner) {
    render();
    const thinking = sleep(state.aiDelay ? AI_MIN_DELAY + Math.random() * AI_JITTER : 0);
    const next = await api(`/api/game/${state.game.id}/ai`, { revision: state.game.moves, level: state.level });
    await thinking; state.game = next; render();
  }
}
async function recover(error) {
  toast(error.message);
  if (state.game) {
    try { state.game = await api(`/api/game/${state.game.id}`); } catch { /* Keep the last confirmed board and show the error. */ }
  }
}
// 3 → 2 → 1 → who moves first (e.g. "BẠN ĐI TRƯỚC") in a small XP dialog;
// resolves when the game may start. The starter is only revealed at the end.
async function countdown() {
  const game = state.game, number = $('countdownNumber');
  const first = game.mode === 'pve' ? (game.starter === 'X' ? 'Bạn đi trước' : 'Máy đi trước') : `${game.starter} đi trước`;
  $('countdownSub').textContent = `Bàn ${game.size} × ${game.size}${game.mode === 'pve' ? ` · Độ khó ${LEVELS[state.level][0]}` : ' · Hai người chơi'}`;
  $('countdownLabel').textContent = 'VÁN ĐẤU BẮT ĐẦU SAU';
  const show = (text, mark = '') => {
    number.textContent = text; number.className = `countdown-number${mark ? ` go ${mark}` : ''}`;
    void number.offsetWidth; number.classList.add('pop');
  };
  state.counting = true; render();
  $('countdownDialog').showModal();
  for (const n of [3, 2, 1]) { show(String(n)); await sleep(1000); }
  $('countdownLabel').textContent = 'BỐC THĂM LƯỢT ĐI ĐẦU';
  show(first.toUpperCase(), game.starter.toLowerCase()); await sleep(1200);
  $('countdownDialog').close();
  state.counting = false;
}
async function newGame(mode) {
  if (state.busy) return;
  state.busy = true; syncBusy();
  try {
    state.game = await api('/api/game', mode === 'pve' ? { mode, level: state.level, size: state.size, llm: state.useLlm && state.llmConfigured } : { mode }); state.mode = mode;
    const entering = $('gameScreen').hidden;
    if (entering) showGame(true);
    render();
    await countdown();
    document.querySelector('.cell[tabindex="0"]')?.focus();
    await aiTurn();
  } catch (error) { await recover(error); }
  finally {
    if ($('countdownDialog').open) $('countdownDialog').close();
    state.counting = false; state.busy = false; render();
  }
}
async function move(row, col) {
  const game = state.game;
  if (!game || state.busy || game.winner || game.board[row][col] !== '.' || (game.mode === 'pve' && game.turn !== 'X')) return;
  state.busy = true; render();
  try {
    state.game = await api(`/api/game/${game.id}/move`, { row, col, revision: game.moves });
    render(); await aiTurn();
  } catch (error) { await recover(error); }
  finally { state.busy = false; render(); }
}
$('retryAiBtn').onclick = async () => {
  if (state.busy) return; state.busy = true; render();
  try { await aiTurn(); } catch (error) { await recover(error); }
  finally { state.busy = false; render(); }
};
$('levelSelect').onchange = event => {
  state.level = LEVELS[event.target.value] ? event.target.value : 'hard';
  try { localStorage.setItem('caroLevel', state.level); } catch { /* The choice still applies to this session. */ }
  render(); toast(`Độ khó: ${LEVELS[state.level][0]} — áp dụng từ nước tiếp theo của AI.`);
};
// "Ván mới" and changing the board size mid-game both ask before discarding the game.
let restartSize = 15;
function askRestart(size) {
  const game = state.game;
  if (!game || state.busy) return;
  restartSize = size; const pve = game.mode === 'pve';
  $('restartLead').textContent = game.winner ? 'Chơi thêm một ván?' : 'Bắt đầu một ván mới?';
  $('restartNote').textContent = game.winner ? 'Lượt đi đầu sẽ được bốc thăm lại.' : 'Ván đang chơi sẽ bị hủy và không được lưu lại.';
  $('restartMode').textContent = pve ? 'Người vs Máy' : 'Người vs Người';
  $('restartSize').textContent = `${size} × ${size}${size !== game.size ? ' (đổi bàn)' : ''}`;
  $('restartLevelLabel').hidden = $('restartLevel').hidden = !pve;
  $('restartLevel').textContent = LEVELS[state.level][0];
  $('restartDialog').showModal(); $('restartConfirm').focus();
}
function cancelRestart() {
  $('restartDialog').close();
  if (state.game) $('sizeSelect').value = String(state.game.size);
  $('restartBtn').focus();
}
$('restartConfirm').onclick = () => {
  if (state.busy) return;
  if (state.mode === 'pve' && restartSize !== state.size) {
    state.size = restartSize;
    try { localStorage.setItem('caroSize', String(state.size)); } catch { /* The choice still applies to this session. */ }
  }
  $('restartDialog').close();
  newGame(state.mode);
};
$('restartCancel').onclick = $('restartClose').onclick = cancelRestart;
$('restartDialog').addEventListener('cancel', event => { event.preventDefault(); cancelRestart(); });
$('countdownDialog').addEventListener('cancel', event => event.preventDefault());
$('sizeSelect').onchange = event => askRestart(event.target.value === '3' ? 3 : 15);
// PVE setup: board size, then difficulty, then a confirmation dialog.
const LEVEL_COPY = {
  15: { easy: 'Phù hợp để làm quen với luật đúng 5.', medium: 'Máy phòng thủ chắc và biết phản công.', hard: 'Máy tìm sâu nhất, khó bị bắt bài.' },
  3: { easy: 'Máy chỉ thấy nước thắng ngay trước mắt.', medium: 'Máy biết chặn, nhưng thua nếu bạn tạo thế đôi.', hard: 'Máy duyệt toàn bộ cây — không thể thắng được máy.' },
};
const setup = { size: state.size, level: state.level };
const STEPS = { mode: ['stepMode', 'modeHeading'], size: ['stepSize', 'sizeHeading'], level: ['stepLevel', 'levelHeading'] };
function showStep(step, focus = true) {
  for (const [name, [id]] of Object.entries(STEPS)) $(id).hidden = name !== step;
  $('modeSection').setAttribute('aria-labelledby', STEPS[step][1]);
  if (focus) {
    const target = step === 'size' ? `[data-size="${setup.size}"]` : step === 'level' ? `[data-level="${setup.level}"]` : '#pveBtn';
    document.querySelector(`#${STEPS[step][0]} ${target}`)?.focus();
  }
}
function fillLevelStep() {
  $('levelHeading').textContent = `Chọn độ khó · Bàn ${setup.size} × ${setup.size}`;
  document.querySelectorAll('#stepLevel [data-level]').forEach(button => {
    const level = button.dataset.level, [, depth, seconds] = LEVELS[level];
    button.querySelector('small').textContent = (setup.size === 3 ? SMALL_HINTS[level] : `Độ sâu ${depth} · ${seconds} giây`).toUpperCase();
    button.querySelector('.mode-copy > span').textContent = LEVEL_COPY[setup.size][level];
  });
}
function openConfirm() {
  const small = setup.size === 3, level = setup.level;
  $('confirmSize').textContent = `${setup.size} × ${setup.size} (${setup.size * setup.size} ô)`;
  $('confirmRule').textContent = small ? 'Đủ 3 quân ngang, dọc hoặc chéo' : 'Đúng 5 quân liên tiếp';
  $('confirmLevel').textContent = `${LEVELS[level][0]} · ${small ? SMALL_HINTS[level] : `độ sâu ${LEVELS[level][1]}`}`;
  $('confirmDialog').showModal(); $('confirmStart').focus();
}
function closeConfirm() {
  if (state.busy) return;
  $('confirmDialog').close();
  document.querySelector(`#stepLevel [data-level="${setup.level}"]`)?.focus();
}
$('pveBtn').onclick = () => { setup.size = state.size; setup.level = state.level; showStep('size'); };
document.querySelectorAll('#stepSize [data-size]').forEach(button => button.onclick = () => {
  setup.size = Number(button.dataset.size); fillLevelStep(); showStep('level');
});
document.querySelectorAll('#stepLevel [data-level]').forEach(button => button.onclick = () => {
  setup.level = button.dataset.level; openConfirm();
});
$('sizeBack').onclick = () => showStep('mode');
$('levelBack').onclick = () => showStep('size');
$('modeSection').addEventListener('keydown', event => {
  if (event.key !== 'Escape') return;
  if (!$('stepSize').hidden) showStep('mode'); else if (!$('stepLevel').hidden) showStep('size');
});
$('confirmBack').onclick = $('confirmClose').onclick = closeConfirm;
$('confirmDialog').addEventListener('cancel', event => { event.preventDefault(); closeConfirm(); });
$('confirmStart').onclick = async () => {
  if (state.busy) return;
  state.size = setup.size; state.level = setup.level;
  try { localStorage.setItem('caroSize', String(state.size)); localStorage.setItem('caroLevel', state.level); } catch { /* The choice still applies to this session. */ }
  $('confirmDialog').close();
  await newGame('pve');
  // Back on the menu after the game the player starts from the mode choice again.
  if (!$('gameScreen').hidden) showStep('mode', false);
  else document.querySelector(`#stepLevel [data-level="${setup.level}"]`)?.focus();
};
$('pvpBtn').onclick = () => newGame('pvp');
$('restartBtn').onclick = () => askRestart(state.game?.size ?? 15);
$('closeGame').onclick = $('gameBack').onclick = leaveGame;
document.addEventListener('keydown', event => {
  // Escape leaves the game screen, as closing the old game dialog did.
  if (event.key === 'Escape' && !$('gameScreen').hidden && !document.querySelector('dialog[open]') && event.target.tagName !== 'SELECT') leaveGame();
});
new ResizeObserver(fitBoard).observe(document.querySelector('#gameScreen .game-content'));
$('helpBtn').onclick = () => { if ($('stepMode').hidden) showStep('mode', false); $('rulesDetails').open = !$('rulesDetails').open; };
// Opening the detailed rules grows the desktop window just enough to show them
// without scrolling; closing them puts the window back. Skipped in full screen
// (resizing would leave it, and the rules fit there anyway) and in a browser.
async function fitRules() {
  const desktop = window.pywebview?.api;
  if (!desktop?.grow) return;
  try {
    if (window.innerHeight >= screen.height - 1) return;
    // How many px the menu is too tall for the window (body padding 20px plus a
    // small margin); negative when there is room to spare.
    const open = $('rulesDetails').open;
    const extra = Math.ceil($('mainWindow').getBoundingClientRect().height + (open ? 32 : 20) - window.innerHeight);
    if (!open) { await desktop.shrink(extra); return; }
    if (extra > 0) await desktop.grow(extra);
  } catch { /* The menu still scrolls if the window cannot grow. */ }
}
// Calls run one after another, each reading the current state, so quick
// open/close clicks never apply out of order. (Not requestAnimationFrame: the
// desktop WebView pauses it while the window is in the background.)
let fitting = Promise.resolve();
const queueFit = () => { fitting = fitting.then(fitRules); };
$('rulesDetails').addEventListener('toggle', queueFit);
// Rules opened before the desktop bridge was ready: fit them once it is.
window.addEventListener('pywebviewready', () => { if ($('rulesDetails').open) queueFit(); });
// "Giải thích nước đi": what the AI scored for each cell on its last move, plus a sample Minimax tree.
const OUTCOME = { win: 'O thắng', draw: 'Hòa', loss: 'O thua', unknown: 'Chưa rõ' };
const signed = value => value > 0 ? `+${value}` : value < 0 ? `−${-value}` : '0';
const number = value => value.toLocaleString('vi-VN');
const cellName = (row, col) => `hàng ${row + 1}, cột ${col + 1}`;
const el = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};
// Has the AI played at least once in this game? (X and O alternate, starting with `starter`.)
const aiHasMoved = game => game.starter === 'O' ? game.moves >= 1 : game.moves >= 2;
function renderMoveExplanation(info) {
  const panel = $('panelMove'), level = LEVELS[info.level][0];
  const [chosenRow, chosenCol] = info.chosen || [-1, -1];
  const grid = el('div', 'xgrid'); grid.setAttribute('role', 'img');
  const scores = new Map(info.moves.map(m => [m.row * 3 + m.col, m]));
  for (let i = 0; i < 9; i++) {
    const row = Math.floor(i / 3), col = i % 3, mark = info.board[row][col], move = scores.get(i), cell = el('div', 'xcell');
    if (move) {
      cell.classList.add(move.outcome);
      if (move.best) cell.classList.add('tie');
      cell.append(el('span', 'sc', signed(move.score)), el('small', '', OUTCOME[move.outcome]));
      if (row === chosenRow && col === chosenCol) { cell.classList.add('chosen'); cell.append(el('span', 'pick', 'AI CHỌN')); }
    } else cell.append(el('b', mark === 'X' ? 'x' : 'o', mark));
    grid.append(cell);
  }
  const chosen = scores.get(chosenRow * 3 + chosenCol);
  grid.setAttribute('aria-label', 'Điểm từng ô: ' + info.moves.map(m => `${cellName(m.row, m.col)} ${signed(m.score)}`).join('; '));
  const facts = el('dl', 'confirm-list');
  const fact = (name, value) => facts.append(el('dt', '', name), el('dd', '', value));
  fact('Độ khó', `${level} · ${SMALL_HINTS[info.level]}`);
  fact('AI đã chọn', chosen ? `ô ${cellName(chosenRow, chosenCol)} (điểm ${signed(chosen.score)})` : '—');
  fact('Điểm cao nhất', `${signed(info.top)} · ${OUTCOME[info.moves.find(m => m.best).outcome].toLowerCase()}`);
  fact('Số nút Minimax', `${number(info.nodes)} nút (cây đầy đủ ở tầm nhìn ${info.depth} nước, không dùng bộ nhớ đệm)`);
  fact('Lý do chọn', info.ties === 1
    ? `Chỉ có 1 ô đạt điểm cao nhất nên AI chọn ô đó.`
    : `Có ${info.ties} ô cùng điểm cao nhất (viền vàng nét đứt). AI bốc ngẫu nhiên một ô trong số đó để các ván không giống nhau.`);
  const body = el('div', 'explain-move', '');
  const side = el('div', 'xfacts'); side.append(facts);
  body.append(grid, side);
  const key = el('div', 'key-row');
  for (const [cls, text] of [['k-win', 'O thắng'], ['k-draw', 'Hòa'], ['k-loss', 'O thua'], ['k-unknown', 'chưa rõ trong tầm nhìn'], ['k-tie', 'đồng điểm cao nhất'], ['k-chosen', 'ô AI chọn']]) key.append(el('span', cls, text));
  panel.replaceChildren(
    el('p', '', 'Đây là bàn cờ ngay trước khi AI (O) đánh. Mỗi ô trống ghi điểm Minimax nếu O đánh vào ô đó, rồi hai bên tiếp tục đánh tốt nhất trong tầm nhìn.'),
    body, key,
    el('p', 'formula', 'Điểm = 10 − số nước đã đi nếu O thắng (thắng càng sớm điểm càng cao), −10 + số nước đã đi nếu X thắng, 0 nếu hòa. O luôn chọn điểm lớn nhất.'));
}
function miniBoard(cells, move) {
  const box = el('div', 'mini'); box.setAttribute('aria-hidden', 'true');
  [...cells].forEach((mark, i) => {
    const cell = el('i', mark === '.' ? '' : mark, mark === '.' ? '' : mark);
    if (move && move[0] * 3 + move[1] === i) cell.classList.add('mv');
    box.append(cell);
  });
  return box;
}
function treeItem(node, parent) {
  const item = el('li'), line = el('div', 'tnode');
  const valueText = node.value > 0 ? 'O thắng' : node.value < 0 ? 'X thắng' : 'hòa';
  const where = node.move ? `${node.by} đánh ô ${cellName(...node.move)}` : 'Bàn trống';
  line.append(miniBoard(node.board, node.move));
  line.append(el('span', `role ${node.role || 'END'}`, node.role ? `${node.role} · ${node.to_move} đi` : 'Hết ván'));
  const text = el('span', '', `${where} → giá trị `);
  text.append(el('span', 'tval', signed(node.value)), document.createTextNode(` (${valueText})`));
  line.append(text);
  if (parent) {
    if (node.best) line.append(el('span', 'tpick', `${parent.to_move} chọn nhánh này`));
    else item.classList.add('out');
  }
  item.append(line);
  const list = el('ul');
  for (const child of node.children) list.append(treeItem(child, node));
  if (node.omitted) list.append(el('li', 'tnote', node.ply === 0
    ? `… ${node.omitted} ô còn lại cùng loại với ba nước trên theo đối xứng (góc, cạnh), nên có cùng giá trị.`
    : `… ${node.omitted} nước khác không được vẽ để dễ nhìn.`));
  if (node.below) list.append(el('li', 'tnote', `… còn ${number(node.below)} nút bên dưới, chưa vẽ.`));
  if (list.children.length) item.append(list);
  return item;
}
function renderTree(tree) {
  const shown = (function count(node) { return 1 + node.children.reduce((sum, child) => sum + count(child), 0); })(tree);
  const root = el('ul', 'tree'); root.append(treeItem(tree, null));
  $('panelTree').replaceChildren(
    el('p', '', `Ví dụ từ bàn trống, O đi trước. O là MAX (chọn giá trị lớn nhất), X là MIN (chọn giá trị nhỏ nhất). Giá trị mỗi nút là kết quả Minimax thật của cả ván. Cây đầy đủ có ${number(tree.total)} nút nên ở đây chỉ vẽ ${shown} nút; nhánh mờ là nhánh bị loại.`),
    root,
    el('p', 'formula', 'Chú ý: nếu X trả lời bằng ô cạnh sau khi O mở giữa, giá trị là +3 nên O thắng — X phải trả lời bằng ô góc mới giữ được hòa.'));
}
let treeData = null;
function selectTab(name) {
  for (const [id, key] of [['tabMove', 'move'], ['tabTree', 'tree']]) {
    $(id).setAttribute('aria-selected', String(key === name)); $(id).tabIndex = key === name ? 0 : -1;
  }
  $('panelMove').hidden = name !== 'move'; $('panelTree').hidden = name !== 'tree';
}
async function openExplain() {
  const game = state.game;
  if (!game || state.busy || game.size !== 3 || game.mode !== 'pve') return;
  const moved = aiHasMoved(game);
  try {
    const [info, tree] = await Promise.all([moved ? api(`/api/game/${game.id}/explain`) : null, treeData || api('/api/tree')]);
    treeData = tree;
    if (info) renderMoveExplanation(info);
    else $('panelMove').replaceChildren(el('p', '', 'AI chưa đi nước nào trong ván này. Hãy đánh một nước rồi mở lại để xem điểm từng ô, hoặc xem tab “Cây Minimax mẫu”.'));
    renderTree(tree);
  } catch (error) { toast(error.message); return; }
  selectTab(moved ? 'move' : 'tree');
  $('explainDialog').showModal(); $(moved ? 'tabMove' : 'tabTree').focus();
}
function closeExplain() { $('explainDialog').close(); if (!$('gameScreen').hidden) $('explainBtn').focus(); }
$('explainBtn').onclick = openExplain;
$('tabMove').onclick = () => selectTab('move');
$('tabTree').onclick = () => selectTab('tree');
$('tabMove').parentElement.addEventListener('keydown', event => {
  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
  const next = event.target === $('tabMove') ? 'tree' : 'move';
  selectTab(next); $(next === 'move' ? 'tabMove' : 'tabTree').focus();
});
$('explainClose').onclick = $('explainDone').onclick = closeExplain;
$('explainDialog').addEventListener('cancel', event => { event.preventDefault(); closeExplain(); });
// Settings dialog (opened from the title bar of the menu and of the game screen).
let settingsOpener = null;
document.querySelectorAll('.settings-open').forEach(button => button.onclick = () => {
  settingsOpener = button; $('aiDelayToggle').checked = state.aiDelay;
  $('settingsDialog').showModal(); $('aiDelayToggle').focus();
});
function closeSettings() {
  $('settingsDialog').close();
  if (settingsOpener?.isConnected && !settingsOpener.closest('[hidden]')) settingsOpener.focus();
}
$('aiDelayToggle').onchange = event => {
  state.aiDelay = event.target.checked;
  try { localStorage.setItem('caroAiDelay', state.aiDelay ? 'on' : 'off'); } catch { /* The choice still applies to this session. */ }
};
// Claude is only used when configured on this machine (.env) and switched on here; it applies from the next new game.
function updateLlmUi() {
  const on = state.useLlm && state.llmConfigured;
  $('engineStatus').textContent = on ? 'Sẵn sàng · Minimax + Claude (15×15)' : 'Sẵn sàng · AI offline';
  $('llmToggle').disabled = !state.llmConfigured; $('llmToggle').checked = on;
  $('llmHint').textContent = state.llmConfigured
    ? 'Tắt (mặc định): AI chỉ dùng Minimax, chạy offline. Bật: khi có nhiều nước đồng điểm, Claude chọn giữa chúng; tối đa 4 giây cho cả lượt, quá hạn thì dùng Minimax. Áp dụng từ ván mới.'
    : 'Chưa cấu hình Claude trong file .env nên AI luôn chạy offline bằng Minimax.';
}
$('llmToggle').onchange = event => {
  state.useLlm = event.target.checked;
  try { localStorage.setItem('caroLlm', state.useLlm ? 'on' : 'off'); } catch { /* The choice still applies to this session. */ }
  updateLlmUi();
};
$('zoomBtn').onclick = () => {
  state.zoom = !state.zoom;
  $('zoomBtn').textContent = state.zoom ? 'Thu nhỏ bàn' : 'Phóng to bàn'; $('zoomBtn').setAttribute('aria-pressed', String(state.zoom));
  fitBoard();
  // Start in the middle of the zoomed board.
  const panel = $('boardPanel');
  setTimeout(() => { panel.scrollLeft = (panel.scrollWidth - panel.clientWidth) / 2; panel.scrollTop = (panel.scrollHeight - panel.clientHeight) / 2; }, 0);
};
$('settingsClose').onclick = $('settingsDone').onclick = closeSettings;
$('settingsDialog').addEventListener('cancel', event => { event.preventDefault(); closeSettings(); });
$('minimizeBtn').onclick =() => window.pywebview?.api?.minimize?.();
buildBoard(15);
api('/api/config').then(config => {
  state.llmConfigured = !!config.llm_configured; updateLlmUi();
}).catch(error => toast(error.message));
