import React, { useCallback, useEffect, useRef } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  MonitorPlay,
  PanelTopOpen,
  Pause,
  Play,
  RotateCw,
  ScanLine,
  Square,
  Upload,
} from 'lucide-react';
import {
  AppSettings,
  BOARD_THEMES,
  BoardThemeId,
  CandidateMove,
  EngineAnalysisResult,
  VisionDetectionResult,
} from '../types/chess';
import {
  detectChessboardFromCanvas,
  renderSimulatedScreenFrame,
} from '../cv/boardVision';
import { formatEvalScore } from '../engine/chessEngine';
import { STUDY_PRESETS } from '../engine/openings';

interface ScreenMirroringViewProps {
  settings: AppSettings;
  vision: VisionDetectionResult | null;
  analysis: EngineAnalysisResult | null;
  sourceMode: 'simulated' | 'display' | 'upload';
  mediaStream: MediaStream | null;
  uploadedImg: HTMLImageElement | null;
  paused: boolean;
  rotation: number;
  orientation: 'white' | 'black';
  simTheme: BoardThemeId;
  simPresetId: string;
  showOverlay: boolean;
  captureError: string | null;
  onChangeSourceMode: (mode: 'simulated' | 'display' | 'upload') => void;
  onStartCapture: () => void;
  onStopCapture: () => void;
  onTogglePause: () => void;
  onRotate: () => void;
  onToggleOrientation: () => void;
  onChangeSimTheme: (theme: BoardThemeId) => void;
  onChangeSimPreset: (id: string) => void;
  onToggleOverlay: () => void;
  onUploadFile: (file: File) => void;
  onVisionUpdate: (result: VisionDetectionResult) => void;
  onOpenFloatingMirror: () => void;
  onSendToMirroring: (fen: string, title: string, uncertainSquares: string[]) => void;
  onApplyCandidate: (cand: CandidateMove) => void;
}

function buildStepExplanation(cand: CandidateMove): string {
  const stepParts: string[] = [];
  if (cand.tags.includes('Checkmate')) stepParts.push('Delivers checkmate');
  else if (cand.tags.includes('Check')) stepParts.push('Gives check');
  if (cand.tags.includes('Capture')) stepParts.push('Captures a piece');
  if (cand.tags.includes('Castling')) stepParts.push('Castles king to safety');
  if (cand.tags.includes('Promotion')) stepParts.push('Promotes pawn');
  if (cand.tags.includes('Center')) stepParts.push('Claims central square');
  if (stepParts.length === 0) stepParts.push('Improves piece activity');
  return stepParts.join(' · ');
}

