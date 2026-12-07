"""So sánh các thuật toán trên Tic-Tac-Toe 3×3 (Bảng 24 và Bảng 25 của báo cáo).

Chạy: python3 experiments/tictactoe_compare.py
      → in kết quả và ghi experiments/tictactoe_compare.json

Số node và kết quả đấu là xác định (cố định seed). Thời gian phụ thuộc máy,
bộ nhớ đỉnh phụ thuộc phiên bản Python.
"""
import json
import math
import platform
import random
import statistics as st
import sys
import time
import tracemalloc
from collections.abc import Sequence
from math import inf
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from caro import tictactoe  # noqa: E402

LINES = [(0, 1, 2), (3, 4, 5), (6, 7, 8), (0, 3, 6), (1, 4, 7), (2, 5, 8), (0, 4, 8), (2, 4, 6)]
# Thứ tự nước đi của A3 trên 3×3: tâm, bốn góc, bốn cạnh (ô đánh số 0–8 theo hàng).
# Đây là thứ tự cố định, không phải h2 (h2 chỉ dùng cho bàn 15×15).
ORDER = (4, 0, 2, 6, 8, 1, 3, 5, 7)
REPEATS = 30
SEEDS = (1, 2, 3, 4, 5)
GAMES_PER_SEED = 200
NODES = [0]


def winner(b):
    for a, c, d in LINES:
        if b[a] != '.' and b[a] == b[c] == b[d]:
            return b[a]
    return 'draw' if '.' not in b else None


def search(b, player, ply, alpha=-inf, beta=inf, prune=False, order: Sequence[int] = range(9),
           depth=9, memo=None):
    """Minimax từ phía O (MAX). Utility = +10−ply (O thắng), −10+ply (X thắng), 0."""
    NODES[0] += 1
    w = winner(b)
    if w == 'O':
        return 10 - ply
    if w == 'X':
        return -10 + ply
    if w == 'draw' or depth == 0:
        return 0
    key = None
    if memo is not None:
        key = (''.join(b), player)
        if key in memo:
            return memo[key]
    best = -inf if player == 'O' else inf
    for i in order:
        if b[i] != '.':
            continue
        b[i] = player
        v = search(b, 'X' if player == 'O' else 'O', ply + 1, alpha, beta, prune, order, depth - 1, memo)
        b[i] = '.'
        if player == 'O':
            best, alpha = max(best, v), max(alpha, v)
        else:
            best, beta = min(best, v), min(beta, v)
        if prune and alpha >= beta:
            break
    if memo is not None:
        memo[key] = best
    return best


def iterative_deepening():
    value = None
    for depth in range(1, 10):
        value = search(['.'] * 9, 'O', 0, prune=True, order=ORDER, depth=depth)
    return value


VARIANTS = {
    'A1 Minimax': lambda: search(['.'] * 9, 'O', 0),
    'A2 Alpha-Beta': lambda: search(['.'] * 9, 'O', 0, prune=True),
    'A3 Alpha-Beta + move ordering': lambda: search(['.'] * 9, 'O', 0, prune=True, order=ORDER),
    'A3 + iterative deepening (depth 1-9)': iterative_deepening,
    'A4 Minimax + memoisation': lambda: search(['.'] * 9, 'O', 0, memo={}),
}


def measure(run):
    NODES[0] = 0
    value = run()
    nodes = NODES[0]
    times = []
    for _ in range(REPEATS):
        start = time.perf_counter()
        run()
        times.append((time.perf_counter() - start) * 1000)
    tracemalloc.start()
    tracemalloc.reset_peak()
    run()
    peak = tracemalloc.get_traced_memory()[1]
    tracemalloc.stop()
    return {'value': value, 'nodes': nodes, 'mean_ms': round(st.mean(times), 1),
            'sd_ms': round(st.stdev(times), 1), 'peak_kib': round(peak / 1024, 1)}


def play(level, rng, o_first):
    """Một ván: AI (O) của ứng dụng đấu với đối thủ đi ngẫu nhiên (X)."""
    board = [['.'] * 3 for _ in range(3)]
    turn = 'O' if o_first else 'X'
    while True:
        cells = ''.join(''.join(row) for row in board)
        result = tictactoe.winner(cells)
        if result:
            return result
        if turn == 'O':
            moves = tictactoe.scored_moves(board, level)
            top = max(score for *_, score in moves)
            r, c, _ = rng.choice([m for m in moves if m[2] == top])
        else:
            r, c = rng.choice([(i // 3, i % 3) for i in range(9) if cells[i] == '.'])
        board[r][c] = turn
        turn = 'X' if turn == 'O' else 'O'


def wilson(k, n, z=1.96):
    p = k / n
    denom = 1 + z * z / n
    centre = p + z * z / (2 * n)
    spread = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n))
    return (centre - spread) / denom, (centre + spread) / denom


def level_results(level):
    total = {'O': 0, 'draw': 0, 'X': 0}
    rates = []
    for seed in SEEDS:
        rng = random.Random(seed)
        count = {'O': 0, 'draw': 0, 'X': 0}
        for game in range(GAMES_PER_SEED):
            count[play(level, rng, game % 2 == 0)] += 1
        rates.append(count['O'] / GAMES_PER_SEED)
        for key in count:
            total[key] += count[key]
    low, high = wilson(total['O'], len(SEEDS) * GAMES_PER_SEED)
    return {'win': total['O'], 'draw': total['draw'], 'loss': total['X'],
            'win_rate_mean': round(st.mean(rates) * 100, 1), 'win_rate_sd': round(st.stdev(rates) * 100, 1),
            'ci95': [round(low * 100, 1), round(high * 100, 1)]}


def count_states():
    """Số thế cờ đạt được và số ván khác nhau khi O đi trước."""
    seen, games = set(), 0

    def walk(cells, player):
        nonlocal games
        seen.add(cells)
        if winner(cells):
            games += 1
            return
        for i in range(9):
            if cells[i] == '.':
                walk(cells[:i] + player + cells[i+1:], 'X' if player == 'O' else 'O')

    walk('.' * 9, 'O')
    return {'reachable_states': len(seen), 'games': games}


def main():
    out = {'python': platform.python_version(), 'repeats': REPEATS, 'algorithms': {}, 'levels': {}}
    print(f'Bảng 24 – bàn 3×3 trống, {REPEATS} lần chạy mỗi biến thể')
    for name, run in VARIANTS.items():
        out['algorithms'][name] = measure(run)
        print(f'  {name:38} {out["algorithms"][name]}')
    print(f'Bảng 25 – đấu đối thủ ngẫu nhiên, {len(SEEDS)} seed × {GAMES_PER_SEED} ván')
    for level in tictactoe.DEPTHS:
        out['levels'][level] = level_results(level)
        print(f'  {level:8} {out["levels"][level]}')
    out.update(count_states())
    print(f'Thế cờ đạt được: {out["reachable_states"]:,} · số ván: {out["games"]:,}')
    path = Path(__file__).with_name('tictactoe_compare.json')
    path.write_text(json.dumps(out, indent=2) + '\n', encoding='utf-8')
    print(f'Đã ghi {path.relative_to(ROOT)}')


if __name__ == '__main__':
    main()
