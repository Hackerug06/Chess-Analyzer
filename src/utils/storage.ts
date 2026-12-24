import { AppSettings, DEFAULT_SETTINGS, SavedPosition } from '../types/chess';

const SETTINGS_KEY = 'smartchess_settings_v1';
const POSITIONS_KEY = 'smartchess_saved_positions_v1';

const SEED_POSITIONS: SavedPosition[] = [
  {
    id: 'seed-1',
    title: 'Italian Game — Center Tension',
    fen: 'r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/2NP1N2/PPP2PPP/R1BQK2R w KQkq - 4 5',
    opening: 'Italian Game: Giuoco Pianissimo (C54)',
    evalLabel: '+0.32',
    scoreCp: 32,
    bestMove: 'O-O',
    depth: 4,
    source: 'Preset',
    createdAt: Date.now() - 1000 * 60 * 95,
  },
  {
    id: 'seed-2',
    title: 'Tactical Fork Motif',
    fen: 'r1bqk2r/pppp1ppp/2n5/2b1p2Q/2B1n3/5N2/PPPP1PPP/RNB1K2R w KQkq - 0 5',
    opening: 'Tactical Middlegame Study',
    evalLabel: '#1',
    scoreCp: 9900,
    bestMove: 'Qxf7#',
    depth: 4,
    source: 'Preset',
    createdAt: Date.now() - 1000 * 60 * 240,
  },
  {
    id: 'seed-3',
    title: 'London System Setup',
    fen: 'r1bqk2r/pp2bppp/2n1pn2/2pp4/3P1B2/2N1PN2/PPP2PPP/R2QKB1R w KQkq - 4 7',
    opening: 'London System (D02)',
    evalLabel: '+0.24',
    scoreCp: 24,
    bestMove: 'Bd3',
    depth: 3,
    source: 'Preset',
    createdAt: Date.now() - 1000 * 60 * 600,
  },
];

export function loadSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(settings: AppSettings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadSavedPositions(): SavedPosition[] {
  try {
    const raw = localStorage.getItem(POSITIONS_KEY);
    if (!raw) return SEED_POSITIONS;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : SEED_POSITIONS;
  } catch {
    return SEED_POSITIONS;
  }
}

export function persistSavedPositions(positions: SavedPosition[]): void {
  try {
    localStorage.setItem(POSITIONS_KEY, JSON.stringify(positions));
  } catch {
    // Ignore storage quota errors
  }
}

export function resetAllLocalData(): { settings: AppSettings; positions: SavedPosition[] } {
  try {
    localStorage.removeItem(SETTINGS_KEY);
    localStorage.removeItem(POSITIONS_KEY);
  } catch {
    // Ignore
  }
  return { settings: DEFAULT_SETTINGS, positions: SEED_POSITIONS };
}
