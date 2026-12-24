import { Chess, Move, PieceSymbol } from 'chess.js';
import {
  CandidateMove,
  EngineAnalysisResult,
  PositionBreakdown,
} from '../types/chess';
import { detectOpening } from './openings';

const MATE_SCORE = 10000;

const PIECE_VALUES: Record<PieceSymbol, number> = {
  p: 100,
  n: 320,
  b: 335,
  r: 500,
  q: 900,
  k: 0,
};

// Piece-square tables from White's perspective (index 0 = a8, index 63 = h1)
const PST_PAWN = [
   0,  0,  0,  0,  0,  0,  0,  0,
  50, 50, 50, 50, 50, 50, 50, 50,
  12, 14, 22, 32, 32, 22, 14, 12,
   6,  8, 14, 26, 26, 14,  8,  6,
   2,  4,  8, 22, 22,  8,  4,  2,
   4, -4, -8,  0,  0, -8, -4,  4,
   5, 10, 10,-20,-20, 10, 10,  5,
   0,  0,  0,  0,  0,  0,  0,  0,
];

const PST_KNIGHT = [
  -50,-40,-30,-30,-30,-30,-40,-50,
  -40,-20,  0,  0,  0,  0,-20,-40,
  -30,  2, 12, 16, 16, 12,  2,-30,
  -30,  6, 16, 22, 22, 16,  6,-30,
  -30,  2, 16, 22, 22, 16,  2,-30,
  -30,  6, 12, 16, 16, 12,  6,-30,
  -40,-20,  0,  5,  5,  0,-20,-40,
  -50,-40,-30,-30,-30,-30,-40,-50,
];

const PST_BISHOP = [
  -20,-10,-10,-10,-10,-10,-10,-20,
  -10,  0,  0,  0,  0,  0,  0,-10,
  -10,  0,  6, 10, 10,  6,  0,-10,
  -10,  6,  6, 12, 12,  6,  6,-10,
  -10,  0, 12, 12, 12, 12,  0,-10,
  -10, 10, 10, 10, 10, 10, 10,-10,
  -10,  6,  0,  0,  0,  0,  6,-10,
  -20,-10,-10,-10,-10,-10,-10,-20,
];

const PST_ROOK = [
   0,  0,  0,  0,  0,  0,  0,  0,
   6, 12, 12, 12, 12, 12, 12,  6,
  -5,  0,  0,  0,  0,  0,  0, -5,
  -5,  0,  0,  0,  0,  0,  0, -5,
  -5,  0,  0,  0,  0,  0,  0, -5,
  -5,  0,  0,  0,  0,  0,  0, -5,
  -5,  0,  0,  0,  0,  0,  0, -5,
   0,  0,  0,  6,  6,  0,  0,  0,
];

const PST_QUEEN = [
  -20,-10,-10, -5, -5,-10,-10,-20,
  -10,  0,  0,  0,  0,  0,  0,-10,
  -10,  0,  5,  5,  5,  5,  0,-10,
   -5,  0,  5,  5,  5,  5,  0, -5,
    0,  0,  5,  5,  5,  5,  0, -5,
  -10,  5,  5,  5,  5,  5,  0,-10,
  -10,  0,  5,  0,  0,  0,  0,-10,
  -20,-10,-10, -5, -5,-10,-10,-20,
];

const PST_KING_MID = [
  -30,-40,-40,-50,-50,-40,-40,-30,
  -30,-40,-40,-50,-50,-40,-40,-30,
  -30,-40,-40,-50,-50,-40,-40,-30,
  -30,-40,-40,-50,-50,-40,-40,-30,
  -20,-30,-30,-40,-40,-30,-30,-20,
  -10,-20,-20,-20,-20,-20,-20,-10,
   20, 20,  0,  0,  0,  0, 20, 20,
   20, 32, 10,  0,  0, 10, 32, 20,
];

const PST_KING_END = [
  -50,-40,-30,-20,-20,-30,-40,-50,
  -30,-20,-10,  0,  0,-10,-20,-30,
  -30,-10, 20, 30, 30, 20,-10,-30,
  -30,-10, 30, 40, 40, 30,-10,-30,
  -30,-10, 30, 40, 40, 30,-10,-30,
  -30,-10, 20, 30, 30, 20,-10,-30,
  -30,-30,  0,  0,  0,  0,-30,-30,
  -50,-30,-30,-30,-30,-30,-30,-50,
];

