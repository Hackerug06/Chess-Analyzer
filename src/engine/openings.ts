export interface StudyPreset {
  id: string;
  title: string;
  category: 'Opening' | 'Tactic' | 'Endgame' | 'Middlegame';
  opening: string;
  fen: string;
  description: string;
  themeHint?: 'emerald' | 'ocean' | 'walnut' | 'slate';
}

export const OPENING_BOOK: Record<string, string> = {
  'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR': 'Starting Position',
  'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR': "King's Pawn Game (B00)",
  'rnbqkbnr/pppppppp/8/8/3P4/8/PPP1PPPP/RNBQKBNR': "Queen's Pawn Game (D00)",
  'rnbqkbnr/pppppppp/8/8/2P5/8/PP1PPPPP/RNBQKBNR': 'English Opening (A10)',
  'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR': 'Open Game (C20)',
  'rnbqkbnr/pp1ppppp/8/2p5/4P3/8/PPPP1PPP/RNBQKBNR': 'Sicilian Defense (B20)',
  'rnbqkbnr/pppp1ppp/4p3/8/4P3/8/PPPP1PPP/RNBQKBNR': 'French Defense (C00)',
  'rnbqkbnr/pp1ppppp/2p5/8/4P3/8/PPPP1PPP/RNBQKBNR': 'Caro-Kann Defense (B10)',
  'rnbqkbnr/ppp1pppp/8/3p4/4P3/8/PPPP1PPP/RNBQKBNR': 'Scandinavian Defense (B01)',
  'rnbqkb1r/pppppppp/5n2/8/3P4/8/PPP1PPPP/RNBQKBNR': 'Indian Defense (A45)',
  'rnbqkbnr/ppp1pppp/8/3p4/2PP4/8/PP2PPPP/RNBQKBNR': "Queen's Gambit (D06)",
  'rnbqkbnr/ppp2ppp/4p3/3p4/2PP4/8/PP2PPPP/RNBQKBNR': "Queen's Gambit Declined (D30)",
  'rnbqkbnr/pp2pppp/2p5/3p4/2PP4/8/PP2PPPP/RNBQKBNR': 'Slav Defense (D10)',
  'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R': "King's Knight Opening (C44)",
  'r1bqkbnr/pppp1ppp/2n5/1B2p3/4P3/5N2/PPPP1PPP/RNBQK2R': 'Ruy Lopez (C60)',
  'r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R': 'Italian Game (C50)',
  'r1bqkb1r/pppp1ppp/2n2n2/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R': 'Two Knights Defense (C55)',
  'r1bqk1nr/pppp1ppp/2n5/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R': 'Giuoco Piano (C53)',
  'r1bqkbnr/pp1ppppp/2n5/2p5/4P3/5N2/PPPP1PPP/RNBQKB1R': 'Sicilian Defense, Open (B30)',
  'rnbqkb1r/pp2pppp/3p1n2/2p5/3PP3/5N2/PPP2PPP/RNBQKB1R': 'Sicilian Defense, Najdorf/Dragon Prep (B50)',
  'rnbqkb1r/ppp1pp1p/5np1/3p4/2PP4/2N5/PP2PPPP/R1BQKBNR': 'King\'s Indian / Grunfeld Structure',
  'rnbqkb1r/pppppp1p/5np1/8/2PP4/8/PP2PPPP/RNBQKBNR': "King's Indian Defense (E60)",
  'rnbqkb1r/ppp1pppp/3p1n2/8/3PP3/2N5/PPP2PPP/R1BQKBNR': 'Pirc Defense (B07)',
  'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3': "King's Knight Opening (C44)",
  'r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/2NP1N2/PPP2PPP/R1BQK2R': 'Italian Game: Giuoco Pianissimo (C54)',
  'r1bqk2r/2ppbppp/p1n2n2/1p2p3/4P3/1B3N2/PPPP1PPP/RNBQR1K1': 'Ruy Lopez: Closed Variation (C84)',
  'r2qk2r/pb1pbppp/1pn1pn2/2p5/2PP4/2N2NP1/PP2PPBP/R1BQ1RK1': 'Catalan / Queen\'s Indian Structure',
  'r1bqk2r/pp2bppp/2n1pn2/2pp4/3P1B2/2N1PN2/PPP2PPP/R2QKB1R': 'London System (D02)',
  'rnbqkb1r/pp1p1ppp/4pn2/2p5/2PP4/2N5/PP2PPPP/R1BQKBNR': 'Nimzo-Indian Structure (E20)',
};

export function detectOpening(fen: string): string | null {
  const boardPart = fen.split(' ')[0];
  return OPENING_BOOK[fen] ?? OPENING_BOOK[boardPart] ?? null;
}

export const STUDY_PRESETS: StudyPreset[] = [
  {
    id: 'italian-center',
    title: 'Italian Game — Center Tension',
    category: 'Opening',
    opening: 'Italian Game: Giuoco Pianissimo (C54)',
    fen: 'r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/2NP1N2/PPP2PPP/R1BQK2R w KQkq - 4 5',
    description: 'Balanced classical setup where White prepares castling, bishop maneuvering, or central breaks.',
    themeHint: 'ocean',
  },
  {
    id: 'ruy-lopez-closed',
    title: 'Ruy Lopez — Closed Mainline',
    category: 'Middlegame',
    opening: 'Ruy Lopez: Closed Variation (C84)',
    fen: 'r1bqk2r/2ppbppp/p1n2n2/1p2p3/4P3/1B3N2/PPPP1PPP/RNBQR1K1 w kq - 2 8',
    description: 'Strategic maneuvering around the e5 pawn and d4 central expansion.',
    themeHint: 'emerald',
  },
  {
    id: 'knight-fork-tactic',
    title: 'Tactical Fork Motif',
    category: 'Tactic',
    opening: 'Tactical Middlegame Study',
    fen: 'r1bqk2r/pppp1ppp/2n5/2b1p2Q/2B1n3/5N2/PPPP1PPP/RNB1K2R w KQkq - 0 5',
    description: 'Sharp tactical tension targeting f7 and the undefended bishop on c5.',
    themeHint: 'walnut',
  },
  {
    id: 'lucena-endgame',
    title: 'Rook & Pawn Endgame',
    category: 'Endgame',
    opening: 'Active Rook Endgame',
    fen: '1K1k4/1P6/8/8/8/8/r7/4R3 w - - 0 1',
    description: 'Textbook winning rook endgame requiring precise rook positioning and king shelter.',
    themeHint: 'slate',
  },
  {
    id: 'london-system',
    title: 'London System Setup',
    category: 'Opening',
    opening: 'London System (D02)',
    fen: 'r1bqk2r/pp2bppp/2n1pn2/2pp4/3P1B2/2N1PN2/PPP2PPP/R2QKB1R w KQkq - 4 7',
    description: 'Solid pyramidal pawn structure with active dark-square bishop control over e5.',
    themeHint: 'emerald',
  },
  {
    id: 'sicilian-sharp',
    title: 'Sicilian Dragon Tension',
    category: 'Tactic',
    opening: 'Sicilian Defense (B70)',
    fen: 'r1bq1rk1/pp2ppbp/2np1np1/8/3NP3/2N1BP2/PPPQ2PP/R3KB1R w KQ - 3 9',
    description: 'Opposite-side castling race with sharp attacking chances along the h-file and c-file.',
    themeHint: 'ocean',
  },
];
