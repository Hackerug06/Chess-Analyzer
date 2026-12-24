import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import {
  Activity,
  Crown,
  LayoutDashboard,
  Menu,
  MonitorPlay,
  PanelTopOpen,
  Settings,
  X,
} from 'lucide-react';
import {
  AppSettings,
  BoardThemeId,
  CandidateMove,
  EngineAnalysisResult,
  NavSection,
  SavedPosition,
  VisionDetectionResult,
} from './types/chess';
import { analyzePosition, formatEvalScore } from './engine/chessEngine';
import { STUDY_PRESETS } from './engine/openings';
import {
  loadSavedPositions,
  loadSettings,
  persistSavedPositions,
  resetAllLocalData,
  saveSettings,
} from './utils/storage';
import {
  WorkflowConfig,
  downloadAndroidProjectZip,
} from './utils/androidProjectGenerator';
import { FloatingAnalysisPanel } from './components/FloatingAnalysisPanel';
import { DashboardView } from './views/DashboardView';
import { ScreenMirroringView } from './views/ScreenMirroringView';
import { ChessAnalyzerView } from './views/ChessAnalyzerView';
import { SettingsView } from './views/SettingsView';

const NAV_ITEMS: { id: NavSection; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'mirroring', label: 'Screen Mirroring', icon: MonitorPlay },
  { id: 'analyzer', label: 'Chess Analyzer', icon: Crown },
  { id: 'settings', label: 'Settings', icon: Settings },
];

const INITIAL_FEN = 'r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/2NP1N2/PPP2PPP/R1BQK2R w KQkq - 4 5';