const CENTER_SQUARES = new Set(['d4', 'e4', 'd5', 'e5']);
const EXTENDED_CENTER = new Set(['c3', 'd3', 'e3', 'f3', 'c4', 'f4', 'c5', 'f5', 'c6', 'd6', 'e6', 'f6']);

interface TTEntry {
  depth: number;
  score: number;
  flag: 'EXACT' | 'LOWER' | 'UPPER';
  bestMove?: string;
}

export function formatEvalScore(scoreCp: number, mateIn: number | null): string {
  if (mateIn !== null) {
    return mateIn > 0 ? `+M${mateIn}` : `-M${Math.abs(mateIn)}`;
  }
  const pawns = scoreCp / 100;
  const sign = pawns > 0 ? '+' : '';
  return `${sign}${pawns.toFixed(2)}`;
}

export function computePositionBreakdown(game: Chess): PositionBreakdown {
  const board = game.board();
  let materialWhite = 0;
  let materialBlack = 0;
  let centerWhite = 0;
  let centerBlack = 0;
  let kingSafetyWhite = 0;
  let kingSafetyBlack = 0;
  let pawnStructureWhite = 0;
  let pawnStructureBlack = 0;

  const pieceCounts: PositionBreakdown['pieceCounts'] = {
    w: { p: 0, n: 0, b: 0, r: 0, q: 0 },
    b: { p: 0, n: 0, b: 0, r: 0, q: 0 },
  };

  const whitePawnFiles = Array(8).fill(0);
  const blackPawnFiles = Array(8).fill(0);
  let whiteKingPos: [number, number] | null = null;
  let blackKingPos: [number, number] | null = null;

  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const sq = board[r][c];
      if (!sq) continue;
      if (sq.type !== 'k') {
        pieceCounts[sq.color][sq.type]++;
        const val = PIECE_VALUES[sq.type];
        if (sq.color === 'w') materialWhite += val;
        else materialBlack += val;
      } else {
        if (sq.color === 'w') whiteKingPos = [r, c];
        else blackKingPos = [r, c];
      }

      const file = 'abcdefgh'[c];
      const rank = `${8 - r}`;
      const coord = `${file}${rank}`;
      if (CENTER_SQUARES.has(coord)) {
        const bonus = sq.type === 'p' ? 22 : sq.type === 'n' || sq.type === 'b' ? 16 : 8;
        if (sq.color === 'w') centerWhite += bonus;
        else centerBlack += bonus;
      } else if (EXTENDED_CENTER.has(coord)) {
        if (sq.color === 'w') centerWhite += 6;
        else centerBlack += 6;
      }

      if (sq.type === 'p') {
        if (sq.color === 'w') whitePawnFiles[c]++;
        else blackPawnFiles[c]++;
      }
    }
  }

  for (let c = 0; c < 8; c++) {
    if (whitePawnFiles[c] > 1) pawnStructureWhite -= (whitePawnFiles[c] - 1) * 14;
    if (blackPawnFiles[c] > 1) pawnStructureBlack -= (blackPawnFiles[c] - 1) * 14;
    if (whitePawnFiles[c] > 0) {
      const left = c > 0 ? whitePawnFiles[c - 1] : 0;
      const right = c < 7 ? whitePawnFiles[c + 1] : 0;
      if (left === 0 && right === 0) pawnStructureWhite -= 12;
    }
    if (blackPawnFiles[c] > 0) {
      const left = c > 0 ? blackPawnFiles[c - 1] : 0;
      const right = c < 7 ? blackPawnFiles[c + 1] : 0;
      if (left === 0 && right === 0) pawnStructureBlack -= 12;
    }
  }

  // King safety heuristic (pawn shield + castled corner proximity)
  if (whiteKingPos) {
    const [wr, wc] = whiteKingPos;
    if (wr === 7 && (wc === 6 || wc === 2)) kingSafetyWhite += 35;
    else if (wr === 7 && wc === 4) kingSafetyWhite -= 10;
    const shieldFiles = [wc - 1, wc, wc + 1].filter((f) => f >= 0 && f <= 7);
    for (const f of shieldFiles) {
      if (wr > 0 && board[wr - 1][f]?.type === 'p' && board[wr - 1][f]?.color === 'w') {
        kingSafetyWhite += 12;
      }
    }
  }
  if (blackKingPos) {
    const [br, bc] = blackKingPos;
    if (br === 0 && (bc === 6 || bc === 2)) kingSafetyBlack += 35;
    else if (br === 0 && bc === 4) kingSafetyBlack -= 10;
    const shieldFiles = [bc - 1, bc, bc + 1].filter((f) => f >= 0 && f <= 7);
    for (const f of shieldFiles) {
      if (br < 7 && board[br + 1][f]?.type === 'p' && board[br + 1][f]?.color === 'b') {
        kingSafetyBlack += 12;
      }
    }
  }

  const totalNonPawn =
    materialWhite + materialBlack - (pieceCounts.w.p + pieceCounts.b.p) * 100;
  const phaseProgress = Math.max(0, Math.min(1, 1 - totalNonPawn / 6200));
  const moveNum = game.moveNumber();
  const phase: PositionBreakdown['phase'] =
    totalNonPawn <= 2200 ? 'Endgame' : moveNum <= 9 && totalNonPawn >= 4800 ? 'Opening' : 'Middlegame';

  // Estimate mobility delta without corrupting state
  const turnMoves = game.moves().length;
  const mobilityScore = game.turn() === 'w' ? Math.min(80, turnMoves * 2 - 40) : Math.max(-80, 40 - turnMoves * 2);

  return {
    materialWhite,
    materialBlack,
    materialBalance: materialWhite - materialBlack,
    pieceCounts,
    mobilityScore,
    centerControl: centerWhite - centerBlack,
    kingSafety: kingSafetyWhite - kingSafetyBlack,
    pawnStructure: pawnStructureWhite - pawnStructureBlack,
    phase,
    phaseProgress,
  };
}

