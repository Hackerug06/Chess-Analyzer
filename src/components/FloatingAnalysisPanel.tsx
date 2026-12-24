import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Maximize2,
  Minimize2,
  MonitorPlay,
  Move,
  Pause,
  Play,
  RotateCw,
  ScanLine,
  Square,
  X,
} from 'lucide-react';
import {
  BoardThemeId,
  CandidateMove,
  EngineAnalysisResult,
  VisionDetectionResult,
} from '../types/chess';
import { formatEvalScore } from '../engine/chessEngine';
import { renderSimulatedScreenFrame } from '../cv/boardVision';

interface FloatingMirrorPanelProps {
  visible: boolean;
  opacity: number;
  fen: string;
  themeId: BoardThemeId;
  analysis: EngineAnalysisResult | null;
  vision: VisionDetectionResult | null;
  mediaStream: MediaStream | null;
  sourceMode: 'simulated' | 'display' | 'upload';
  uploadedImg: HTMLImageElement | null;
  paused: boolean;
  rotation: number;
  showOverlay: boolean;
  onStartCapture: () => void;
  onStopCapture: () => void;
  onTogglePause: () => void;
  onRotate: () => void;
  onToggleOverlay: () => void;
  onSelectCandidate: (cand: CandidateMove) => void;
  onOpenMirroring: () => void;
  onClose: () => void;
}

function summarizeMoveReason(cand: CandidateMove): string {
  if (cand.tags.includes('Checkmate')) return 'Delivers checkmate immediately';
  if (cand.tags.includes('Check') && cand.tags.includes('Capture')) return 'Capture with check';
  if (cand.tags.includes('Check')) return 'Forces opponent king to respond';
  if (cand.tags.includes('Promotion')) return 'Promotes pawn for major advantage';
  if (cand.tags.includes('Castling')) return 'Secures king and activates rook';
  if (cand.tags.includes('Capture')) return 'Wins or trades material cleanly';
  if (cand.tags.includes('Center')) return 'Strengthens central square control';
  if (cand.tags.includes('Strong Tactic')) return 'Creates a decisive tactical threat';
  return 'Improves piece coordination';
}

/**
 * Movable and resizable floating screen-mirroring window with live capture preview,
 * board detection grid overlay, and step-by-step suggested moves for practice/review.
 */
