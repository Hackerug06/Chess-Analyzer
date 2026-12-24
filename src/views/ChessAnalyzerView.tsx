import React, { useEffect, useMemo, useState } from 'react';
import { Chess, PieceSymbol, Square } from 'chess.js';
import {
  ArrowRight,
  Bookmark,
  Check,
  Copy,
  FlipVertical2,
  Pencil,
  RotateCcw,
  Undo2,
} from 'lucide-react';
import {
  AppSettings,
  CandidateMove,
  EngineAnalysisResult,
  VisionDetectionResult,
} from '../types/chess';
import { formatEvalScore } from '../engine/chessEngine';
import { ChessBoard } from '../components/ChessBoard';
import { ChessPieceSvg } from '../components/ChessPieces';

interface ChessAnalyzerViewProps {
  fen: string;
  historySans: string[];
  lastMove: { from: string; to: string } | null;
  analysis: EngineAnalysisResult | null;
  isAnalyzing: boolean;
  vision: VisionDetectionResult | null;
  settings: AppSettings;
  uncertainSquares: string[];
  onMovePlayed: (from: string, to: string, promotion?: string) => void;
  onUndo: () => void;
  onReset: () => void;
  onSetFen: (fen: string) => void;
  onSavePosition: (title: string) => void;
  onClearUncertain: () => void;
  selectedSquare: string | null;
  onSelectSquare: (sq: string | null) => void;
  hoveredCandidate: CandidateMove | null;
  onHoverCandidate: (cand: CandidateMove | null) => void;
}

const EDITOR_PALETTE: { color: 'w' | 'b'; type: PieceSymbol; label: string }[] = [
  { color: 'w', type: 'k', label: 'White King' },
  { color: 'w', type: 'q', label: 'White Queen' },
  { color: 'w', type: 'r', label: 'White Rook' },
  { color: 'w', type: 'b', label: 'White Bishop' },
  { color: 'w', type: 'n', label: 'White Knight' },
  { color: 'w', type: 'p', label: 'White Pawn' },
  { color: 'b', type: 'k', label: 'Black King' },
  { color: 'b', type: 'q', label: 'Black Queen' },
  { color: 'b', type: 'r', label: 'Black Rook' },
  { color: 'b', type: 'b', label: 'Black Bishop' },
  { color: 'b', type: 'n', label: 'Black Knight' },
  { color: 'b', type: 'p', label: 'Black Pawn' },
];

