import React, { useMemo } from 'react';
import { Chess, Square } from 'chess.js';
import { BOARD_THEMES, BoardThemeId, CandidateMove } from '../types/chess';
import { ChessPieceSvg } from './ChessPieces';

interface ChessBoardProps {
  fen: string;
  themeId: BoardThemeId;
  flipped?: boolean;
  showCoordinates?: boolean;
  showArrows?: boolean;
  interactive?: boolean;
  selectedSquare?: string | null;
  legalTargets?: string[];
  lastMove?: { from: string; to: string } | null;
  candidates?: CandidateMove[];
  highlightedCandidate?: CandidateMove | null;
  uncertainSquares?: string[];
  onSquareClick?: (square: string) => void;
  compact?: boolean;
}

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];

function squareToGrid(sq: string, flipped: boolean): { x: number; y: number } {
  const file = FILES.indexOf(sq[0]);
  const rank = parseInt(sq[1], 10) - 1;
  const col = flipped ? 7 - file : file;
  const row = flipped ? rank : 7 - rank;
  return { x: col + 0.5, y: row + 0.5 };
}

export const ChessBoard: React.FC<ChessBoardProps> = ({
  fen,
  themeId,
  flipped = false,
  showCoordinates = true,
  showArrows = true,
  interactive = true,
  selectedSquare = null,
  legalTargets = [],
  lastMove = null,
  candidates = [],
  highlightedCandidate = null,
  uncertainSquares = [],
  onSquareClick,
  compact = false,
}) => {
  const theme = BOARD_THEMES[themeId] ?? BOARD_THEMES.ocean;

  const { board, checkKingSquare } = useMemo(() => {
    try {
      const g = new Chess(fen);
      const b = g.board();
      let checkSq: string | null = null;
      if (g.isCheck()) {
        const turn = g.turn();
        for (let r = 0; r < 8; r++) {
          for (let c = 0; c < 8; c++) {
            const p = b[r][c];
            if (p && p.type === 'k' && p.color === turn) {
              checkSq = `${FILES[c]}${8 - r}`;
            }
          }
        }
      }
      return { board: b, checkKingSquare: checkSq };
    } catch {
      const g = new Chess();
      return { board: g.board(), checkKingSquare: null };
    }
  }, [fen]);

  const legalSet = useMemo(() => new Set(legalTargets), [legalTargets]);
  const uncertainSet = useMemo(() => new Set(uncertainSquares), [uncertainSquares]);

  const arrowsToDraw = useMemo(() => {
    if (!showArrows) return [];
    if (highlightedCandidate) return [highlightedCandidate];
    return candidates.slice(0, 3);
  }, [showArrows, candidates, highlightedCandidate]);

  const arrowColors = ['#3b82f6', '#8b5cf6', '#64748b'];

  const rows = flipped ? [7, 6, 5, 4, 3, 2, 1, 0] : [0, 1, 2, 3, 4, 5, 6, 7];
  const cols = flipped ? [7, 6, 5, 4, 3, 2, 1, 0] : [0, 1, 2, 3, 4, 5, 6, 7];

  return (
    <div className="relative w-full aspect-square select-none rounded-lg overflow-hidden border border-slate-700/70 shadow-2xl">
      <div className="grid grid-cols-8 grid-rows-8 w-full h-full">
        {rows.map((rIdx, visualRow) =>
          cols.map((cIdx, visualCol) => {
            const coord = `${FILES[cIdx]}${8 - rIdx}` as Square;
            const piece = board[rIdx][cIdx];
            const isLight = (rIdx + cIdx) % 2 === 0;
            const isSelected = selectedSquare === coord;
            const isLastMove = lastMove && (lastMove.from === coord || lastMove.to === coord);
            const isCandidateSource = highlightedCandidate?.from === coord;
            const isCandidateDest = highlightedCandidate?.to === coord;
            const isCheck = checkKingSquare === coord;
            const isLegal = legalSet.has(coord);
            const isUncertain = uncertainSet.has(coord);

            let bg = isLight ? theme.light : theme.dark;
            if (isLastMove || isSelected) {
              bg = isLight ? theme.highlightLight : theme.highlightDark;
            }
            if (isCandidateSource) {
              bg = isLight ? '#bfdbfe' : '#2563eb';
            }
            if (isCandidateDest) {
              bg = isLight ? '#ddd6fe' : '#7c3aed';
            }

            return (
              <button
                key={coord}
                type="button"
                disabled={!interactive}
                onClick={() => onSquareClick?.(coord)}
                style={{ backgroundColor: bg }}
                className={`relative flex items-center justify-center w-full h-full focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-400 transition-colors duration-100 ${
                  interactive ? 'hover:brightness-105' : 'cursor-default'
                }`}
                aria-label={`Square ${coord}${piece ? `, ${piece.color === 'w' ? 'white' : 'black'} ${piece.type}` : ''}`}
              >
                {isCheck && (
                  <div
                    className="absolute inset-0 pointer-events-none"
                    style={{
                      background:
                        'radial-gradient(circle, rgba(244,63,94,0.85) 0%, rgba(244,63,94,0.28) 60%, transparent 80%)',
                    }}
                  />
                )}

                {piece && (
                  <div
                    className={`w-[88%] h-[88%] flex items-center justify-center transition-transform duration-150 ${
                      isSelected ? 'scale-105' : ''
                    }`}
                  >
                    <ChessPieceSvg color={piece.color} type={piece.type} />
                  </div>
                )}

                {isLegal && !piece && (
                  <span className="absolute w-[28%] h-[28%] rounded-full bg-slate-900/35 pointer-events-none" />
                )}

                {isLegal && piece && (
                  <span className="absolute inset-[6%] rounded-full border-[3px] border-slate-900/40 pointer-events-none" />
                )}

                {isUncertain && (
                  <span
                    className="absolute top-0.5 right-0.5 px-1 rounded text-[9px] font-mono font-semibold bg-amber-500 text-slate-950 leading-tight pointer-events-none"
                    title="Uncertain CV detection — review manually"
                  >
                    ?
                  </span>
                )}

                {showCoordinates && !compact && visualCol === 0 && (
                  <span
                    style={{ color: isLight ? theme.coordLight : theme.coordDark }}
                    className="absolute top-0.5 left-1 text-[10px] font-mono font-semibold leading-none pointer-events-none opacity-85"
                  >
                    {8 - rIdx}
                  </span>
                )}
                {showCoordinates && !compact && visualRow === 7 && (
                  <span
                    style={{ color: isLight ? theme.coordLight : theme.coordDark }}
                    className="absolute bottom-0.5 right-1 text-[10px] font-mono font-semibold leading-none pointer-events-none opacity-85"
                  >
                    {FILES[cIdx]}
                  </span>
                )}
              </button>
            );
          })
        )}
      </div>

      {arrowsToDraw.length > 0 && (
        <svg
          viewBox="0 0 8 8"
          className="absolute inset-0 w-full h-full pointer-events-none"
          aria-hidden="true"
        >
          <defs>
            {arrowColors.map((col, idx) => (
              <marker
                key={col}
                id={`arrow-head-${idx}`}
                markerWidth="2.6"
                markerHeight="2.6"
                refX="1.7"
                refY="1.3"
                orient="auto"
              >
                <path d="M0,0.2 L2.1,1.3 L0,2.4 Z" fill={col} opacity="0.92" />
              </marker>
            ))}
          </defs>
          {[...arrowsToDraw].reverse().map((cand) => {
            const colorIdx = Math.min(2, Math.max(0, cand.rank - 1));
            const start = squareToGrid(cand.from, flipped);
            const end = squareToGrid(cand.to, flipped);
            const dx = end.x - start.x;
            const dy = end.y - start.y;
            const len = Math.hypot(dx, dy) || 1;
            const shrink = 0.24;
            const ex = end.x - (dx / len) * shrink;
            const ey = end.y - (dy / len) * shrink;
            const isPrimary = cand.rank === 1 || highlightedCandidate?.uci === cand.uci;
            return (
              <line
                key={`${cand.uci}-${cand.rank}`}
                x1={start.x}
                y1={start.y}
                x2={ex}
                y2={ey}
                stroke={arrowColors[colorIdx]}
                strokeWidth={isPrimary ? 0.16 : 0.11}
                strokeLinecap="round"
                opacity={isPrimary ? 0.88 : 0.56}
                markerEnd={`url(#arrow-head-${colorIdx})`}
              />
            );
          })}
        </svg>
      )}
    </div>
  );
};
