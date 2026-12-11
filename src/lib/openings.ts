// The opening repertoire: a small set of lines for club players around
// 1000–1400, taught the way the free courses below teach them — ideas first,
// a few moves deep, with the traps that actually decide games at this level.
//
// Kept deliberately shallow. Below ~1400 most games leave theory by move 6–8,
// and the coaching consensus (Heisman, Naroditsky, the lichess and chess.com
// guides) is that opening study should be a small slice of training time,
// spent on principles and the first few moves of one repertoire rather than on
// memorising long variations. Every line is validated by a unit test.

export type RepertoireId =
  | "italian-white"
  | "e5-black"
  | "qgd-black"
  | "white-sidelines"
  | "london-white";

export type Repertoire = {
  id: RepertoireId;
  side: "white" | "black";
  name: string;
  against: string;
  summary: string;
};

export type OpeningLine = {
  id: string;
  repertoire: RepertoireId;
  side: "white" | "black";
  title: string;
  kind: "main" | "sideline" | "trap";
  idea: string;
  moves: string[]; // SAN from the initial position, both sides
  // Why a move is played, keyed by its ply index (0 = White's first move).
  notes: Record<number, string>;
};

export const REPERTOIRES: Repertoire[] = [
  {
    id: "italian-white",
    side: "white",
    name: "White: the Italian Game",
    against: "1.e4 e5",
    summary:
      "Develop knights before bishops, castle early, and build slowly with c3 and d3. The most recommended first opening for White: every move follows a principle, and it leads to the kind of positions you will study for years.",
  },
  {
    id: "white-sidelines",
    side: "white",
    name: "White: when Black doesn't play 1...e5",
    against: "1.e4 other",
    summary:
      "One simple, low-theory answer to each of the replies you meet most: the Sicilian, the Scandinavian, the French and the Caro-Kann. Same plan every time — centre, develop, castle.",
  },
  {
    id: "london-white",
    side: "white",
    name: "White alternative: the London System",
    against: "1.d4",
    summary:
      "If you already open 1.d4, keep it: the London is the same set-up against almost everything — d4, Bf4, e3, Nf3, c3, Nbd2, Bd3 — so there is little to memorise and a lot to understand.",
  },
  {
    id: "e5-black",
    side: "black",
    name: "Black: 1...e5 against 1.e4",
    against: "1.e4",
    summary:
      "Meet the centre with the centre. Choosing 3...Bc5 against the Italian sidesteps the Fried Liver; the Scotch, the Ruy Lopez and the early-queen attacks each get one clear answer.",
  },
  {
    id: "qgd-black",
    side: "black",
    name: "Black: …d5 and …e6 against 1.d4",
    against: "1.d4",
    summary:
      "The Queen's Gambit Declined set-up: hold d5, develop, castle, and free the position later with …c5 or …e5. The same first moves work against the London System, which is what most 1.d4 players at this level play.",
  },
];