function evaluateStaticWhite(game: Chess): number {
  const board = game.board();
  let score = 0;
  let whiteBishops = 0;
  let blackBishops = 0;
  let nonPawnMaterial = 0;

  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const sq = board[r][c];
      if (!sq || sq.type === 'k' || sq.type === 'p') continue;
      nonPawnMaterial += PIECE_VALUES[sq.type];
    }
  }
  const isEndgame = nonPawnMaterial <= 2600;

  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const sq = board[r][c];
      if (!sq) continue;
      const idx = sq.color === 'w' ? r * 8 + c : (7 - r) * 8 + c;
      let val = PIECE_VALUES[sq.type];
      switch (sq.type) {
        case 'p':
          val += PST_PAWN[idx];
          break;
        case 'n':
          val += PST_KNIGHT[idx];
          break;
        case 'b':
          val += PST_BISHOP[idx];
          if (sq.color === 'w') whiteBishops++;
          else blackBishops++;
          break;
        case 'r':
          val += PST_ROOK[idx];
          break;
        case 'q':
          val += PST_QUEEN[idx];
          break;
        case 'k':
          val += isEndgame ? PST_KING_END[idx] : PST_KING_MID[idx];
          break;
      }
      score += sq.color === 'w' ? val : -val;
    }
  }

  if (whiteBishops >= 2) score += 32;
  if (blackBishops >= 2) score -= 32;

  return score;
}

function scoreMoveOrdering(move: Move, ttBestUci?: string): number {
  const uci = move.from + move.to + (move.promotion ?? '');
  if (ttBestUci && uci === ttBestUci) return 100000;
  let score = 0;
  if (move.captured) {
    score += 10000 + PIECE_VALUES[move.captured] * 10 - PIECE_VALUES[move.piece];
  }
  if (move.promotion) score += 8000 + PIECE_VALUES[move.promotion];
  if (move.san.includes('+')) score += 600;
  if (move.san.includes('#')) score += 50000;
  if (move.flags.includes('k') || move.flags.includes('q')) score += 350;
  if (CENTER_SQUARES.has(move.to)) score += 90;
  return score;
}

function buildTagsForMove(move: Move, scoreDeltaFromSecond: number): string[] {
  const tags: string[] = [];
  if (move.san.includes('#')) tags.push('Checkmate');
  else if (move.san.includes('+')) tags.push('Check');
  if (move.captured) tags.push('Capture');
  if (move.promotion) tags.push('Promotion');
  if (move.flags.includes('k') || move.flags.includes('q')) tags.push('Castling');
  if (CENTER_SQUARES.has(move.to) && !move.captured) tags.push('Center');
  if (scoreDeltaFromSecond >= 160 && !tags.includes('Checkmate')) tags.push('Strong Tactic');
  return tags;
}