export const FloatingAnalysisPanel: React.FC<FloatingMirrorPanelProps> = ({
  visible,
  opacity,
  fen,
  themeId,
  analysis,
  vision,
  mediaStream,
  sourceMode,
  uploadedImg,
  paused,
  rotation,
  showOverlay,
  onStartCapture,
  onStopCapture,
  onTogglePause,
  onRotate,
  onToggleOverlay,
  onSelectCandidate,
  onOpenMirroring,
  onClose,
}) => {
  const [pos, setPos] = useState({ x: 24, y: 80 });
  const [size, setSize] = useState({ w: 360, h: 520 });
  const [minimized, setMinimized] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const dragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null);
  const resizeRef = useRef<{ startX: number; startY: number; origW: number; origH: number } | null>(null);

  // Attach live screen capture stream to floating video element
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    if (mediaStream) {
      video.srcObject = mediaStream;
      void video.play().catch(() => {});
    } else {
      video.srcObject = null;
    }
  }, [mediaStream, visible, minimized]);

  // Draw mirrored feed (live stream, uploaded frame, or simulated practice feed) into floating canvas
  useEffect(() => {
    if (!visible || minimized) return;
    let rafId = 0;

    const drawGrid = (ctx: CanvasRenderingContext2D, w: number, h: number) => {
      if (!showOverlay || !vision?.bounds) return;
      const sx = w / 800;
      const sy = h / 600;
      const x = vision.bounds.x * sx;
      const y = vision.bounds.y * sy;
      const bw = vision.bounds.width * sx;
      const bh = vision.bounds.height * sy;
      ctx.save();
      ctx.strokeStyle = vision.boardFound ? '#3b82f6' : '#f59e0b';
      ctx.lineWidth = 2;
      ctx.strokeRect(x, y, bw, bh);
      const cellW = bw / 8;
      const cellH = bh / 8;
      ctx.strokeStyle = 'rgba(139, 92, 246, 0.5)';
      ctx.lineWidth = 1;
      for (let i = 1; i < 8; i++) {
        ctx.beginPath();
        ctx.moveTo(x + cellW * i, y);
        ctx.lineTo(x + cellW * i, y + bh);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(x, y + cellH * i);
        ctx.lineTo(x + bw, y + cellH * i);
        ctx.stroke();
      }
      if (analysis && analysis.candidates.length > 0) {
        const sqCenter = (sqName: string) => {
          const col = sqName.charCodeAt(0) - 97;
          const rank = parseInt(sqName[1], 10);
          const row = 8 - rank;
          return {
            x: x + (col + 0.5) * cellW,
            y: y + (row + 0.5) * cellH,
            sx: x + col * cellW,
            sy: y + row * cellH,
          };
        };
        for (const cand of analysis.candidates.slice(0, 2).reverse()) {
          const isPrimary = cand.rank === 1;
          const from = sqCenter(cand.from);
          const to = sqCenter(cand.to);
          ctx.fillStyle = isPrimary ? 'rgba(37, 99, 235, 0.34)' : 'rgba(139, 92, 246, 0.24)';
          ctx.fillRect(from.sx + 1, from.sy + 1, cellW - 2, cellH - 2);
          ctx.fillStyle = isPrimary ? 'rgba(16, 185, 129, 0.36)' : 'rgba(124, 58, 237, 0.26)';
          ctx.fillRect(to.sx + 1, to.sy + 1, cellW - 2, cellH - 2);
          const angle = Math.atan2(to.y - from.y, to.x - from.x);
          const headLen = cellW * 0.34;
          ctx.strokeStyle = isPrimary ? 'rgba(16, 185, 129, 0.92)' : 'rgba(139, 92, 246, 0.8)';
          ctx.lineWidth = isPrimary ? Math.max(3, cellW * 0.14) : Math.max(2, cellW * 0.09);
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(from.x, from.y);
          ctx.lineTo(to.x - Math.cos(angle) * (headLen * 0.45), to.y - Math.sin(angle) * (headLen * 0.45));
          ctx.stroke();
          ctx.fillStyle = ctx.strokeStyle;
          ctx.beginPath();
          ctx.moveTo(to.x, to.y);
          ctx.lineTo(to.x - headLen * Math.cos(angle - Math.PI / 6), to.y - headLen * Math.sin(angle - Math.PI / 6));
          ctx.lineTo(to.x - headLen * Math.cos(angle + Math.PI / 6), to.y - headLen * Math.sin(angle + Math.PI / 6));
          ctx.closePath();
          ctx.fill();
        }
      }
      ctx.restore();
    };

    const renderFrame = () => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      const w = canvas.width;
      const h = canvas.height;

      if (sourceMode === 'display' && mediaStream && videoRef.current && videoRef.current.readyState >= 2) {
        if (!paused) {
          ctx.save();
          ctx.clearRect(0, 0, w, h);
          ctx.fillStyle = '#060913';
          ctx.fillRect(0, 0, w, h);
          ctx.translate(w / 2, h / 2);
          ctx.rotate((rotation * Math.PI) / 180);
          const vw = videoRef.current.videoWidth || 1280;
          const vh = videoRef.current.videoHeight || 720;
          const scale = Math.min(w / vw, h / vh);
          ctx.drawImage(videoRef.current, (-vw * scale) / 2, (-vh * scale) / 2, vw * scale, vh * scale);
          ctx.restore();
          drawGrid(ctx, w, h);
        }
        rafId = window.requestAnimationFrame(renderFrame);
        return;
      }

      if (sourceMode === 'upload' && uploadedImg) {
        ctx.save();
        ctx.clearRect(0, 0, w, h);
        ctx.fillStyle = '#090f1d';
        ctx.fillRect(0, 0, w, h);
        ctx.translate(w / 2, h / 2);
        ctx.rotate((rotation * Math.PI) / 180);
        const scale = Math.min(w / uploadedImg.width, h / uploadedImg.height);
        ctx.drawImage(
          uploadedImg,
          (-uploadedImg.width * scale) / 2,
          (-uploadedImg.height * scale) / 2,
          uploadedImg.width * scale,
          uploadedImg.height * scale
        );
        ctx.restore();
        drawGrid(ctx, w, h);
        return;
      }

      renderSimulatedScreenFrame(canvas, fen, themeId, rotation);
      drawGrid(ctx, w, h);
    };

    renderFrame();
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [visible, minimized, sourceMode, mediaStream, uploadedImg, paused, rotation, showOverlay, vision, fen, themeId, analysis]);

  if (!visible) return null;

  const startDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button')) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = { startX: e.clientX, startY: e.clientY, origX: pos.x, origY: pos.y };
  };

  const onDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current) return;
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    const maxX = Math.max(8, window.innerWidth - size.w - 8);
    const maxY = Math.max(8, window.innerHeight - 60);
    setPos({
      x: Math.max(8, Math.min(maxX, dragRef.current.origX + dx)),
      y: Math.max(8, Math.min(maxY, dragRef.current.origY + dy)),
    });
  };

  const endDrag = () => {
    dragRef.current = null;
  };

  const startResize = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    resizeRef.current = { startX: e.clientX, startY: e.clientY, origW: size.w, origH: size.h };
  };

  const onResize = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!resizeRef.current) return;
    const dx = e.clientX - resizeRef.current.startX;
    const dy = e.clientY - resizeRef.current.startY;
    setSize({
      w: Math.max(296, Math.min(640, resizeRef.current.origW + dx)),
      h: Math.max(360, Math.min(760, resizeRef.current.origH + dy)),
    });
  };

  const endResize = () => {
    resizeRef.current = null;
  };

  const isLive = Boolean(mediaStream && sourceMode === 'display');

  return (
    <div
      style={{
        transform: `translate3d(${pos.x}px, ${pos.y}px, 0)`,
        width: minimized ? 280 : size.w,
        height: minimized ? 'auto' : size.h,
        opacity,
      }}
      className="fixed top-0 left-0 z-50 glass-panel rounded-xl flex flex-col overflow-hidden select-none"
      role="dialog"
      aria-label="Floating screen mirroring window"
    >
      {/* Drag Handle Header */}
      <div
        onPointerDown={startDrag}
        onPointerMove={onDrag}
        onPointerUp={endDrag}
        className="flex items-center justify-between gap-2 px-3 py-2.5 bg-slate-900/95 border-b border-slate-700/60 cursor-grab active:cursor-grabbing shrink-0"
      >
        <div className="flex items-center gap-2 min-w-0">
          <Move className="w-3.5 h-3.5 text-blue-400 shrink-0" />
          <span className="text-xs font-semibold text-slate-100 truncate">
            Floating Screen Mirror
          </span>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <span className="text-[11px] font-mono text-slate-400 mr-1">
            {isLive ? (paused ? 'Paused' : 'Live') : sourceMode === 'upload' ? 'Image' : 'Feed'}
          </span>
          <button
            type="button"
            onClick={() => setMinimized((m) => !m)}
            className="p-1 rounded text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
            aria-label={minimized ? 'Expand floating mirror' : 'Minimize floating mirror'}
          >
            {minimized ? <Maximize2 className="w-3.5 h-3.5" /> : <Minimize2 className="w-3.5 h-3.5" />}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
            aria-label="Close floating mirror"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {!minimized && (
        <div className="flex-1 overflow-y-auto subtle-scrollbar p-3 flex flex-col gap-3">
          {/* Live Mirrored Screen Canvas */}
          <div className="relative rounded-lg overflow-hidden bg-slate-950 border border-slate-800 aspect-[4/3] shrink-0">
            <canvas ref={canvasRef} width={480} height={360} className="w-full h-full object-contain" />
            <video ref={videoRef} muted playsInline className="hidden" />
          </div>

          {/* Quick Mirror Controls */}
          <div className="flex items-center gap-1.5 flex-wrap">
            {isLive ? (
              <button
                type="button"
                onClick={onStopCapture}
                className="flex-1 py-1.5 px-2.5 rounded-lg bg-rose-600/80 hover:bg-rose-500 text-white text-[11px] font-medium flex items-center justify-center gap-1 whitespace-nowrap"
              >
                <Square className="w-3 h-3" />
                Stop Mirror
              </button>
            ) : (
              <button
                type="button"
                onClick={onStartCapture}
                className="flex-1 py-1.5 px-2.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-[11px] font-medium flex items-center justify-center gap-1 whitespace-nowrap"
              >
                <MonitorPlay className="w-3 h-3" />
                Mirror Website
              </button>
            )}
            <button
              type="button"
              onClick={onTogglePause}
              className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200"
              aria-label={paused ? 'Resume mirroring' : 'Pause mirroring'}
              title={paused ? 'Resume' : 'Pause'}
            >
              {paused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
            </button>
            <button
              type="button"
              onClick={onRotate}
              className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200"
              aria-label="Rotate mirrored screen"
              title="Rotate 90°"
            >
              <RotateCw className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onToggleOverlay}
              className={`p-1.5 rounded-lg border transition-colors ${
                showOverlay
                  ? 'bg-violet-600/25 border-violet-500/50 text-violet-200'
                  : 'bg-slate-800 border-slate-700 text-slate-400'
              }`}
              aria-label="Toggle chessboard grid overlay"
              title="Toggle grid overlay"
            >
              <ScanLine className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="flex items-center justify-between text-[11px] text-slate-400 border-b border-slate-800 pb-2">
            <span>
              {vision?.boardFound
                ? `Board detected · ${vision.overallConfidence}%`
                : 'Align board in mirror frame'}
            </span>
            <span className="font-mono tabular-nums text-slate-300">
              {analysis ? formatEvalScore(analysis.bestScoreCp, analysis.mateIn) : '0.00'}
            </span>
          </div>

          {/* Step-by-Step Next Moves */}
          <div className="flex flex-col gap-1.5">
            <div className="text-[11px] font-medium text-slate-300">
              Next steps to consider (practice / review)
            </div>
            {analysis && analysis.candidates.length > 0 ? (
              analysis.candidates.slice(0, 3).map((cand) => (
                <button
                  key={cand.uci}
                  type="button"
                  onClick={() => onSelectCandidate(cand)}
                  className="w-full text-left px-2.5 py-2 rounded-lg bg-slate-800/75 hover:bg-blue-600/20 border border-slate-700/60 hover:border-blue-500/50 transition-colors flex flex-col gap-0.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-white flex items-center gap-1.5">
                      <span className="font-mono text-slate-400">{cand.rank}.</span>
                      <span className="font-mono font-semibold">{cand.san}</span>
                      <span className="font-mono text-[11px] text-blue-300 flex items-center gap-0.5">
                        {cand.from}
                        <ArrowRight className="w-2.5 h-2.5" />
                        {cand.to}
                      </span>
                    </span>
                    <span className="font-mono tabular-nums text-[11px] font-semibold text-emerald-400">
                      {formatEvalScore(cand.scoreCp, cand.mateIn)}
                    </span>
                  </div>
                  <div className="text-[10px] text-slate-400 pl-4">
                    {summarizeMoveReason(cand)}
                  </div>
                </button>
              ))
            ) : (
              <div className="text-xs text-slate-500 py-2">
                Load or verify a position to see suggested next moves.
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={onOpenMirroring}
            className="mt-auto w-full py-2 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 text-xs font-medium transition-colors"
          >
            Expand Screen Mirroring
          </button>
        </div>
      )}

      {/* Resize handle */}
      {!minimized && (
        <button
          type="button"
          onPointerDown={startResize}
          onPointerMove={onResize}
          onPointerUp={endResize}
          aria-label="Resize floating mirror window"
          className="absolute bottom-0 right-0 w-4 h-4 cursor-nwse-resize flex items-end justify-end p-0.5 text-slate-500 hover:text-blue-400"
        >
          <svg viewBox="0 0 12 12" className="w-2.5 h-2.5">
            <path d="M10 2L2 10M10 6L6 10" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
        </button>
      )}
    </div>
  );
};