export const OPENING_LINES: OpeningLine[] = [
  /* ---------------- White: Italian ---------------- */
  {
    id: "italian-giuoco-pianissimo",
    repertoire: "italian-white",
    side: "white",
    title: "Giuoco Piano: the slow build",
    kind: "main",
    idea: "Bishop to c4 aims at f7, the weakest square in Black's camp. Then c3 and d3 build a solid centre, you castle, and the rook comes to e1 before anything sharp happens.",
    moves: ["e4", "e5", "Nf3", "Nc6", "Bc4", "Bc5", "c3", "Nf6", "d3", "d6", "O-O", "O-O", "Re1", "a6", "Bb3", "Ba7", "h3"],
    notes: {
      0: "Takes the centre and opens lines for the queen and the light-squared bishop.",
      2: "Develops with a threat: the e5 pawn is attacked.",
      4: "The Italian bishop: it eyes f7, defended only by Black's king.",
      6: "Prepares d4 one day and gives the bishop a retreat square on c2.",
      8: "Solid: e4 is protected and the dark-squared bishop can come out.",
      10: "King safety before adventures.",
      12: "The rook backs up e4 and prepares d4.",
      14: "Tucks the bishop away from …Na5 or …d5 with tempo.",
      16: "Stops …Bg4 pinning your knight to the queen. Now you can play Nbd2–f1–g3 and look for d4.",
    },
  },
  {
    id: "italian-two-knights-d3",
    repertoire: "italian-white",
    side: "white",
    title: "Two Knights: the calm 4.d3",
    kind: "main",
    idea: "When Black attacks e4 with 3…Nf6, just defend it with d3. You reach the same kind of slow Italian without learning the sharp 4.Ng5 theory.",
    moves: ["e4", "e5", "Nf3", "Nc6", "Bc4", "Nf6", "d3", "Bc5", "c3", "d6", "O-O", "O-O", "Re1", "a6", "Bb3", "Ba7", "h3"],
    notes: {
      6: "Defends e4 and keeps the game quiet. The sharp alternative, 4.Ng5, is a separate trap line.",
      8: "Same structure as the Giuoco Piano — c3 supports a later d4.",
      10: "Castle before opening the centre.",
      14: "Keeps the bishop safe from …Na5.",
      16: "Takes g4 from the knight — …Ng4 hitting f2 was Black's most annoying idea. You have reached the Giuoco Piano position by another road.",
    },
  },
  {
    id: "italian-vs-philidor",
    repertoire: "italian-white",
    side: "white",
    title: "Against 2…d6: take the centre",
    kind: "sideline",
    idea: "The Philidor is passive. Strike with d4 at once, recapture with the knight, and develop everything with a big space advantage.",
    moves: ["e4", "e5", "Nf3", "d6", "d4", "exd4", "Nxd4", "Nf6", "Nc3", "Be7", "Be2", "O-O", "O-O"],
    notes: {
      4: "When Black plays passively, open the centre while you are ahead in development.",
      6: "The knight is strong on d4 and can't be kicked by a pawn.",
      8: "Develop and protect e4.",
      10: "Modest but safe — the plan is simply castle, f4 or Be3, and use your space.",
    },
  },
  {
    id: "italian-vs-shilling",
    repertoire: "italian-white",
    side: "white",
    title: "Blackburne Shilling: don't grab e5",
    kind: "trap",
    idea: "3…Nd4 looks like a mistake and invites 4.Nxe5?, which walks into …Qg5 and a smothered mate. Trade the knight instead and castle — Black's centre knight was just a trick.",
    moves: ["e4", "e5", "Nf3", "Nc6", "Bc4", "Nd4", "Nxd4", "exd4", "O-O", "Nf6", "Re1"],
    notes: {
      5: "The bait: the e5 pawn looks loose.",
      6: "Take the knight. After 4.Nxe5? Qg5! the knight on f7 and g2 are both hit, and 5.Nxf7? Qxg2 6.Rf1 Qxe4+ 7.Be2 Nf3# is the famous finish.",
      8: "Castle — Black has spent two moves on a knight that is gone.",
      10: "Defends e4. Next c3 opens the c-file against the d4 pawn and you are simply ahead in development.",
    },
  },
  {
    id: "italian-fried-liver",
    repertoire: "italian-white",
    side: "white",
    title: "Fried Liver: when they play 5…Nxd5",
    kind: "trap",
    idea: "Against the Two Knights, 4.Ng5 hits f7. Black's correct reply to 5.exd5 is …Na5; the natural-looking recapture 5…Nxd5? lets you sacrifice on f7 and hunt the king. Know it as a weapon — the 4.d3 line stays your main choice.",
    moves: ["e4", "e5", "Nf3", "Nc6", "Bc4", "Nf6", "Ng5", "d5", "exd5", "Nxd5", "Nxf7", "Kxf7", "Qf3+", "Ke6", "Nc3"],
    notes: {
      6: "Two attackers on f7, only the king defends it.",
      9: "The mistake: the d5 knight can only be defended by the king once f7 falls.",
      10: "The sacrifice. 6.d4 is objectively as strong, but this is the line to know.",
      12: "Check, and the d5 knight is attacked twice.",
      14: "Piles up on the pinned knight. Black's king is stuck in the centre and every white piece joins the attack.",
    },
  },
  {
    id: "italian-legals-mate",
    repertoire: "italian-white",
    side: "white",
    title: "Legal's mate against the early pin",
    kind: "trap",
    idea: "If Black pins your knight with …Bg4 and then wastes a move, the pin is fake: Nxe5 gives up the queen for mate with three minor pieces.",
    moves: ["e4", "e5", "Nf3", "d6", "Bc4", "Bg4", "Nc3", "g6", "Nxe5", "Bxd1", "Bxf7+", "Ke7", "Nd5#"],
    notes: {
      5: "Pins the knight to the queen — or does it?",
      7: "The slow move that makes it work. Against …Nc6 or …Nf6 the trick fails.",
      8: "Unpin by ignoring the pin.",
      9: "Taking the queen is the mistake. 5…dxe5 6.Qxg4 only loses a pawn.",
      12: "Mate with bishop and two knights.",
    },
  },
  {
    id: "italian-petrov-copycat",
    repertoire: "italian-white",
    side: "white",
    title: "Petrov: punish the copycat",
    kind: "trap",
    idea: "Against 2…Nf6, take on e5. If Black copies with 3…Nxe4?, the queen comes to e2 and a discovered check wins the black queen.",
    moves: ["e4", "e5", "Nf3", "Nf6", "Nxe5", "Nxe4", "Qe2", "Nf6", "Nc6+"],
    notes: {
      4: "Take the pawn. Black's correct move is 3…d6, kicking the knight first.",
      5: "Copying doesn't work here — the e-file is about to open.",
      6: "Attacks the knight on e4 and lines up on the e-file.",
      7: "The losing retreat. 4…Qe7 5.Qxe4 d6 6.d4 only loses a pawn.",
      8: "Discovered check from the queen, and the knight attacks the queen on d8.",
    },
  },

  {
    id: "italian-vs-stafford",
    repertoire: "italian-white",
    side: "white",
    title: "Stafford Gambit: stay calm, take the pawn",
    kind: "trap",
    idea: "The Stafford is built on traps against natural moves. Keep the extra pawn, play h3 early so …Ng4 never comes with tempo, then Qf3/d3/Be3 and castle. The famous loss is 5.d3 Bc5 6.Bg5? Nxe4! 7.Bxd8?? Bxf2+ 8.Ke2 Bg4#.",
    moves: ["e4", "e5", "Nf3", "Nf6", "Nxe5", "Nc6", "Nxc6", "dxc6", "Nc3", "Bc5", "h3"],
    notes: {
      4: "Take the pawn.",
      5: "The Stafford: Black doesn't win the pawn back and plays for open lines instead.",
      6: "Take the knight and keep the pawn — it is only dangerous if you then play natural moves without checking Black's threats.",
      8: "Develops and defends e4 so …Nxe4 tricks don't work.",
      10: "Takes g4 from the knight and bishop — that is where every Stafford trap starts.",
    },
  },

  /* ---------------- White: other replies to 1.e4 ---------------- */
  {
    id: "alapin-vs-nf6",
    repertoire: "white-sidelines",
    side: "white",
    title: "Sicilian Alapin: 2.c3 Nf6",
    kind: "main",
    idea: "2.c3 prepares d4 with a pawn recapture, so you avoid the huge Open Sicilian theory. When the knight hits e4, push past it and take space.",
    moves: ["e4", "c5", "c3", "Nf6", "e5", "Nd5", "d4", "cxd4", "Nf3", "Nc6", "Bc4", "Nb6", "Bb3"],
    notes: {
      2: "Prepares d4 so that cxd4 can be met by cxd4 with a full centre.",
      4: "Gains space and kicks the knight.",
      6: "The centre is yours.",
      8: "Develop first; the d4 pawn can be recaptured later.",
      10: "Hits the knight on d5 and aims at f7.",
      12: "Keeps the bishop on the long diagonal.",
    },
  },
  {
    id: "alapin-vs-d5",
    repertoire: "white-sidelines",
    side: "white",
    title: "Sicilian Alapin: 2.c3 d5",
    kind: "sideline",
    idea: "When Black recaptures with the queen, it can't be chased by Nc3 (the pawn is on c3). Build d4, develop and castle; the queen in the centre is Black's problem later.",
    moves: ["e4", "c5", "c3", "d5", "exd5", "Qxd5", "d4", "Nf6", "Nf3", "e6", "Be2", "Nc6", "O-O"],
    notes: {
      4: "Trade and open the position for development.",
      6: "The centre again — d4 is the point of 2.c3.",
      10: "Modest and safe. Be3, c4 or dxc5 come later.",
      12: "Castle before the centre opens.",
    },
  },
  {
    id: "scandinavian-qa5",
    repertoire: "white-sidelines",
    side: "white",
    title: "Scandinavian: develop with tempo",
    kind: "main",
    idea: "After 2…Qxd5 the queen is exposed. Nc3 gains a tempo, and every developing move after it comes with a threat or takes the centre.",
    moves: ["e4", "d5", "exd5", "Qxd5", "Nc3", "Qa5", "d4", "Nf6", "Nf3", "Bf5", "Bc4", "c6", "Bd2"],
    notes: {
      4: "Develops and attacks the queen.",
      6: "Takes the centre while the queen is off-side.",
      10: "Active bishop, aiming at f7.",
      12: "Unpins the c3 knight so that Nd5 and Nxd5 tricks become real threats to the queen.",
    },
  },
  {
    id: "french-advance",
    repertoire: "white-sidelines",
    side: "white",
    title: "French: the Advance",
    kind: "main",
    idea: "Push e5 to cramp Black and keep your chain c3–d4–e5 intact. Black's light-squared bishop is locked behind its own pawns.",
    moves: ["e4", "e6", "d4", "d5", "e5", "c5", "c3", "Nc6", "Nf3", "Qb6", "a3"],
    notes: {
      4: "Space. The pawn on e5 takes f6 from Black's knight.",
      6: "Supports d4 with a pawn so the chain holds.",
      8: "Guards d4 a second time.",
      10: "Prepares b4 to gain space on the queenside, and stops …Nb4 or …Bb4 ideas.",
    },
  },
  {
    id: "caro-advance",
    repertoire: "white-sidelines",
    side: "white",
    title: "Caro-Kann: the Advance",
    kind: "main",
    idea: "Same space-grabbing idea as against the French. Black's bishop gets out to f5 first, so develop calmly and castle.",
    moves: ["e4", "c6", "d4", "d5", "e5", "Bf5", "Nf3", "e6", "Be2", "c5", "Be3"],
    notes: {
      4: "Space, and Black's knight loses its natural f6 square.",
      6: "The quiet Short system: develop, castle, then play c3 or c4.",
      8: "Get castled before anything happens.",
      10: "Supports d4 against the pressure from …c5.",
    },
  },

  /* ---------------- White: London ---------------- */
  {
    id: "london-vs-d5",
    repertoire: "london-white",
    side: "white",
    title: "London against …d5",
    kind: "main",
    idea: "Bishop out before e3 so it isn't locked in, then the pyramid c3–d4–e3. The g3 retreat keeps the bishop when Black offers …Bd6.",
    moves: ["d4", "d5", "Bf4", "Nf6", "e3", "e6", "Nf3", "c5", "c3", "Nc6", "Nbd2", "Bd6", "Bg3", "O-O", "Bd3"],
    notes: {
      2: "The London bishop: out before e3 shuts it in.",
      4: "Opens the f1 bishop and supports d4.",
      8: "The pyramid: d4 is now supported by a pawn.",
      10: "Keeps the queen's path to f3 or e2 open and supports e4 later.",
      12: "Keep the bishop: taking on d6 helps Black develop.",
      14: "Aims at h7. Castle next, then Ne5 or e4 depending on Black's set-up.",
    },
  },
  {
    id: "london-vs-qb6",
    repertoire: "london-white",
    side: "white",
    title: "London: when …Qb6 hits b2",
    kind: "sideline",
    idea: "Once the bishop has left c1, b2 is loose. The simplest answer is Qb3: offer the queen trade, which undoubles Black's pawns toward nothing and keeps your structure.",
    moves: ["d4", "d5", "Bf4", "Nf6", "e3", "c5", "c3", "Qb6", "Qb3", "Nc6", "Nd2"],
    notes: {
      7: "The standard London problem: b2 is attacked and the bishop can't go back.",
      8: "Defends b2 and offers a trade. If …Qxb3, axb3 gives you an open a-file.",
      10: "Keeps the structure and prepares Ngf3.",
    },
  },
  {
    id: "london-vs-kid",
    repertoire: "london-white",
    side: "white",
    title: "London against the King's Indian set-up",
    kind: "sideline",
    idea: "Same pieces, same squares. Play h3 so …Nh5 can't trade off your bishop, and keep the position closed.",
    moves: ["d4", "Nf6", "Bf4", "g6", "e3", "Bg7", "Nf3", "O-O", "Be2", "d6", "h3"],
    notes: {
      2: "Same first moves as always.",
      8: "Modest: against …g6 the bishop is safer on e2 than d3.",
      10: "A retreat square on h2, so …Nh5 no longer wins the bishop pair.",
    },
  },
  {
    id: "london-vs-englund",
    repertoire: "london-white",
    side: "white",
    title: "Englund Gambit: the one move to avoid",
    kind: "trap",
    idea: "1…e5 against 1.d4 is a trap opening. Take the pawn, develop, and when the queen grabs b2, block with the knight — never 6.Bc3?? Bb4 7.Qd2 Bxc3 8.Qxc3 Qc1#.",
    moves: ["d4", "e5", "dxe5", "Nc6", "Nf3", "Qe7", "Bf4", "Qb4+", "Bd2", "Qxb2", "Nc3"],
    notes: {
      2: "Take the pawn.",
      4: "Defends e5 and develops.",
      8: "Blocks the check — the only move that doesn't lose material.",
      10: "Develops and clears b1, so the queen on d1 now guards the a1 rook. White is a pawn up and far ahead in development.",
    },
  },

  /* ---------------- Black: 1...e5 ---------------- */
  {
    id: "e5-vs-italian",
    repertoire: "e5-black",
    side: "black",
    title: "Against the Italian: 3…Bc5",
    kind: "main",
    idea: "Mirror White's development. 3…Bc5 instead of 3…Nf6 keeps Ng5 from hitting f7 with two pieces, so the Fried Liver never happens.",
    moves: ["e4", "e5", "Nf3", "Nc6", "Bc4", "Bc5", "c3", "Nf6", "d3", "d6", "O-O", "O-O", "Re1", "a6", "Bb3", "Ba7"],
    notes: {
      1: "Claims your share of the centre.",
      3: "Defends e5 while developing.",
      5: "Your own bishop on the best diagonal, aiming at f2.",
      7: "Develop and attack e4.",
      9: "Solid: e5 is protected and the c8 bishop can come out.",
      11: "King safety first.",
      13: "Gives the bishop a retreat and prepares …Ba7 so it can't be hit by d4–d5 or b4.",
      15: "Tucked away, still aiming at f2. Next come …Be6, …h6 and …Re8.",
    },
  },
  {
    id: "e5-vs-scotch",
    repertoire: "e5-black",
    side: "black",
    title: "Against the Scotch: 4…Bc5",
    kind: "main",
    idea: "After 3.d4 take the pawn and develop the bishop with pressure on d4. The queen comes to f6 to support it, and your pieces are active.",
    moves: ["e4", "e5", "Nf3", "Nc6", "d4", "exd4", "Nxd4", "Bc5", "Be3", "Qf6", "c3", "Nge7", "Bc4", "Ne5"],
    notes: {
      5: "Take — holding e5 with …d6 is passive.",
      7: "Develops and attacks the d4 knight at once.",
      9: "Adds a third attacker on d4, and the queen is safe here.",
      11: "The knight goes to e7 so the queen stays on f6.",
      13: "Hits the bishop on c4 — Black is fully developed and comfortable.",
    },
  },
  {
    id: "e5-vs-ruy",
    repertoire: "e5-black",
    side: "black",
    title: "Against the Ruy Lopez: the Closed set-up",
    kind: "main",
    idea: "Ask the bishop with …a6, develop normally, and gain space on the queenside with …b5 when it suits you. Don't worry about 'losing' e5 — 4.Bxc6 dxc6 5.Nxe5 is met by 5…Qd4, winning the pawn back.",
    moves: ["e4", "e5", "Nf3", "Nc6", "Bb5", "a6", "Ba4", "Nf6", "O-O", "Be7", "Re1", "b5", "Bb3", "d6", "c3", "O-O"],
    notes: {
      5: "Ask the question: take on c6 or retreat.",
      7: "Develops and attacks e4.",
      9: "The simplest development: e7 prepares castling.",
      11: "Now e5 really needs protecting, so the bishop is pushed away first.",
      13: "Solid centre, the c8 bishop is free.",
      15: "Castled. Plans: …Na5 and …c5, or …Re8 and …Bf8.",
    },
  },
  {
    id: "e5-vs-qh5",
    repertoire: "e5-black",
    side: "black",
    title: "Against 2.Qh5 (Scholar's mate try)",
    kind: "trap",
    idea: "Defend e5 first, then block the bishop's attack on f7 with …g6. When the queen keeps chasing mate, …Nd4 turns the tables on it.",
    moves: ["e4", "e5", "Qh5", "Nc6", "Bc4", "g6", "Qf3", "Nf6", "Qb3", "Nd4"],
    notes: {
      3: "Defends e5 — …g6 at once would drop the rook after Qxe5+.",
      5: "Kicks the queen and shuts the h5–f7 diagonal.",
      7: "Blocks the queen's path to f7 with a developing move.",
      9: "Attacks the queen and c2. If 6.Bxf7+ Ke7 7.Qc4 b5! wins the bishop.",
    },
  },
  {
    id: "e5-vs-fried-liver",
    repertoire: "e5-black",
    side: "black",
    title: "If you did play 3…Nf6: meet 4.Ng5 with 5…Na5",
    kind: "trap",
    idea: "Recapturing on d5 with the knight is the mistake that allows the Fried Liver. 5…Na5 hits the bishop instead, and Black gets real compensation for the pawn.",
    moves: ["e4", "e5", "Nf3", "Nc6", "Bc4", "Nf6", "Ng5", "d5", "exd5", "Na5", "Bb5+", "c6", "dxc6", "bxc6", "Be2", "h6"],
    notes: {
      7: "The only good way to meet the attack on f7: block the bishop's diagonal.",
      9: "Not 5…Nxd5? 6.Nxf7! — the Fried Liver. The knight attacks the bishop instead.",
      11: "Block with a pawn and give up a second pawn for fast development.",
      13: "Recapture toward the centre.",
      15: "Kick the knight. Black is a pawn down with a big lead in development — the classical main line, and much better than getting mated.",
    },
  },

  /* ---------------- Black: against 1.d4 ---------------- */
  {
    id: "qgd-main",
    repertoire: "qgd-black",
    side: "black",
    title: "Queen's Gambit Declined",
    kind: "main",
    idea: "Don't take on c4. …e6 holds d5 with a pawn, the knight and bishop come out, and you castle. The c8 bishop is the problem piece — free it later with …b6 or …dxc4 and …e5.",
    moves: ["d4", "d5", "c4", "e6", "Nc3", "Nf6", "Bg5", "Be7", "e3", "O-O", "Nf3", "h6", "Bh4", "b6"],
    notes: {
      1: "Claim the centre.",
      3: "Declines the gambit and keeps a pawn on d5.",
      5: "Develops toward the centre.",
      7: "Breaks the pin at once.",
      9: "Castled by move five.",
      11: "Ask the bishop: keep it or trade it.",
      13: "Prepares …Bb7 — the problem bishop gets a good diagonal.",
    },
  },
  {
    id: "qgd-vs-london",
    repertoire: "qgd-black",
    side: "black",
    title: "Against the London System",
    kind: "main",
    idea: "The London player wants the same set-up every game. Strike with …c5, develop with …Nc6 and …e6, and challenge the f4 bishop with …Bd6.",
    moves: ["d4", "d5", "Bf4", "Nf6", "e3", "c5", "c3", "Nc6", "Nd2", "e6", "Ngf3", "Bd6", "Bg3", "O-O"],
    notes: {
      3: "Develop first.",
      5: "The key move: pressure on d4 before White is set up.",
      7: "Adds pressure on d4.",
      9: "Solid; opens the f8 bishop.",
      11: "Offers the trade of White's best piece.",
      13: "Castled and comfortable. Next: …Qe7 and …e5, or …b6 and …Bb7.",
    },
  },
  {
    id: "qgd-elephant-trap",
    repertoire: "qgd-black",
    side: "black",
    title: "The Elephant Trap",
    kind: "trap",
    idea: "After …Nbd7 the d5 pawn looks like it hangs twice. It doesn't: if White grabs it, …Nxd5! gives up the queen, …Bb4+ wins it back, and Black ends a piece up.",
    moves: ["d4", "d5", "c4", "e6", "Nc3", "Nf6", "Bg5", "Nbd7", "cxd5", "exd5", "Nxd5", "Nxd5", "Bxd8", "Bb4+", "Qd2", "Bxd2+", "Kxd2", "Kxd8"],
    notes: {
      7: "The set-up: the queen looks pinned, the d5 pawn looks weak.",
      10: "The mistake — White thinks the f6 knight can't recapture.",
      11: "Take anyway. The queen is 'lost' only for one move.",
      13: "The point: a check that wins the queen back.",
      15: "Take the queen with check.",
      17: "Queens are gone and Black is a whole knight up.",
    },
  },
];

