"""Minimax for the 3×3 board (three in a row wins).

The whole 3×3 game tree is tiny, so "hard" searches it to the end and never
loses. "easy" and "medium" stop after 1 and 2 plies: easy only sees its own
immediate win, medium also blocks an immediate loss but can be beaten with a
fork. Moves with equal value are chosen at random so games vary.
"""
from __future__ import annotations

from functools import lru_cache
from secrets import choice

EMPTY, HUMAN, SECOND = '.', 'X', 'O'
LINES = ((0, 1, 2), (3, 4, 5), (6, 7, 8), (0, 3, 6), (1, 4, 7), (2, 5, 8), (0, 4, 8), (2, 4, 6))
# Search depth per difficulty level; 9 plies covers every possible game.
DEPTHS = {'easy': 1, 'medium': 2, 'hard': 9}
WIN = 10


def winner(cells):
    for a, b, c in LINES:
        if cells[a] != EMPTY and cells[a] == cells[b] == cells[c]:
            return cells[a]
    return 'draw' if EMPTY not in cells else None


@lru_cache(maxsize=None)
def _value(cells, player, depth, ply):
    """Score for O (maximizer): +WIN-ply if O wins, -WIN+ply if X wins, 0 otherwise."""
    result = winner(cells)
    if result == SECOND:
        return WIN - ply
    if result == HUMAN:
        return -WIN + ply
    if result == 'draw' or depth == 0:
        return 0
    nxt = HUMAN if player == SECOND else SECOND
    scores = [_value(cells[:i] + player + cells[i+1:], nxt, depth-1, ply+1)
              for i, mark in enumerate(cells) if mark == EMPTY]
    return max(scores) if player == SECOND else min(scores)


def scored_moves(board, level='hard'):
    """Return [(row, col, score)] for every empty cell, from O's point of view."""
    depth = DEPTHS[level]
    cells = ''.join(''.join(row) for row in board)
    if len(cells) != 9 or winner(cells):
        return []
    return [(i // 3, i % 3, _value(cells[:i] + SECOND + cells[i+1:], HUMAN, depth-1, 1))
            for i, mark in enumerate(cells) if mark == EMPTY]


def best_move(board, level='hard'):
    """Pick one of O's best moves at the given level, or None if the game is over."""
    moves = scored_moves(board, level)
    if not moves:
        return None
    top = max(score for _, _, score in moves)
    row, col, _ = choice([m for m in moves if m[2] == top])
    return row, col


@lru_cache(maxsize=None)
def _count(cells, player, depth):
    """Nodes in the plain Minimax tree below (and including) this state, without any caching."""
    if winner(cells) or depth == 0:
        return 1
    nxt = HUMAN if player == SECOND else SECOND
    return 1 + sum(_count(cells[:i] + player + cells[i+1:], nxt, depth-1)
                   for i, mark in enumerate(cells) if mark == EMPTY)


def outcome(score, level='hard'):
    """What a score means for O. With limited depth a 0 only says "nothing decided yet"."""
    if score > 0:
        return 'win'
    if score < 0:
        return 'loss'
    return 'draw' if level == 'hard' else 'unknown'


def explain(board, level='hard', chosen=None):
    """Explain O's decision on `board`: every empty cell's score, outcome and tree size."""
    scored = scored_moves(board, level)
    if not scored:
        return None
    depth = DEPTHS[level]
    cells = ''.join(''.join(row) for row in board)
    top = max(score for _, _, score in scored)
    moves = []
    for row, col, score in scored:
        i = row * 3 + col
        nodes = _count(cells[:i] + SECOND + cells[i+1:], HUMAN, depth-1)
        moves.append({'row': row, 'col': col, 'score': score, 'outcome': outcome(score, level),
                      'nodes': nodes, 'best': score == top})
    return {'board': [list(row) for row in board], 'level': level, 'depth': depth, 'top': top,
            'ties': sum(m['best'] for m in moves), 'chosen': list(chosen) if chosen else None,
            'moves': moves, 'nodes': 1 + sum(m['nodes'] for m in moves)}


# How many children each level of the sample tree shows (the rest are left out so it fits on screen).
TREE_WIDTH = (3, 2, 1)
TREE_ROOT_PICKS = (4, 0, 1)  # centre, corner, edge: the three kinds of opening by symmetry


def _tree_node(cells, to_move, ply, move, by):
    terminal = winner(cells) is not None
    node = {'board': cells, 'ply': ply, 'move': move, 'by': by, 'children': [], 'omitted': 0,
            'value': _value(cells, to_move, 9, ply), 'below': 0,
            'to_move': None if terminal else to_move,
            'role': None if terminal else ('MAX' if to_move == SECOND else 'MIN')}
    if terminal:
        return node
    if ply >= len(TREE_WIDTH):
        node['below'] = _count(cells, to_move, 9) - 1
        return node
    nxt = HUMAN if to_move == SECOND else SECOND
    empties = [i for i, mark in enumerate(cells) if mark == EMPTY]
    values = {i: _value(cells[:i] + to_move + cells[i+1:], nxt, 9, ply + 1) for i in empties}
    if ply == 0:
        picks = list(TREE_ROOT_PICKS)
    else:
        # The branch the player would take first, then the one that is worst for them.
        ordered = sorted(empties, key=lambda i: (-values[i] if to_move == SECOND else values[i], i))
        picks = ordered[:1] + (ordered[-1:] if TREE_WIDTH[ply] > 1 and len(ordered) > 1 else [])
    node['omitted'] = len(empties) - len(picks)
    for i in picks:
        child = _tree_node(cells[:i] + to_move + cells[i+1:], nxt, ply + 1, [i // 3, i % 3], to_move)
        child['best'] = values[i] == node['value']
        node['children'].append(child)
    return node


_TREE = None


def sample_tree():
    """A small teaching tree from the empty board (O moves first, O = MAX, X = MIN).

    Values are the real Minimax values of the full game; branches that are not drawn are only
    counted, so the picture stays at about 16 nodes.
    """
    global _TREE
    if _TREE is None:
        _TREE = _tree_node(EMPTY * 9, SECOND, 0, None, None)
        _TREE['total'] = _count(EMPTY * 9, SECOND, 9)  # size of the full tree, for the caption
    return _TREE