export function analyzePosition(
  fen: string,
  options: { depth?: number; thinkingTimeMs?: number; multiPv?: number } = {}
): EngineAnalysisResult {
  const startTime = performance.now();
  const maxDepth = Math.max(1, Math.min(5, options.depth ?? 3));
  const timeLimitMs = Math.max(150, Math.min(5000, options.thinkingTimeMs ?? 1200));
  const multiPv = Math.max(1, Math.min(5, options.multiPv ?? 3));

  const game = new Chess(fen);
  const turn = game.turn();
  const breakdown = computePositionBreakdown(game);
  const opening = detectOpening(fen);

  const isCheck = game.isCheck();
  const isCheckmate = game.isCheckmate();
  const isStalemate = game.isStalemate();
  const isDraw = game.isDraw();

  let statusText = `${turn === 'w' ? 'White' : 'Black'} to move`;
  if (isCheckmate) statusText = `Checkmate — ${turn === 'w' ? 'Black' : 'White'} wins`;
  else if (isStalemate) statusText = 'Stalemate — Draw';
  else if (isDraw) statusText = 'Draw position';
  else if (isCheck) statusText = `${turn === 'w' ? 'White' : 'Black'} in check`;

  const rootMoves = game.moves({ verbose: true });
  if (rootMoves.length === 0) {
    const score = isCheckmate ? (turn === 'w' ? -MATE_SCORE : MATE_SCORE) : 0;
    return {
      fen,
      depth: 0,
      nodes: 1,
      elapsedMs: Math.round(performance.now() - startTime),
      turn,
      bestScoreCp: score,
      mateIn: isCheckmate ? 0 : null,
      candidates: [],
      opening,
      statusText,
      isCheck,
      isCheckmate,
      isStalemate,
      isDraw,
      breakdown,
    };
  }

  let nodes = 0;
  let aborted = false;
  const deadline = startTime + timeLimitMs;
  const tt = new Map<string, TTEntry>();

  const checkTime = () => {
    if ((nodes & 255) === 0 && performance.now() > deadline) {
      aborted = true;
    }
  };

  function quiescence(alpha: number, beta: number, qDepth: number): number {
    nodes++;
    checkTime();
    if (aborted) return 0;

    const standPat = (game.turn() === 'w' ? 1 : -1) * evaluateStaticWhite(game);
    if (qDepth >= 2) return standPat;
    if (standPat >= beta) return beta;
    if (standPat > alpha) alpha = standPat;

    const captures = game
      .moves({ verbose: true })
      .filter((m) => m.captured || m.promotion)
      .sort((a, b) => scoreMoveOrdering(b) - scoreMoveOrdering(a));

    for (const move of captures) {
      game.move(move);
      const score = -quiescence(-beta, -alpha, qDepth + 1);
      game.undo();
      if (aborted) return 0;
      if (score >= beta) return beta;
      if (score > alpha) alpha = score;
    }
    return alpha;
  }

  function negamax(depth: number, alpha: number, beta: number, ply: number): number {
    nodes++;
    checkTime();
    if (aborted) return 0;

    if (game.isCheckmate()) return -MATE_SCORE + ply;
    if (game.isStalemate() || game.isDraw()) return 0;
    if (depth <= 0) return quiescence(alpha, beta, 0);

    const key = game.fen();
    const origAlpha = alpha;
    const entry = tt.get(key);
    if (entry && entry.depth >= depth) {
      if (entry.flag === 'EXACT') return entry.score;
      if (entry.flag === 'LOWER') alpha = Math.max(alpha, entry.score);
      else if (entry.flag === 'UPPER') beta = Math.min(beta, entry.score);
      if (alpha >= beta) return entry.score;
    }

    const moves = game
      .moves({ verbose: true })
      .sort((a, b) => scoreMoveOrdering(b, entry?.bestMove) - scoreMoveOrdering(a, entry?.bestMove));

    let bestScore = -Infinity;
    let bestMoveUci: string | undefined;

    for (const move of moves) {
      game.move(move);
      const score = -negamax(depth - 1, -beta, -alpha, ply + 1);
      game.undo();
      if (aborted) return 0;
      if (score > bestScore) {
        bestScore = score;
        bestMoveUci = move.from + move.to + (move.promotion ?? '');
      }
      if (bestScore > alpha) alpha = bestScore;
      if (alpha >= beta) break;
    }

    tt.set(key, {
      depth,
      score: bestScore,
      flag: bestScore <= origAlpha ? 'UPPER' : bestScore >= beta ? 'LOWER' : 'EXACT',
      bestMove: bestMoveUci,
    });
    return bestScore;
  }

  function extractPvLine(firstMove: Move, maxPlies = 5): string[] {
    const pv: string[] = [firstMove.san];
    const seen = new Set<string>();
    const probe = new Chess(fen);
    probe.move(firstMove);
    for (let i = 1; i < maxPlies; i++) {
      const k = probe.fen();
      if (seen.has(k)) break;
      seen.add(k);
      const entry = tt.get(k);
      if (!entry?.bestMove) break;
      const from = entry.bestMove.slice(0, 2);
      const to = entry.bestMove.slice(2, 4);
      const promo = entry.bestMove[4];
      const next = probe.move({ from, to, promotion: promo });
      if (!next) break;
      pv.push(next.san);
    }
    return pv;
  }

  // Iterative deepening on root moves (guarantee full Multi-PV list)
  let scoredMoves: { move: Move; scorePerspective: number }[] = rootMoves.map((move) => {
    game.move(move);
    const s = game.isCheckmate()
      ? MATE_SCORE - 1
      : -(game.turn() === 'w' ? 1 : -1) * evaluateStaticWhite(game);
    game.undo();
    return { move, scorePerspective: s };
  });

  scoredMoves.sort((a, b) => b.scorePerspective - a.scorePerspective);
  let completedDepth = 1;

  for (let d = 1; d <= maxDepth; d++) {
    const roundScores: { move: Move; scorePerspective: number }[] = [];
    // Keep top candidates + explore all moves at lower depths
    const orderedRoot = scoredMoves.map((sm) => sm.move);
    const searchLimit = d >= 3 ? Math.min(orderedRoot.length, Math.max(multiPv + 5, 14)) : orderedRoot.length;

    for (let i = 0; i < orderedRoot.length; i++) {
      const move = orderedRoot[i];
      if (i >= searchLimit && d >= 3) {
        roundScores.push(scoredMoves[i]);
        continue;
      }
      game.move(move);
      let s: number;
      if (game.isCheckmate()) {
        s = MATE_SCORE - 1;
      } else if (game.isStalemate() || game.isDraw()) {
        s = 0;
      } else {
        s = -negamax(d - 1, -MATE_SCORE, MATE_SCORE, 1);
      }
      game.undo();
      if (aborted) break;
      roundScores.push({ move, scorePerspective: s });
    }

    if (aborted) break;
    roundScores.sort((a, b) => b.scorePerspective - a.scorePerspective);
    scoredMoves = roundScores;
    completedDepth = d;
  }

  // Normalize scores to White's perspective for consistent evaluation bar
  const topN = scoredMoves.slice(0, multiPv);
  const candidates: CandidateMove[] = topN.map((item, idx) => {
    const whiteCp = turn === 'w' ? item.scorePerspective : -item.scorePerspective;
    const isMate = Math.abs(item.scorePerspective) > MATE_SCORE - 100;
    const rawMatePlies = isMate ? Math.max(1, MATE_SCORE - Math.abs(item.scorePerspective)) : null;
    const mateMoves = rawMatePlies !== null ? Math.ceil(rawMatePlies / 2) : null;
    const signedMate =
      mateMoves !== null ? (whiteCp > 0 ? mateMoves : -mateMoves) : null;

    const deltaToSecond =
      idx === 0 && topN.length > 1
        ? item.scorePerspective - topN[1].scorePerspective
        : 0;

    // Confidence derived from depth reached + evaluation gap stability
    const baseConf = Math.min(96, 62 + completedDepth * 6 + (isMate ? 12 : 0));
    const spreadBonus = Math.min(8, Math.max(0, Math.round(deltaToSecond / 28)));
    const confidence = Math.min(99, Math.max(48, baseConf + (idx === 0 ? spreadBonus : -idx * 4)));

    return {
      rank: idx + 1,
      from: item.move.from,
      to: item.move.to,
      san: item.move.san,
      uci: item.move.from + item.move.to + (item.move.promotion ?? ''),
      promotion: item.move.promotion,
      scoreCp: Math.round(whiteCp),
      mateIn: signedMate,
      pvLine: extractPvLine(item.move, 5),
      tags: buildTagsForMove(item.move, deltaToSecond),
      confidence,
    };
  });

  const best = candidates[0];
  return {
    fen,
    depth: completedDepth,
    nodes,
    elapsedMs: Math.round(performance.now() - startTime),
    turn,
    bestScoreCp: best ? best.scoreCp : 0,
    mateIn: best ? best.mateIn : null,
    candidates,
    opening,
    statusText,
    isCheck,
    isCheckmate,
    isStalemate,
    isDraw,
    breakdown,
  };
}