export const ScreenMirroringView: React.FC<ScreenMirroringViewProps> = ({
  settings,
  vision,
  analysis,
  sourceMode,
  mediaStream,
  uploadedImg,
  paused,
  rotation,
  orientation,
  simTheme,
  simPresetId,
  showOverlay,
  captureError,
  onChangeSourceMode,
  onStartCapture,
  onStopCapture,
  onTogglePause,
  onRotate,
  onToggleOrientation,
  onChangeSimTheme,
  onChangeSimPreset,
  onToggleOverlay,
  onUploadFile,
  onVisionUpdate,
  onOpenFloatingMirror,
  onSendToMirroring,
  onApplyCandidate,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const lastHashRef = useRef<string | null>(null);

  const activePreset =
    STUDY_PRESETS.find((p) => p.id === simPresetId) ?? STUDY_PRESETS[0];

  const streamActive = Boolean(mediaStream);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    if (mediaStream) {
      video.srcObject = mediaStream;
      void video.play().catch(() => {});
    } else {
      video.srcObject = null;
    }
  }, [mediaStream]);

  const drawOverlayAndAnalyze = useCallback(
    (forceKnownFen: string | null) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const detection = detectChessboardFromCanvas(canvas, {
        orientation,
        previousHash: lastHashRef.current,
        changeThreshold: settings.frameChangeThreshold,
        knownFen: forceKnownFen,
      });

      lastHashRef.current = detection.frameHash;
      onVisionUpdate(detection);

      if (showOverlay && detection.bounds) {
        const { x, y, width, height } = detection.bounds;
        ctx.save();
        ctx.strokeStyle = detection.boardFound ? '#3b82f6' : '#f59e0b';
        ctx.lineWidth = 3;
        ctx.strokeRect(x, y, width, height);

        const cellW = width / 8;
        const cellH = height / 8;
        ctx.strokeStyle = 'rgba(139, 92, 246, 0.55)';
        ctx.lineWidth = 1;
        for (let i = 1; i < 8; i++) {
          ctx.beginPath();
          ctx.moveTo(x + i * cellW, y);
          ctx.lineTo(x + i * cellW, y + height);
          ctx.stroke();

          ctx.beginPath();
          ctx.moveTo(x, y + i * cellH);
          ctx.lineTo(x + width, y + i * cellH);
          ctx.stroke();
        }

        for (const sq of detection.squares) {
          const sx = x + sq.col * cellW;
          const sy = y + sq.row * cellH;
          if (sq.uncertain) {
            ctx.fillStyle = 'rgba(245, 158, 11, 0.25)';
            ctx.fillRect(sx, sy, cellW, cellH);
          } else if (sq.isOccupied) {
            ctx.strokeStyle =
              sq.color === 'w'
                ? 'rgba(248, 250, 252, 0.65)'
                : 'rgba(59, 130, 246, 0.72)';
            ctx.lineWidth = 1.5;
            ctx.strokeRect(sx + 3, sy + 3, cellW - 6, cellH - 6);
          }
        }
        // Highlight top candidate moves directly on the mirrored screen
        if (analysis && analysis.candidates.length > 0) {
          const sqCenter = (sqName: string) => {
            const file = sqName.charCodeAt(0) - 97;
            const rank = parseInt(sqName[1], 10);
            const col = orientation === 'white' ? file : 7 - file;
            const row = orientation === 'white' ? 8 - rank : rank - 1;
            return {
              x: x + (col + 0.5) * cellW,
              y: y + (row + 0.5) * cellH,
              sx: x + col * cellW,
              sy: y + row * cellH,
            };
          };

          const topTwo = analysis.candidates.slice(0, 2).reverse();
          for (const cand of topTwo) {
            const isPrimary = cand.rank === 1;
            const from = sqCenter(cand.from);
            const to = sqCenter(cand.to);

            ctx.fillStyle = isPrimary ? 'rgba(37, 99, 235, 0.34)' : 'rgba(139, 92, 246, 0.24)';
            ctx.fillRect(from.sx + 2, from.sy + 2, cellW - 4, cellH - 4);
            ctx.fillStyle = isPrimary ? 'rgba(16, 185, 129, 0.36)' : 'rgba(124, 58, 237, 0.26)';
            ctx.fillRect(to.sx + 2, to.sy + 2, cellW - 4, cellH - 4);

            const angle = Math.atan2(to.y - from.y, to.x - from.x);
            const headLen = cellW * 0.34;
            const tipX = to.x - Math.cos(angle) * (headLen * 0.45);
            const tipY = to.y - Math.sin(angle) * (headLen * 0.45);
            ctx.strokeStyle = isPrimary ? 'rgba(16, 185, 129, 0.92)' : 'rgba(139, 92, 246, 0.8)';
            ctx.lineWidth = isPrimary ? Math.max(4, cellW * 0.14) : Math.max(3, cellW * 0.09);
            ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.moveTo(from.x, from.y);
            ctx.lineTo(tipX, tipY);
            ctx.stroke();

            ctx.fillStyle = ctx.strokeStyle;
            ctx.beginPath();
            ctx.moveTo(to.x, to.y);
            ctx.lineTo(
              to.x - headLen * Math.cos(angle - Math.PI / 6),
              to.y - headLen * Math.sin(angle - Math.PI / 6)
            );
            ctx.lineTo(
              to.x - headLen * Math.cos(angle + Math.PI / 6),
              to.y - headLen * Math.sin(angle + Math.PI / 6)
            );
            ctx.closePath();
            ctx.fill();
          }
        }
        ctx.restore();
      }
    },
    [orientation, settings.frameChangeThreshold, showOverlay, onVisionUpdate, analysis]
  );

  // Simulated board frame
  useEffect(() => {
    if (sourceMode !== 'simulated' || paused) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    renderSimulatedScreenFrame(canvas, activePreset.fen, simTheme, rotation);
    drawOverlayAndAnalyze(rotation === 0 ? activePreset.fen : null);
  }, [sourceMode, activePreset.fen, simTheme, rotation, paused, drawOverlayAndAnalyze]);

  // Uploaded screenshot frame
  useEffect(() => {
    if (sourceMode !== 'upload' || !uploadedImg) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.save();
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#090f1d';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.rotate((rotation * Math.PI) / 180);
    const scale = Math.min(canvas.width / uploadedImg.width, canvas.height / uploadedImg.height);
    const dw = uploadedImg.width * scale;
    const dh = uploadedImg.height * scale;
    ctx.drawImage(uploadedImg, -dw / 2, -dh / 2, dw, dh);
    ctx.restore();

    drawOverlayAndAnalyze(null);
  }, [sourceMode, uploadedImg, rotation, drawOverlayAndAnalyze]);

  // Live MediaStream capture loop
  useEffect(() => {
    if (sourceMode !== 'display' || !streamActive || paused) return;
    let timerId = 0;

    const tick = () => {
      const video = videoRef.current;
      const canvas = canvasRef.current;
      if (video && canvas && video.readyState >= 2) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.save();
          ctx.clearRect(0, 0, canvas.width, canvas.height);
          ctx.fillStyle = '#060913';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.translate(canvas.width / 2, canvas.height / 2);
          ctx.rotate((rotation * Math.PI) / 180);
          const scale = Math.min(
            canvas.width / (video.videoWidth || 1280),
            canvas.height / (video.videoHeight || 720)
          );
          const dw = (video.videoWidth || 1280) * scale;
          const dh = (video.videoHeight || 720) * scale;
          ctx.drawImage(video, -dw / 2, -dh / 2, dw, dh);
          ctx.restore();
          drawOverlayAndAnalyze(null);
        }
      }
      timerId = window.setTimeout(tick, 750);
    };

    tick();
    return () => window.clearTimeout(timerId);
  }, [sourceMode, streamActive, paused, rotation, drawOverlayAndAnalyze]);

  const handleUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    onUploadFile(file);
  };

  return (
    <div className="flex flex-col gap-6">
      {/* Control Toolbar */}
      <div className="glass-surface rounded-2xl p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-1 p-1 bg-slate-900/90 rounded-lg border border-slate-800">
          {[
            { id: 'simulated', label: 'Test Feed' },
            { id: 'display', label: 'Live Website' },
            { id: 'upload', label: 'Screenshot' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => onChangeSourceMode(tab.id as 'simulated' | 'display' | 'upload')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                sourceMode === tab.id
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {sourceMode === 'display' && !streamActive && (
            <button
              type="button"
              onClick={onStartCapture}
              className="px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium flex items-center gap-1.5 whitespace-nowrap"
            >
              <MonitorPlay className="w-3.5 h-3.5" />
              Mirror Chess Website
            </button>
          )}
          {sourceMode === 'display' && streamActive && (
            <button
              type="button"
              onClick={onStopCapture}
              className="px-3.5 py-2 rounded-lg bg-rose-600/80 hover:bg-rose-500 text-white text-xs font-medium flex items-center gap-1.5 whitespace-nowrap"
            >
              <Square className="w-3.5 h-3.5" />
              Stop Mirror
            </button>
          )}
          <button
            type="button"
            onClick={onOpenFloatingMirror}
            className="px-3 py-2 rounded-lg bg-violet-600/20 hover:bg-violet-600/30 border border-violet-500/40 text-violet-200 text-xs font-medium flex items-center gap-1.5 whitespace-nowrap"
          >
            <PanelTopOpen className="w-3.5 h-3.5" />
            Float Mirror
          </button>
          <label className="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap">
            <Upload className="w-3.5 h-3.5" />
            Upload Frame
            <input
              type="file"
              accept="image/*"
              onChange={handleUpload}
              className="hidden"
            />
          </label>
          <button
            type="button"
            onClick={onTogglePause}
            className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-medium flex items-center gap-1.5 whitespace-nowrap"
          >
            {paused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
            {paused ? 'Resume' : 'Pause'}
          </button>
          <button
            type="button"
            onClick={onRotate}
            className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-medium flex items-center gap-1.5 whitespace-nowrap"
          >
            <RotateCw className="w-3.5 h-3.5" />
            {rotation}°
          </button>
        </div>
      </div>

      {captureError && (
        <div className="rounded-xl px-4 py-3 bg-amber-500/10 border border-amber-500/30 text-amber-200 text-xs flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-400" />
          <span>{captureError}</span>
        </div>
      )}

      {/* Main Split: Mirror Canvas + Next Steps & Diagnostics */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <div className="xl:col-span-7 glass-surface rounded-2xl p-5 flex flex-col gap-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-white">Mirrored Screen Preview</h2>
              <p className="text-xs text-slate-400 mt-0.5">
                {sourceMode === 'simulated'
                  ? `Testing ${BOARD_THEMES[simTheme].label} board recognition pipeline`
                  : sourceMode === 'display'
                  ? streamActive
                    ? 'Mirroring live browser tab/window locally'
                    : 'Choose the browser tab or window containing your practice board'
                  : uploadedImg
                  ? 'Analyzing uploaded screenshot frame'
                  : 'Upload a chessboard screenshot to inspect grid detection'}
              </p>
            </div>
            <button
              type="button"
              onClick={onToggleOverlay}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap ${
                showOverlay
                  ? 'bg-violet-600/20 border-violet-500/40 text-violet-200'
                  : 'bg-slate-900 border-slate-700 text-slate-400'
              }`}
            >
              {showOverlay ? 'Grid Overlay On' : 'Grid Overlay Off'}
            </button>
          </div>

          <div className="relative rounded-xl overflow-hidden bg-slate-950 border border-slate-800 aspect-[4/3] flex items-center justify-center">
            <canvas
              ref={canvasRef}
              width={800}
              height={600}
              className="w-full h-full object-contain"
            />
            <video ref={videoRef} muted playsInline className="hidden" />
            {sourceMode === 'display' && !streamActive && (
              <div className="absolute inset-0 bg-slate-950/85 flex flex-col items-center justify-center gap-3 p-6 text-center">
                <MonitorPlay className="w-8 h-8 text-blue-400" />
                <p className="text-sm font-medium text-white">
                  Mirror your chess tab or window
                </p>
                <p className="text-xs text-slate-400 max-w-sm">
                  Your browser will ask which tab or window to share. SmartChess AI scans the board locally for study, consented casual games, and post-game review.
                </p>
                <button
                  type="button"
                  onClick={onStartCapture}
                  className="mt-1 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium"
                >
                  Select Tab / Window
                </button>
              </div>
            )}
          </div>

          {sourceMode === 'simulated' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
              <div className="flex flex-col gap-1.5">
                <label className="text-xs text-slate-400">Board theme test</label>
                <div className="grid grid-cols-2 gap-2">
                  {Object.values(BOARD_THEMES).map((theme) => (
                    <button
                      key={theme.id}
                      type="button"
                      onClick={() => onChangeSimTheme(theme.id)}
                      className={`px-3 py-2 rounded-lg text-xs font-medium border text-left flex items-center gap-2 transition-colors ${
                        simTheme === theme.id
                          ? 'bg-slate-800 border-blue-500 text-white'
                          : 'bg-slate-900/70 border-slate-800 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      <span
                        className="w-3.5 h-3.5 rounded-sm border border-slate-600 shrink-0"
                        style={{ backgroundColor: theme.dark }}
                      />
                      <span className="truncate">{theme.label}</span>
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex flex-col gap-1.5">
                <label className="text-xs text-slate-400">Practice board position</label>
                <select
                  value={simPresetId}
                  onChange={(e) => onChangeSimPreset(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-800 text-xs text-slate-100 focus:outline-none focus:border-blue-500"
                >
                  {STUDY_PRESETS.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.title}
                    </option>
                  ))}
                </select>
                <div className="flex items-center justify-between mt-1">
                  <span className="text-xs text-slate-400">Perspective</span>
                  <button
                    type="button"
                    onClick={onToggleOrientation}
                    className="text-xs text-blue-400 hover:text-blue-300 font-medium"
                  >
                    {orientation === 'white' ? 'White at bottom' : 'Black at bottom'}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Right Column: Next Steps After Screening + Recognition Readout */}
        <div className="xl:col-span-5 flex flex-col gap-6">
          <div className="glass-surface rounded-2xl p-5 flex flex-col gap-4">
            <div className="flex items-center justify-between border-b border-slate-800/80 pb-3">
              <div>
                <h3 className="text-sm font-semibold text-white">
                  Recommended Next Steps
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Suggested legal moves &amp; follow-up lines from the verified board
                </p>
              </div>
              <span className="font-mono tabular-nums text-base font-semibold text-blue-300">
                {analysis ? formatEvalScore(analysis.bestScoreCp, analysis.mateIn) : '0.00'}
              </span>
            </div>

            <div className="flex flex-col gap-2">
              {analysis && analysis.candidates.length > 0 ? (
                analysis.candidates.slice(0, 3).map((cand) => (
                  <div
                    key={cand.uci}
                    className="p-3.5 rounded-xl bg-slate-900/75 border border-slate-800 flex flex-col gap-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-mono text-slate-500">
                          Step {cand.rank}
                        </span>
                        <span className="font-mono text-sm font-semibold text-white">
                          {cand.san}
                        </span>
                        <span className="font-mono text-xs text-blue-300 flex items-center gap-1">
                          {cand.from}
                          <ArrowRight className="w-3 h-3" />
                          {cand.to}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => onApplyCandidate(cand)}
                        className="text-xs font-medium text-blue-400 hover:text-blue-300 whitespace-nowrap"
                      >
                        Play line
                      </button>
                    </div>
                    <p className="text-xs text-slate-400">
                      {buildStepExplanation(cand)} · Next line:{' '}
                      <span className="font-mono text-slate-300">
                        {cand.pvLine.slice(0, 4).join(' ')}
                      </span>
                    </p>
                  </div>
                ))
              ) : (
                <p className="text-xs text-slate-500 py-3">
                  Capture or verify a board position to generate next-step suggestions.
                </p>
              )}
            </div>

            <div className="rounded-lg p-3 bg-slate-900/80 border border-slate-800 text-[11px] text-slate-400 leading-relaxed">
              Use live move suggestions only for solo practice, coaching with your cousin&apos;s agreement, or post-game review after the match ends.
            </div>
          </div>

          <div className="glass-surface rounded-2xl p-5 flex flex-col gap-4">
            <div className="flex items-center gap-2 border-b border-slate-800/80 pb-3">
              <ScanLine className="w-4 h-4 text-blue-400" />
              <h3 className="text-sm font-semibold text-white">Recognition Diagnostics</h3>
            </div>

            <div className="grid grid-cols-2 gap-4 text-xs">
              <div>
                <div className="text-slate-400">Grid status</div>
                <div
                  className={`text-sm font-semibold mt-0.5 ${
                    vision?.boardFound ? 'text-emerald-400' : 'text-amber-400'
                  }`}
                >
                  {vision?.boardFound ? 'Detected' : 'Needs Review'}
                </div>
              </div>
              <div>
                <div className="text-slate-400">Confidence</div>
                <div className="font-mono tabular-nums text-sm font-semibold text-white mt-0.5">
                  {vision ? `${vision.overallConfidence}%` : '—'}
                </div>
              </div>
              <div>
                <div className="text-slate-400">Occupied squares</div>
                <div className="font-mono tabular-nums text-sm font-semibold text-white mt-0.5">
                  {vision ? `${vision.occupiedCount} / 64` : '—'}
                </div>
              </div>
              <div>
                <div className="text-slate-400">Uncertain squares</div>
                <div
                  className={`font-mono tabular-nums text-sm font-semibold mt-0.5 ${
                    (vision?.uncertainSquares.length ?? 0) > 0
                      ? 'text-amber-400'
                      : 'text-emerald-400'
                  }`}
                >
                  {vision?.uncertainSquares.length ?? 0}
                </div>
              </div>
            </div>

            {vision && vision.uncertainSquares.length > 0 && (
              <div className="rounded-lg p-3 bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200">
                Review on board editor:{' '}
                <span className="font-mono">
                  {vision.uncertainSquares.slice(0, 10).join(', ')}
                  {vision.uncertainSquares.length > 10 ? '…' : ''}
                </span>
              </div>
            )}

            <button
              type="button"
              disabled={!vision}
              onClick={() => {
                if (!vision) return;
                onSendToMirroring(
                  vision.suggestedFen,
                  sourceMode === 'simulated' ? activePreset.title : 'Captured Board Position',
                  vision.uncertainSquares
                );
                onOpenFloatingMirror();
              }}
              className="w-full py-2.5 px-4 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-sm font-medium flex items-center justify-center gap-2 transition-colors"
            >
              Open Floating Mirror &amp; Highlights
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
