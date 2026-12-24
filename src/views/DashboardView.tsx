import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  Download,
  MonitorPlay,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  AppSettings,
  EngineAnalysisResult,
  NavSection,
  SavedPosition,
  VisionDetectionResult,
} from '../types/chess';
import { formatEvalScore } from '../engine/chessEngine';
import { STUDY_PRESETS } from '../engine/openings';
import { ChessBoard } from '../components/ChessBoard';

interface DashboardViewProps {
  fen: string;
  analysis: EngineAnalysisResult | null;
  vision: VisionDetectionResult | null;
  settings: AppSettings;
  savedPositions: SavedPosition[];
  onNavigate: (section: NavSection) => void;
  onLoadFen: (fen: string, title?: string) => void;
  onDeletePosition: (id: string) => void;
  onToggleFloating: () => void;
  onDownloadAndroid: () => void;
}

function timeAgo(ts: number): string {
  const mins = Math.max(1, Math.round((Date.now() - ts) / 60000));
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.round(hrs / 24)}d ago`;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  fen,
  analysis,
  vision,
  settings,
  savedPositions,
  onNavigate,
  onLoadFen,
  onDeletePosition,
  onToggleFloating,
  onDownloadAndroid,
}) => {
  const [query, setQuery] = useState('');

  const filteredPositions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return savedPositions;
    return savedPositions.filter(
      (p) =>
        p.title.toLowerCase().includes(q) ||
        p.opening.toLowerCase().includes(q) ||
        p.bestMove.toLowerCase().includes(q)
    );
  }, [savedPositions, query]);

  const bestEval = analysis
    ? formatEvalScore(analysis.bestScoreCp, analysis.mateIn)
    : '0.00';

  const avgDepth = useMemo(() => {
    if (savedPositions.length === 0) return settings.engineDepth;
    const total = savedPositions.reduce((s, p) => s + p.depth, 0);
    return (total / savedPositions.length).toFixed(1);
  }, [savedPositions, settings.engineDepth]);

  return (
    <div className="flex flex-col gap-6">
      {/* Main Hero Split: Active Analysis Board + Workflow Actions */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-5 glass-surface rounded-2xl p-5 flex flex-col gap-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-white">Active Position</h2>
              <p className="text-xs text-slate-400 mt-0.5 truncate max-w-[260px]">
                {analysis?.opening ?? analysis?.statusText ?? 'Ready to analyze'}
              </p>
            </div>
            <span className="font-mono tabular-nums text-lg font-semibold text-blue-300">
              {bestEval}
            </span>
          </div>

          <div className="w-full max-w-[340px] mx-auto my-auto">
            <ChessBoard
              fen={fen}
              themeId={settings.boardTheme}
              interactive={false}
              showArrows={settings.showArrows}
              showCoordinates={settings.showCoordinates}
              candidates={analysis?.candidates ?? []}
              uncertainSquares={vision?.uncertainSquares ?? []}
            />
          </div>

          <div className="flex items-center justify-between pt-3 border-t border-slate-800/80 text-xs text-slate-400">
            <span>
              Top move{' '}
              <strong className="font-mono text-white font-semibold ml-1">
                {analysis?.candidates[0]?.san ?? '—'}
              </strong>
            </span>
            <button
              type="button"
              onClick={() => onNavigate('analyzer')}
              className="flex items-center gap-1.5 text-blue-400 hover:text-blue-300 font-medium transition-colors whitespace-nowrap"
            >
              Open Analyzer
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <div className="lg:col-span-7 glass-surface rounded-2xl p-6 flex flex-col justify-between gap-6">
          <div className="flex flex-col gap-3">
            <div className="text-xs text-blue-400 font-medium">
              Practice &amp; Study Environment
            </div>
            <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-white [text-wrap:balance]">
              Mirror boards, verify positions, and inspect candidate moves locally.
            </h1>
            <p className="text-sm text-slate-400 leading-relaxed max-w-[60ch]">
              SmartChess AI combines live screen capture, edge-based chessboard detection, and a local Multi-PV chess engine with strict legal-move guarantees. All analysis runs offline on-device for practice, study, and post-game review.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => onNavigate('mirroring')}
              className="px-4 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-sm font-medium flex items-center gap-2 transition-colors whitespace-nowrap"
            >
              <MonitorPlay className="w-4 h-4" />
              Start Screen Mirroring
            </button>
            <button
              type="button"
              onClick={onToggleFloating}
              className="px-4 py-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700 text-sm font-medium transition-colors whitespace-nowrap"
            >
              Toggle Floating Mirror
            </button>
            <button
              type="button"
              onClick={onDownloadAndroid}
              className="px-4 py-2.5 rounded-lg bg-violet-600/20 hover:bg-violet-600/30 text-violet-200 border border-violet-500/35 text-sm font-medium flex items-center gap-2 transition-colors whitespace-nowrap"
            >
              <Download className="w-4 h-4" />
              Android Kotlin ZIP
            </button>
          </div>

          {/* Quick Study Presets */}
          <div className="pt-4 border-t border-slate-800/80 flex flex-col gap-3">
            <div className="text-xs font-medium text-slate-400">
              Load sample positions to test engine &amp; recognition
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {STUDY_PRESETS.slice(0, 3).map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => {
                    onLoadFen(preset.fen, preset.title);
                    onNavigate('analyzer');
                  }}
                  className="text-left p-3 rounded-xl bg-slate-900/70 hover:bg-slate-800/80 border border-slate-800 hover:border-blue-500/40 transition-colors"
                >
                  <div className="text-xs text-slate-400">{preset.category}</div>
                  <div className="text-sm font-medium text-slate-100 mt-0.5 truncate">
                    {preset.title}
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* 4-column Summary Metrics Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="glass-surface rounded-xl px-5 py-4">
          <div className="text-xs text-slate-400">Saved positions</div>
          <div className="font-mono tabular-nums text-2xl font-semibold text-white mt-1">
            {savedPositions.length}
          </div>
          <div className="text-xs text-slate-500 mt-0.5">Stored locally</div>
        </div>
        <div className="glass-surface rounded-xl px-5 py-4">
          <div className="text-xs text-slate-400">Average search depth</div>
          <div className="font-mono tabular-nums text-2xl font-semibold text-white mt-1">
            {avgDepth}
          </div>
          <div className="text-xs text-slate-500 mt-0.5">Plies per analysis</div>
        </div>
        <div className="glass-surface rounded-xl px-5 py-4">
          <div className="text-xs text-slate-400">Vision recognition</div>
          <div className="font-mono tabular-nums text-2xl font-semibold text-white mt-1">
            {vision ? `${vision.overallConfidence}%` : 'Ready'}
          </div>
          <div className="text-xs text-slate-500 mt-0.5">
            {vision
              ? `${vision.occupiedCount} pieces · ${vision.uncertainSquares.length} uncertain`
              : 'Awaiting capture frame'}
          </div>
        </div>
        <div className="glass-surface rounded-xl px-5 py-4">
          <div className="text-xs text-slate-400">Candidate lines</div>
          <div className="font-mono tabular-nums text-2xl font-semibold text-white mt-1">
            {settings.multiPv}
          </div>
          <div className="text-xs text-slate-500 mt-0.5">Multi-PV legal search</div>
        </div>
      </div>

      {/* Saved & Recent Positions Table */}
      <div className="glass-surface rounded-2xl overflow-hidden">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-6 py-4 border-b border-slate-800/80">
          <div>
            <h2 className="text-base font-semibold text-white">Recent Saved Positions</h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Select any record to inspect tactical lines in Chess Analyzer.
            </p>
          </div>
          <div className="relative w-full sm:w-64">
            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter openings or moves..."
              className="w-full pl-9 pr-3 py-2 text-xs rounded-lg bg-slate-900/90 border border-slate-800 text-slate-200 placeholder-slate-500 focus:outline-none focus:border-blue-500"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-800/80 text-xs text-slate-400">
                <th className="py-3 px-6 font-medium">Position</th>
                <th className="py-3 px-4 font-medium">Source</th>
                <th className="py-3 px-4 font-medium">Best Move</th>
                <th className="py-3 px-4 font-medium text-right">Evaluation</th>
                <th className="py-3 px-4 font-medium text-right">Depth</th>
                <th className="py-3 px-6 font-medium text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60 text-sm">
              {filteredPositions.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 px-6 text-center text-xs text-slate-500">
                    No saved positions match your search.
                  </td>
                </tr>
              ) : (
                filteredPositions.map((pos) => (
                  <tr
                    key={pos.id}
                    className="hover:bg-slate-800/40 transition-colors"
                  >
                    <td className="py-3 px-6">
                      <button
                        type="button"
                        onClick={() => {
                          onLoadFen(pos.fen, pos.title);
                          onNavigate('analyzer');
                        }}
                        className="text-left group"
                      >
                        <div className="font-medium text-slate-100 group-hover:text-blue-400 transition-colors">
                          {pos.title}
                        </div>
                        <div className="text-xs text-slate-500 mt-0.5">
                          {pos.opening} · {timeAgo(pos.createdAt)}
                        </div>
                      </button>
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-400 whitespace-nowrap">
                      {pos.source}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-200 whitespace-nowrap">
                      {pos.bestMove}
                    </td>
                    <td
                      className={`py-3 px-4 font-mono tabular-nums text-xs font-semibold text-right whitespace-nowrap ${
                        pos.scoreCp > 25
                          ? 'text-emerald-400'
                          : pos.scoreCp < -25
                          ? 'text-rose-400'
                          : 'text-slate-200'
                      }`}
                    >
                      {pos.evalLabel}
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-xs text-slate-400 text-right whitespace-nowrap">
                      {pos.depth}
                    </td>
                    <td className="py-3 px-6 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            onLoadFen(pos.fen, pos.title);
                            onNavigate('analyzer');
                          }}
                          className="text-xs text-blue-400 hover:text-blue-300 font-medium"
                        >
                          Load
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeletePosition(pos.id)}
                          className="p-1 text-slate-500 hover:text-rose-400 transition-colors"
                          aria-label={`Delete ${pos.title}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Honest Android APK Scope Notice */}
      <div className="glass-surface rounded-xl px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <Sparkles className="w-4 h-4 text-violet-400 shrink-0 mt-0.5" />
          <p className="text-xs text-slate-400 leading-relaxed max-w-[78ch]">
            <strong className="text-slate-200 font-medium">Native Android APK build note:</strong>{' '}
            This browser environment cannot compile or sign a binary Android <span className="font-mono">.apk</span> or run Android&apos;s native <span className="font-mono">MediaProjection</span> overlay outside the browser. Download the included Kotlin project archive to open and build the APK in Android Studio with OpenCV and Stockfish.
          </p>
        </div>
        <button
          type="button"
          onClick={() => onNavigate('settings')}
          className="text-xs font-medium text-violet-300 hover:text-violet-200 whitespace-nowrap shrink-0"
        >
          Inspect Kotlin Source →
        </button>
      </div>
    </div>
  );
};
