export type NavSection =
  | 'dashboard'
  | 'mirroring'
  | 'analyzer'
  | 'settings';

export type BoardThemeId = 'emerald' | 'ocean' | 'walnut' | 'slate';

export interface BoardTheme {
  id: BoardThemeId;
  label: string;
  light: string;
  dark: string;
  highlightLight: string;
  highlightDark: string;
  coordLight: string;
  coordDark: string;
}

export const BOARD_THEMES: Record<BoardThemeId, BoardTheme> = {
  emerald: {
    id: 'emerald',
    label: 'Classic Green',
    light: '#dce5d4',
    dark: '#5b8266',
    highlightLight: '#d8e38a',
    highlightDark: '#8ab15b',
    coordLight: '#496a53',
    coordDark: '#dce5d4',
  },
  ocean: {
    id: 'ocean',
    label: 'Ocean Blue',
    light: '#d8e4f0',
    dark: '#4d7399',
    highlightLight: '#a9d3ff',
    highlightDark: '#3f84c9',
    coordLight: '#3c5d7f',
    coordDark: '#d8e4f0',
  },
  walnut: {
    id: 'walnut',
    label: 'Walnut Wood',
    light: '#e6d3b3',
    dark: '#966844',
    highlightLight: '#f0dc82',
    highlightDark: '#c69e49',
    coordLight: '#734f31',
    coordDark: '#e6d3b3',
  },
  slate: {
    id: 'slate',
    label: 'Charcoal Slate',
    light: '#cbd5e1',
    dark: '#475569',
    highlightLight: '#93c5fd',
    highlightDark: '#3b82f6',
    coordLight: '#334155',
    coordDark: '#e2e8f0',
  },
};

export interface CandidateMove {
  rank: number;
  from: string;
  to: string;
  san: string;
  uci: string;
  promotion?: string;
  scoreCp: number;
  mateIn: number | null;
  pvLine: string[];
  tags: string[];
  confidence: number;
}

export interface PositionBreakdown {
  materialWhite: number;
  materialBlack: number;
  materialBalance: number;
  pieceCounts: {
    w: Record<'p' | 'n' | 'b' | 'r' | 'q', number>;
    b: Record<'p' | 'n' | 'b' | 'r' | 'q', number>;
  };
  mobilityScore: number;
  centerControl: number;
  kingSafety: number;
  pawnStructure: number;
  phase: 'Opening' | 'Middlegame' | 'Endgame';
  phaseProgress: number;
}

export interface EngineAnalysisResult {
  fen: string;
  depth: number;
  nodes: number;
  elapsedMs: number;
  turn: 'w' | 'b';
  bestScoreCp: number;
  mateIn: number | null;
  candidates: CandidateMove[];
  opening: string | null;
  statusText: string;
  isCheck: boolean;
  isCheckmate: boolean;
  isStalemate: boolean;
  isDraw: boolean;
  breakdown: PositionBreakdown;
}

export interface DetectedSquare {
  square: string;
  row: number;
  col: number;
  isOccupied: boolean;
  color: 'w' | 'b' | null;
  pieceHint: string | null;
  confidence: number;
  uncertain: boolean;
  meanLuma: number;
  edgeDensity: number;
}

export interface VisionDetectionResult {
  boardFound: boolean;
  bounds: { x: number; y: number; width: number; height: number } | null;
  orientation: 'white' | 'black';
  themeGuess: string;
  lightRgb: [number, number, number];
  darkRgb: [number, number, number];
  overallConfidence: number;
  occupiedCount: number;
  uncertainSquares: string[];
  squares: DetectedSquare[];
  frameHash: string;
  changedSinceLast: boolean;
  suggestedFen: string;
  usedPresetFen: boolean;
  notes: string[];
  processingMs: number;
}

export interface SavedPosition {
  id: string;
  title: string;
  fen: string;
  opening: string;
  evalLabel: string;
  scoreCp: number;
  bestMove: string;
  depth: number;
  source: 'Analyzer' | 'Screen Mirror' | 'Preset' | 'Manual Edit';
  createdAt: number;
}

export interface AppSettings {
  engineDepth: number;
  thinkingTimeMs: number;
  multiPv: number;
  boardTheme: BoardThemeId;
  showArrows: boolean;
  showCoordinates: boolean;
  autoAnalyze: boolean;
  frameChangeThreshold: number;
  floatingOpacity: number;
  floatingEnabled: boolean;
}

export const DEFAULT_SETTINGS: AppSettings = {
  engineDepth: 3,
  thinkingTimeMs: 1200,
  multiPv: 3,
  boardTheme: 'ocean',
  showArrows: true,
  showCoordinates: true,
  autoAnalyze: true,
  frameChangeThreshold: 12,
  floatingOpacity: 0.94,
  floatingEnabled: false,
};
