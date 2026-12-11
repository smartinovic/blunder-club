import { describe, expect, it } from "vitest";
import { Chess } from "chess.js";
import { FREE_COURSES, OPENING_LINES, REPERTOIRES } from "@/lib/openings";
import { lineEvidence, matchGame, moveLabel, pgnMoves } from "@/lib/opening-match";

describe("opening lines", () => {
  it("every line is legal from the start position", () => {
    for (const line of OPENING_LINES) {
      const chess = new Chess();
      for (const san of line.moves) {
        expect(() => chess.move(san), `${line.id}: ${san}`).not.toThrow();
      }
    }
  });

  it("every move is written in the canonical SAN chess.js produces", () => {
    // The matcher compares strings, so "Nbd2" vs "Nd2" would silently never match.
    for (const line of OPENING_LINES) {
      const chess = new Chess();
      for (const san of line.moves) expect(chess.move(san).san, line.id).toBe(san);
    }
  });

  it("the line ends on the player's own move", () => {
    // A recall run is finished by the player, never by an automatic reply.
    for (const line of OPENING_LINES) {
      const lastPly = line.moves.length - 1;
      expect((lastPly % 2 === 0) === (line.side === "white"), line.id).toBe(true);
    }
  });

  it("notes point at moves that exist", () => {
    for (const line of OPENING_LINES) {
      for (const k of Object.keys(line.notes).map(Number)) {
        expect(k, line.id).toBeLessThan(line.moves.length);
      }
    }
  });

  it("ids are unique, repertoires exist, sides agree", () => {
    const ids = new Set(OPENING_LINES.map((l) => l.id));
    expect(ids.size).toBe(OPENING_LINES.length);
    for (const line of OPENING_LINES) {
      const rep = REPERTOIRES.find((r) => r.id === line.repertoire);
      expect(rep, line.id).toBeDefined();
      expect(rep!.side, line.id).toBe(line.side);
    }
    for (const rep of REPERTOIRES) {
      expect(OPENING_LINES.some((l) => l.repertoire === rep.id), rep.id).toBe(true);
    }
  });

  it("courses link out over https and name real repertoires", () => {
    for (const c of FREE_COURSES) {
      expect(c.url).toMatch(/^https:\/\//);
      for (const r of c.repertoires) expect(REPERTOIRES.some((x) => x.id === r)).toBe(true);
    }
  });
});

describe("pgnMoves", () => {
  it("strips headers, clocks, variations and marks", () => {
    const pgn = `[Event "Live Chess"]
[White "me"]

1. e4 {[%clk 0:09:58]} 1... e5 {[%clk 0:09:57]} 2. Nf3 (2. Bc4 Nf6) 2... Nc6 3. Bc4!? Nf6 4. Ng5 d5 5. exd5 Nxd5?! 6. Nxf7+ 1-0`;
    expect(pgnMoves(pgn)).toEqual([
      "e4", "e5", "Nf3", "Nc6", "Bc4", "Nf6", "Ng5", "d5", "exd5", "Nxd5", "Nxf7",
    ]);
  });

  it("stops at maxPlies and at the result", () => {
    expect(pgnMoves("1. d4 d5 2. c4 e6 3. Nc3", 3)).toEqual(["d4", "d5", "c4"]);
    expect(pgnMoves("1. e4 e5 0-1")).toEqual(["e4", "e5"]);
  });
});

describe("matchGame", () => {
  const lines = OPENING_LINES;

  it("finds the player's own departure from the line", () => {
    // Italian, but the player played 4.Nc3 instead of 4.c3.
    const m = matchGame(["e4", "e5", "Nf3", "Nc6", "Bc4", "Bc5", "Nc3", "Nf6"], "white", lines);
    expect(m?.lineId).toBe("italian-giuoco-pianissimo");
    expect(m?.deviation).toEqual({ ply: 6, played: "Nc3", expected: "c3", byPlayer: true });
  });

  it("prefers the line the game followed furthest", () => {
    const m = matchGame(["e4", "e5", "Nf3", "Nc6", "Bc4", "Nf6", "d3", "Be7"], "white", lines);
    expect(m?.lineId).toBe("italian-two-knights-d3");
    expect(m?.deviation?.byPlayer).toBe(false);
  });

  it("ignores games that share only the first moves, and the other colour's lines", () => {
    expect(matchGame(["e4", "e5", "Bc4", "Nf6"], "white", lines)).toBeNull();
    // A black line never matches a game the player had White in.
    const qgd = ["d4", "d5", "c4", "e6", "Nc3", "Nf6"];
    expect(matchGame(qgd, "white", lines)).toBeNull();
    expect(matchGame(qgd, "black", lines)?.lineId).toBe("qgd-main");
  });

  it("aggregates evidence per line", () => {
    const g = (sans: string[]) => ({ sans, color: "black" as const });
    const ev = lineEvidence(
      [
        g(["e4", "e5", "Nf3", "Nc6", "Bc4", "Nf6", "Ng5", "d5", "exd5", "Nxd5"]),
        g(["e4", "e5", "Nf3", "Nc6", "Bc4", "Nf6", "Ng5", "d5", "exd5", "Nxd5"]),
        g(["e4", "e5", "Nf3", "Nc6", "Bc4", "Bc5", "b4"]),
      ],
      lines,
    );
    const fried = ev.get("e5-vs-fried-liver");
    expect(fried?.games).toBe(2);
    expect(fried?.playerDeviations[0]).toMatchObject({ played: "Nxd5", expected: "Na5", count: 2 });
    expect(ev.get("e5-vs-italian")?.opponentDeviations[0]).toMatchObject({ played: "b4", count: 1 });
  });

  it("labels moves by side", () => {
    expect(moveLabel(0)).toBe("1.");
    expect(moveLabel(9)).toBe("5...");
  });
});