export const ChessAnalyzerView: React.FC<ChessAnalyzerViewProps> = ({
  fen,
  historySans,
  lastMove,
  analysis,
  isAnalyzing,
  settings,
  uncertainSquares,
  onMovePlayed,
  onUndo,
  onReset,
  onSetFen,
  onSavePosition,
  onClearUncertain,
  selectedSquare,
  onSelectSquare,
  hoveredCandidate,
  onHoverCandidate,
}) => {
  const [flipped, setFlipped] = useState(false);
  const [mode, setMode] = useState<'play' | 'edit'>('play');
  const [editorBrush, setEditorBrush] = useState<{ color: 'w' | 'b'; type: PieceSymbol } | 'erase'>('erase');
  const [fenInput, setFenInput] = useState(fen);
  const [fenError, setFenError] = useState<string | null>(null);
  const [copiedFen, setCopiedFen] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);

  useEffect(() => {
    setFenInput(fen);
    setFenError(null);
  }, [fen]);

  const game = useMemo(() => {
    try {
      return new Chess(fen);
    } catch {
      return new Chess();
    }
  }, [fen]);

  const legalTargets = useMemo(() => {
    if (mode !== 'play' || !selectedSquare) return [];
    return game
      .moves({ square: selectedSquare as Square, verbose: true })
      .map((m) => m.to);
  }, [game, selectedSquare, mode]);

  const handleSquareClick = (sq: string) => {
    if (mode === 'edit') {
      const next = new Chess(fen);
      if (editorBrush === 'erase') {
        next.remove(sq as Square);
      } else {
        next.put({ type: editorBrush.type, color: editorBrush.color }, sq as Square);
      }
      const nextFen = next.fen();
      onSetFen(nextFen);
      setFenInput(nextFen);
      return;
    }

    if (selectedSquare && legalTargets.includes(sq as Square)) {
      const piece = game.get(selectedSquare as Square);
      const isPromo =
        piece?.type === 'p' &&
        ((piece.color === 'w' && sq[1] === '8') ||
          (piece.color === 'b' && sq[1] === '1'));
      onMovePlayed(selectedSquare, sq, isPromo ? 'q' : undefined);
      onSelectSquare(null);
      return;
    }

    const clicked = game.get(sq as Square);
    if (clicked && clicked.color === game.turn()) {
      onSelectSquare(selectedSquare === sq ? null : sq);
    } else {
      onSelectSquare(null);
    }
  };

  const applyFenInput = () => {
    try {
      const test = new Chess(fenInput.trim());
      onSetFen(test.fen());
      setFenError(null);
    } catch {
      setFenError('Invalid FEN string. Check piece placement and turn syntax.');
    }
  };

  const copyFen = async () => {
    try {
      await navigator.clipboard.writeText(fen);
      setCopiedFen(true);
      setTimeout(() => setCopiedFen(false), 1600);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleSave = () => {
    const label = analysis?.opening ?? `Position (${analysis?.candidates[0]?.san ?? 'Study'})`;
    onSavePosition(label);
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 1800);
  };

  // Compute white advantage percentage for vertical evaluation bar
  const evalPercent = useMemo(() => {
    if (!analysis) return 50;
    if (analysis.mateIn !== null) return analysis.mateIn > 0 ? 100 : analysis.mateIn < 0 ? 0 : analysis.bestScoreCp > 0 ? 100 : 0;
    const clamped = Math.max(-700, Math.min(700, analysis.bestScoreCp));
    return Math.round(50 + (clamped / 700) * 46);
  }, [analysis]);

  const evalText = analysis
    ? formatEvalScore(analysis.bestScoreCp, analysis.mateIn)
    : '0.00';

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
      {/* Board + Evaluation Bar Column */}
      <div className="xl:col-span-7 glass-surface rounded-2xl p-5 flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1 p-1 bg-slate-900 rounded-lg border border-slate-800">
            <button
              type="button"
              onClick={() => setMode('play')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                mode === 'play'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Play &amp; Analyze
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('edit');
                onSelectSquare(null);
              }}
              className={`px-3 py-1.5 text-xs font-medium rounded-md flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                mode === 'edit'
                  ? 'bg-violet-600 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Pencil className="w-3 h-3" />
              Manual Editor
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setFlipped((f) => !f)}
              className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 transition-colors"
              aria-label="Flip board orientation"
              title="Flip board"
            >
              <FlipVertical2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onUndo}
              disabled={historySans.length === 0}
              className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 border border-slate-700 text-slate-200 transition-colors"
              aria-label="Undo last move"
              title="Undo move"
            >
              <Undo2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onReset}
              className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 transition-colors"
              aria-label="Reset board to starting position"
              title="Reset board"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={handleSave}
              className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap"
            >
              {savedNotice ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                  Saved
                </>
              ) : (
                <>
                  <Bookmark className="w-3.5 h-3.5" />
                  Save
                </>
              )}
            </button>
          </div>
        </div>

        {uncertainSquares.length > 0 && (
          <div className="rounded-lg px-3.5 py-2.5 bg-amber-500/10 border border-amber-500/30 flex items-center justify-between gap-3 text-xs text-amber-200">
            <span>
              {uncertainSquares.length} square(s) marked uncertain by computer vision. Verify using Manual Editor.
            </span>
            <button
              type="button"
              onClick={onClearUncertain}
              className="text-amber-300 hover:text-amber-100 font-medium whitespace-nowrap"
            >
              Mark verified
            </button>
          </div>
        )}

        {/* Vertical Eval Bar + Interactive Board */}
        <div className="flex items-stretch gap-3 w-full max-w-[580px] mx-auto">
          <div
            className="w-7 rounded-lg overflow-hidden border border-slate-700 bg-slate-900 flex flex-col justify-between relative shrink-0"
            aria-label={`Position evaluation ${evalText}`}
          >
            <div
              className="w-full bg-slate-900 transition-all duration-300"
              style={{ height: `${flipped ? evalPercent : 100 - evalPercent}%` }}
            />
            <div
              className="w-full bg-slate-100 transition-all duration-300"
              style={{ height: `${flipped ? 100 - evalPercent : evalPercent}%` }}
            />
            <span
              className={`absolute left-1/2 -translate-x-1/2 font-mono tabular-nums text-[9px] font-semibold px-0.5 whitespace-nowrap ${
                evalPercent >= 50
                  ? 'bottom-1.5 text-slate-900'
                  : 'top-1.5 text-slate-100'
              }`}
            >
              {evalText}
            </span>
          </div>

          <div className="flex-1 min-w-0">
            <ChessBoard
              fen={fen}
              themeId={settings.boardTheme}
              flipped={flipped}
              showCoordinates={settings.showCoordinates}
              showArrows={settings.showArrows && mode === 'play'}
              selectedSquare={selectedSquare}
              legalTargets={legalTargets}
              lastMove={lastMove}
              candidates={mode === 'play' ? analysis?.candidates ?? [] : []}
              highlightedCandidate={mode === 'play' ? hoveredCandidate : null}
              uncertainSquares={uncertainSquares}
              onSquareClick={handleSquareClick}
            />
          </div>
        </div>

        {/* Manual Piece Editor Palette */}
        {mode === 'edit' && (
          <div className="pt-3 border-t border-slate-800/80 flex flex-col gap-2.5">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Select a piece brush, then click any square to place or clear it.</span>
              <button
                type="button"
                onClick={() => setEditorBrush('erase')}
                className={`px-2.5 py-1 rounded text-xs font-medium border ${
                  editorBrush === 'erase'
                    ? 'bg-rose-600/25 border-rose-500/50 text-rose-200'
                    : 'bg-slate-900 border-slate-700 text-slate-300'
                }`}
              >
                Eraser
              </button>
            </div>
            <div className="grid grid-cols-6 sm:grid-cols-12 gap-1.5">
              {EDITOR_PALETTE.map((item) => {
                const active =
                  editorBrush !== 'erase' &&
                  editorBrush.color === item.color &&
                  editorBrush.type === item.type;
                return (
                  <button
                    key={`${item.color}${item.type}`}
                    type="button"
                    onClick={() => setEditorBrush({ color: item.color, type: item.type })}
                    className={`aspect-square p-1 rounded-lg border transition-colors ${
                      active
                        ? 'bg-blue-600/30 border-blue-400'
                        : 'bg-slate-900 border-slate-800 hover:border-slate-600'
                    }`}
                    title={item.label}
                    aria-label={item.label}
                  >
                    <ChessPieceSvg color={item.color} type={item.type} />
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* FEN Bar */}
        <div className="pt-3 border-t border-slate-800/80 flex flex-col gap-2">
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={fenInput}
              onChange={(e) => setFenInput(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && applyFenInput()}
              placeholder="Paste FEN position..."
              className="flex-1 px-3 py-2 rounded-lg bg-slate-900 border border-slate-800 font-mono text-xs text-slate-200 focus:outline-none focus:border-blue-500"
            />
            <button
              type="button"
              onClick={applyFenInput}
              className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-medium text-slate-100 whitespace-nowrap"
            >
              Load FEN
            </button>
            <button
              type="button"
              onClick={copyFen}
              className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200"
              aria-label="Copy current FEN"
            >
              {copiedFen ? (
                <Check className="w-4 h-4 text-emerald-400" />
              ) : (
                <Copy className="w-4 h-4" />
              )}
            </button>
          </div>
          {fenError && <span className="text-xs text-rose-400">{fenError}</span>}
        </div>
      </div>

      {/* Right Column: Candidate Moves + Move List */}
      <div className="xl:col-span-5 flex flex-col gap-6">
        <div className="glass-surface rounded-2xl p-5 flex flex-col gap-4">
          <div className="flex items-start justify-between gap-3 border-b border-slate-800/80 pb-3">
            <div>
              <h2 className="text-base font-semibold text-white">Engine Analysis</h2>
              <p className="text-xs text-slate-400 mt-0.5">
                {analysis?.statusText ?? 'Calculating legal moves...'}
                {analysis?.opening ? ` · ${analysis.opening}` : ''}
              </p>
            </div>
            <div className="text-right shrink-0">
              <div className="font-mono tabular-nums text-xl font-semibold text-blue-300">
                {isAnalyzing ? '...' : evalText}
              </div>
              <div className="font-mono tabular-nums text-[11px] text-slate-500">
                Depth {analysis?.depth ?? 0} · {analysis?.nodes.toLocaleString() ?? 0} nodes
              </div>
            </div>
          </div>

          <div className="flex flex-col gap-2">
            {analysis && analysis.candidates.length > 0 ? (
              analysis.candidates.map((cand) => (
                <button
                  key={cand.uci}
                  type="button"
                  onMouseEnter={() => onHoverCandidate(cand)}
                  onMouseLeave={() => onHoverCandidate(null)}
                  onClick={() => {
                    onMovePlayed(cand.from, cand.to, cand.promotion);
                    onSelectSquare(null);
                  }}
                  className="w-full text-left p-3.5 rounded-xl bg-slate-900/75 hover:bg-blue-600/15 border border-slate-800 hover:border-blue-500/45 transition-colors flex flex-col gap-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="font-mono tabular-nums text-xs text-slate-500 w-4">
                        {cand.rank}.
                      </span>
                      <span className="font-mono text-sm font-semibold text-white">
                        {cand.san}
                      </span>
                      <span className="font-mono text-xs text-slate-400 flex items-center gap-1">
                        {cand.from}
                        <ArrowRight className="w-3 h-3" />
                        {cand.to}
                      </span>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <span className="font-mono tabular-nums text-xs text-slate-400">
                        {cand.confidence}% conf
                      </span>
                      <span
                        className={`font-mono tabular-nums text-sm font-semibold ${
                          cand.scoreCp > 25
                            ? 'text-emerald-400'
                            : cand.scoreCp < -25
                            ? 'text-rose-400'
                            : 'text-slate-200'
                        }`}
                      >
                        {formatEvalScore(cand.scoreCp, cand.mateIn)}
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2 pl-6 text-xs text-slate-500">
                    <span className="font-mono truncate">
                      {cand.pvLine.join(' ')}
                    </span>
                    {cand.tags.length > 0 && (
                      <span className="text-violet-300 shrink-0">
                        {cand.tags.slice(0, 2).join(' · ')}
                      </span>
                    )}
                  </div>
                </button>
              ))
            ) : (
              <div className="py-6 text-center text-xs text-slate-500">
                {analysis?.isCheckmate
                  ? 'Checkmate reached — no legal responses.'
                  : analysis?.isStalemate || analysis?.isDraw
                  ? 'Game drawn — no legal winning continuation.'
                  : 'No candidate moves available for this position.'}
              </div>
            )}
          </div>
        </div>

        {/* Move History */}
        <div className="glass-surface rounded-2xl p-5 flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-white">Move History</h3>
            <span className="font-mono tabular-nums text-xs text-slate-400">
              {historySans.length} plies
            </span>
          </div>
          {historySans.length === 0 ? (
            <p className="text-xs text-slate-500">
              Click a piece on the board or select a candidate move above to play out lines.
            </p>
          ) : (
            <div className="flex flex-wrap gap-x-3 gap-y-1.5 font-mono text-xs max-h-40 overflow-y-auto subtle-scrollbar">
              {Array.from({ length: Math.ceil(historySans.length / 2) }).map((_, i) => (
                <span key={i} className="inline-flex items-center gap-1.5">
                  <span className="text-slate-500 tabular-nums">{i + 1}.</span>
                  <span className="text-slate-200">{historySans[i * 2]}</span>
                  {historySans[i * 2 + 1] && (
                    <span className="text-slate-400">{historySans[i * 2 + 1]}</span>
                  )}
                </span>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