export default function App() {
  const [section, setSection] = useState<NavSection>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());
  const [savedPositions, setSavedPositions] = useState<SavedPosition[]>(() =>
    loadSavedPositions()
  );

  const [fen, setFen] = useState<string>(INITIAL_FEN);
  const [positionTitle, setPositionTitle] = useState<string>('Italian Game — Center Tension');
  const [historyFens, setHistoryFens] = useState<string[]>([]);
  const [historySans, setHistorySans] = useState<string[]>([]);
  const [lastMove, setLastMove] = useState<{ from: string; to: string } | null>(null);
  const [selectedSquare, setSelectedSquare] = useState<string | null>(null);
  const [hoveredCandidate, setHoveredCandidate] = useState<CandidateMove | null>(null);

  const [analysis, setAnalysis] = useState<EngineAnalysisResult | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [vision, setVision] = useState<VisionDetectionResult | null>(null);
  const [uncertainSquares, setUncertainSquares] = useState<string[]>([]);
  const [floatingOpen, setFloatingOpen] = useState<boolean>(false);

  // Shared Screen Mirroring state (powers both ScreenMirroringView and Floating Screen Mirror)
  const [sourceMode, setSourceMode] = useState<'simulated' | 'display' | 'upload'>('simulated');
  const [mediaStream, setMediaStream] = useState<MediaStream | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [uploadedImg, setUploadedImg] = useState<HTMLImageElement | null>(null);
  const [mirrorPaused, setMirrorPaused] = useState(false);
  const [rotation, setRotation] = useState(0);
  const [orientation, setOrientation] = useState<'white' | 'black'>('white');
  const [simTheme, setSimTheme] = useState<BoardThemeId>(settings.boardTheme);
  const [simPresetId, setSimPresetId] = useState(STUDY_PRESETS[0].id);
  const [showOverlay, setShowOverlay] = useState(true);
  const [captureError, setCaptureError] = useState<string | null>(null);

  const stopLiveStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setMediaStream(null);
    setMirrorPaused(false);
  }, []);

  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  const startDisplayCapture = useCallback(async () => {
    setCaptureError(null);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) {
      setCaptureError(
        'Screen capture is not supported in this browser context. Use Screenshot Upload or Test Feed instead.'
      );
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: { ideal: 10, max: 15 } },
        audio: false,
      });
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
      streamRef.current = stream;
      setMediaStream(stream);
      setSourceMode('display');
      setMirrorPaused(false);
      setFloatingOpen(true);
      stream.getVideoTracks()[0]?.addEventListener('ended', () => {
        streamRef.current = null;
        setMediaStream(null);
        setMirrorPaused(false);
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Permission denied';
      setCaptureError(
        `Capture could not start (${msg}). Some embedded iframes restrict getDisplayMedia — use Screenshot Upload or Test Feed to preview board detection.`
      );
    }
  }, []);

  const handleUploadFile = useCallback(
    (file: File) => {
      setCaptureError(null);
      stopLiveStream();
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        setUploadedImg(img);
        setSourceMode('upload');
        URL.revokeObjectURL(url);
      };
      img.src = url;
    },
    [stopLiveStream]
  );

  // Persist settings
  const updateSettings = useCallback((patch: Partial<AppSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      saveSettings(next);
      return next;
    });
  }, []);

  // Run local chess engine asynchronously so UI paints cleanly
  useEffect(() => {
    if (!settings.autoAnalyze && analysis?.fen === fen) return;
    let cancelled = false;
    setIsAnalyzing(true);

    const timer = window.setTimeout(() => {
      try {
        const res = analyzePosition(fen, {
          depth: settings.engineDepth,
          thinkingTimeMs: settings.thinkingTimeMs,
          multiPv: settings.multiPv,
        });
        if (!cancelled) {
          setAnalysis(res);
          setIsAnalyzing(false);
        }
      } catch {
        if (!cancelled) setIsAnalyzing(false);
      }
    }, 30);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [fen, settings.engineDepth, settings.thinkingTimeMs, settings.multiPv, settings.autoAnalyze]);

  const handleLoadFen = useCallback((nextFen: string, title?: string) => {
    try {
      const g = new Chess(nextFen);
      setFen(g.fen());
      if (title) setPositionTitle(title);
      setHistoryFens([]);
      setHistorySans([]);
      setLastMove(null);
      setSelectedSquare(null);
      setHoveredCandidate(null);
    } catch {
      // Ignore malformed FEN
    }
  }, []);

  const handleMovePlayed = useCallback(
    (from: string, to: string, promotion?: string) => {
      try {
        const g = new Chess(fen);
        const moved = g.move({ from, to, promotion });
        if (!moved) return;
        setHistoryFens((prev) => [...prev, fen]);
        setHistorySans((prev) => [...prev, moved.san]);
        setLastMove({ from: moved.from, to: moved.to });
        setFen(g.fen());
        setHoveredCandidate(null);
      } catch {
        // Illegal move safely ignored
      }
    },
    [fen]
  );

  const handleUndo = useCallback(() => {
    if (historyFens.length === 0) return;
    const prevFen = historyFens[historyFens.length - 1];
    setHistoryFens((h) => h.slice(0, -1));
    setHistorySans((h) => h.slice(0, -1));
    setFen(prevFen);
    setLastMove(null);
    setSelectedSquare(null);
    setHoveredCandidate(null);
  }, [historyFens]);

  const handleReset = useCallback(() => {
    const start = new Chess().fen();
    setFen(start);
    setPositionTitle('Starting Position');
    setHistoryFens([]);
    setHistorySans([]);
    setLastMove(null);
    setSelectedSquare(null);
    setHoveredCandidate(null);
    setUncertainSquares([]);
  }, []);

  const handleSavePosition = useCallback(
    (title: string) => {
      if (!analysis) return;
      const entry: SavedPosition = {
        id: `pos-${Date.now()}`,
        title: title || positionTitle,
        fen,
        opening: analysis.opening ?? analysis.statusText,
        evalLabel: formatEvalScore(analysis.bestScoreCp, analysis.mateIn),
        scoreCp: analysis.bestScoreCp,
        bestMove: analysis.candidates[0]?.san ?? '—',
        depth: analysis.depth,
        source: uncertainSquares.length > 0 ? 'Screen Mirror' : 'Analyzer',
        createdAt: Date.now(),
      };
      setSavedPositions((prev) => {
        const next = [entry, ...prev].slice(0, 30);
        persistSavedPositions(next);
        return next;
      });
    },
    [analysis, fen, positionTitle, uncertainSquares.length]
  );

  const handleDeletePosition = useCallback((id: string) => {
    setSavedPositions((prev) => {
      const next = prev.filter((p) => p.id !== id);
      persistSavedPositions(next);
      return next;
    });
  }, []);

  const handleSendToAnalyzer = useCallback(
    (detectedFen: string, title: string, flagged: string[]) => {
      handleLoadFen(detectedFen, title);
      setUncertainSquares(flagged);
      setSection('analyzer');
    },
    [handleLoadFen]
  );

  const handleResetAllData = useCallback(() => {
    const reset = resetAllLocalData();
    setSettings(reset.settings);
    setSavedPositions(reset.positions);
  }, []);

  const handleDownloadAndroid = useCallback((workflowConfig?: WorkflowConfig) => {
    void downloadAndroidProjectZip(workflowConfig);
  }, []);

  const activeNav = NAV_ITEMS.find((i) => i.id === section) ?? NAV_ITEMS[0];

  return (
    <div className="min-h-screen flex bg-[#060913] text-slate-200">
      {/* Desktop Sidebar */}
      <aside className="hidden md:flex flex-col w-60 shrink-0 border-r border-slate-800/80 bg-[#080d1a]/95 sticky top-0 h-screen">
        <div className="h-16 px-6 flex items-center gap-2.5 border-b border-slate-800/70">
          <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-blue-500 to-violet-600 flex items-center justify-center shrink-0">
            <Crown className="w-4 h-4 text-white" />
          </div>
          <span className="text-base font-bold tracking-tight text-white whitespace-nowrap">
            SmartChess AI
          </span>
        </div>

        <nav className="flex-1 px-3 py-5 flex flex-col gap-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSection(item.id)}
                className={`w-full px-3.5 py-2.5 rounded-lg flex items-center gap-3 text-sm font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-blue-600/18 text-white border border-blue-500/35'
                    : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/50 border border-transparent'
                }`}
              >
                <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-blue-400' : 'text-slate-400'}`} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-800/70 text-xs text-slate-500 flex flex-col gap-1">
          <div className="flex items-center gap-1.5 text-slate-300 font-medium">
            <Activity className="w-3.5 h-3.5 text-blue-400" />
            <span>Local Engine Ready</span>
          </div>
          <span className="font-mono tabular-nums text-[11px]">
            Depth {settings.engineDepth} · Top {settings.multiPv} lines
          </span>
        </div>
      </aside>

      {/* Mobile Navigation Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 md:hidden flex">
          <div
            className="fixed inset-0 bg-black/70"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-10 w-64 bg-[#080d1a] border-r border-slate-800 h-full flex flex-col">
            <div className="h-16 px-5 flex items-center justify-between border-b border-slate-800">
              <span className="text-base font-bold text-white">SmartChess AI</span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="p-1.5 text-slate-400 hover:text-white"
                aria-label="Close navigation"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="p-3 flex flex-col gap-1">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = section === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setSection(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full px-3.5 py-2.5 rounded-lg flex items-center gap-3 text-sm font-medium ${
                      active
                        ? 'bg-blue-600/20 text-white'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </aside>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-16 px-4 sm:px-8 border-b border-slate-800/80 bg-[#060913]/85 backdrop-blur-md sticky top-0 z-30 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="md:hidden p-2 rounded-lg text-slate-300 hover:bg-slate-800"
              aria-label="Open navigation menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="text-sm text-slate-400 truncate">
              <span className="hidden sm:inline">SmartChess AI</span>
              <span className="hidden sm:inline mx-2 text-slate-600">/</span>
              <span className="text-slate-100 font-semibold">{activeNav.label}</span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setFloatingOpen((v) => !v)}
            className={`px-3.5 py-2 rounded-lg text-xs font-medium flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 border ${
              floatingOpen
                ? 'bg-blue-600 text-white border-blue-500'
                : 'bg-slate-900 hover:bg-slate-800 text-slate-100 border-slate-700'
            }`}
          >
            <PanelTopOpen className="w-3.5 h-3.5" />
            <span>{floatingOpen ? 'Hide Mirror Window' : 'Floating Mirror'}</span>
          </button>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">
          {section === 'dashboard' && (
            <DashboardView
              fen={fen}
              analysis={analysis}
              vision={vision}
              settings={settings}
              savedPositions={savedPositions}
              onNavigate={setSection}
              onLoadFen={handleLoadFen}
              onDeletePosition={handleDeletePosition}
              onToggleFloating={() => setFloatingOpen((v) => !v)}
              onDownloadAndroid={handleDownloadAndroid}
            />
          )}

          {section === 'mirroring' && (
            <ScreenMirroringView
              settings={settings}
              vision={vision}
              analysis={analysis}
              sourceMode={sourceMode}
              mediaStream={mediaStream}
              uploadedImg={uploadedImg}
              paused={mirrorPaused}
              rotation={rotation}
              orientation={orientation}
              simTheme={simTheme}
              simPresetId={simPresetId}
              showOverlay={showOverlay}
              captureError={captureError}
              onChangeSourceMode={(mode) => {
                if (mode !== 'display') stopLiveStream();
                setSourceMode(mode);
              }}
              onStartCapture={() => {
                void startDisplayCapture();
              }}
              onStopCapture={stopLiveStream}
              onTogglePause={() => setMirrorPaused((p) => !p)}
              onRotate={() => setRotation((r) => (r + 90) % 360)}
              onToggleOrientation={() =>
                setOrientation((o) => (o === 'white' ? 'black' : 'white'))
              }
              onChangeSimTheme={setSimTheme}
              onChangeSimPreset={setSimPresetId}
              onToggleOverlay={() => setShowOverlay((v) => !v)}
              onUploadFile={handleUploadFile}
              onVisionUpdate={setVision}
              onOpenFloatingMirror={() => setFloatingOpen(true)}
              onSendToAnalyzer={handleSendToAnalyzer}
              onApplyCandidate={(cand) => {
                handleMovePlayed(cand.from, cand.to, cand.promotion);
                setSection('analyzer');
              }}
            />
          )}

          {section === 'analyzer' && (
            <ChessAnalyzerView
              fen={fen}
              historySans={historySans}
              lastMove={lastMove}
              analysis={analysis}
              isAnalyzing={isAnalyzing}
              vision={vision}
              settings={settings}
              uncertainSquares={uncertainSquares}
              onMovePlayed={handleMovePlayed}
              onUndo={handleUndo}
              onReset={handleReset}
              onSetFen={(next) => {
                handleLoadFen(next, 'Edited Position');
              }}
              onSavePosition={handleSavePosition}
              onClearUncertain={() => setUncertainSquares([])}
              selectedSquare={selectedSquare}
              onSelectSquare={setSelectedSquare}
              hoveredCandidate={hoveredCandidate}
              onHoverCandidate={setHoveredCandidate}
            />
          )}

          {section === 'settings' && (
            <SettingsView
              settings={settings}
              onUpdateSettings={updateSettings}
              onDownloadAndroid={handleDownloadAndroid}
              onResetAllData={handleResetAllData}
            />
          )}
        </main>
      </div>

      {/* Persistent Movable & Resizable Floating Screen Mirroring Window */}
      <FloatingAnalysisPanel
        visible={floatingOpen}
        opacity={settings.floatingOpacity}
        fen={fen}
        themeId={settings.boardTheme}
        analysis={analysis}
        vision={vision}
        mediaStream={mediaStream}
        sourceMode={sourceMode}
        uploadedImg={uploadedImg}
        paused={mirrorPaused}
        rotation={rotation}
        showOverlay={showOverlay}
        onStartCapture={() => {
          void startDisplayCapture();
        }}
        onStopCapture={stopLiveStream}
        onTogglePause={() => setMirrorPaused((p) => !p)}
        onRotate={() => setRotation((r) => (r + 90) % 360)}
        onToggleOverlay={() => setShowOverlay((v) => !v)}
        onSelectCandidate={(cand) => {
          handleMovePlayed(cand.from, cand.to, cand.promotion);
          setSelectedSquare(null);
        }}
        onOpenMirroring={() => setSection('mirroring')}
        onClose={() => setFloatingOpen(false)}
      />
    </div>
  );
}