export type FreeCourse = {
  title: string;
  author: string;
  platform: string;
  url: string;
  length: string;
  why: string;
  free: "full" | "partial" | "free account";
  repertoires: RepertoireId[];
};

// Chosen for ~1000–1400 from coaching and community recommendations (Sept
// 2026). Chessable's "Short & Sweet" courses were dropped from this list on
// 2026-11-04, when they were no longer free.
// Platforms reshuffle what is free, so a course that goes behind a paywall
// should be dropped from this list, not relabelled.
export const FREE_COURSES: FreeCourse[] = [
  {
    title: "Smithy's Opening Fundamentals",
    author: "SmithyQ",
    platform: "Chessable",
    url: "https://www.chessable.com/smithys-opening-fundamentals/course/21302/",
    length: "a few hours, with free companion videos on YouTube",
    why: "Start here. Not a repertoire — the principles behind every line on this page: tempo, development, the centre, and the tactics that punish breaking them.",
    free: "full",
    repertoires: [],
  },
  {
    title: "Italian Game playlist",
    author: "Hanging Pawns (Stjepan Tomić)",
    platform: "YouTube",
    url: "https://www.youtube.com/playlist?list=PLssNbVBYrGcDtaEsaYMUyiAmK64nd4A5H",
    length: "8 videos",
    why: "Long, calm explanations of why each move is played — useful from both sides of the board, so it covers the 1…e5 lines too.",
    free: "full",
    repertoires: ["italian-white", "e5-black"],
  },
  {
    title: "Queen's Gambit Declined playlist",
    author: "Hanging Pawns (Stjepan Tomić)",
    platform: "YouTube",
    url: "https://www.youtube.com/playlist?list=PLssNbVBYrGcBfDsANalbRg2L7tL5L93Gk",
    length: "13 videos; start with the introduction and the repertoire for Black",
    why: "The same calm, move-by-move explanations as the Italian playlist. The introduction and the 37-minute repertoire for Black cover the set-up on this page; the named variations after that can wait.",
    free: "full",
    repertoires: ["qgd-black"],
  },
  {
    title: "London System playlist",
    author: "Hanging Pawns (Stjepan Tomić)",
    platform: "YouTube",
    url: "https://www.youtube.com/playlist?list=PLssNbVBYrGcCjajrI7QtQi48nKOfy-W5O",
    length: "12 videos, most of them one Black set-up each",
    why: "A video for each set-up Black can choose (…d5, the King's Indian, an early …c5), so you can watch the one you just met. Ends with nine London traps and a complete one-hour repertoire.",
    free: "full",
    repertoires: ["london-white"],
  },
  {
    title: "IM John Bartholomew's Scandinavian (free version)",
    author: "IM John Bartholomew",
    platform: "Chessable",
    url: "https://www.chessable.com/im-john-bartholomews-scandinavian-free-version/course/104/",
    length: "56 lines, about 10 moves deep",
    why: "A complete, low-theory alternative to 1…e5 for Black against 1.e4 — pick this instead if open e4–e5 games aren't for you.",
    free: "full",
    repertoires: [],
  },
  {
    title: "Beginner-level openings (Speedrun)",
    author: "GM Daniel Naroditsky",
    platform: "YouTube",
    url: "https://www.youtube.com/watch?v=A-HTpnOfVcE",
    length: "one video; the rest of the speedrun series is free on YouTube too",
    why: "Watch how a grandmaster plays simple openings against players at your rating and punishes the typical mistakes — principles in action, not memorisation.",
    free: "full",
    repertoires: [],
  },
  {
    title: "How to use the Opening Explorer",
    author: "lichess",
    platform: "lichess",
    url: "https://lichess.org/@/lichess/blog/opening-explorer/Vs0xMTAA",
    length: "5-minute read",
    why: "After each game, look up the move where you left your line — filtered to your own rating, not master games. That is the one opening habit worth having at this level.",
    free: "full",
    repertoires: [],
  },
];
