#!/usr/bin/env python3
"""Run Stockfish over a PGN of games and extract tagged blunder positions.

For every move the target player made, compares the engine eval before and
after the move. Moves losing >= BLUNDER_CP centipawns (from a position that
was not already lost) become blunder records with FEN, best line, clock
info, game phase, and rule-based tags — ready to be served as puzzles or
refined by an LLM tagger.

Incremental: games already listed in the sidecar (`<out>.games.json`) are
skipped and their puzzles kept byte-for-byte, so a refresh only analyzes new
games and never reshuffles existing puzzles. Each blunder also carries
`ok_uci`: every move (from a MultiPV search) that is about as good as the
engine's best, so the trainer can accept alternative good answers.

This is the original Python pipeline that src/lib/analysis/ was ported from,
kept as a reference: test/port-check.ts runs the TypeScript analyzer on the
same game with a native Stockfish, so the two outputs can be compared.
Needs python-chess (GPL-3.0) and a `stockfish` binary on PATH.

Usage:
  python analyze.py games.pgn <your-username> \
      --out data/blunders.json            # losses only (default)
  ... --results any                        # mistakes in wins/draws too
  ... --reanalyze                          # ignore the sidecar, start over
"""

import argparse
import io
import json
import multiprocessing as mp
import re
import shutil
import sys
from pathlib import Path

import chess
import chess.engine
import chess.pgn

MOVETIME = 0.20          # seconds per position
ENGINE_THREADS = 2       # per worker; 4 workers run in parallel
WORKERS = 4
BLUNDER_CP = 200         # centipawn loss threshold
ALREADY_LOST_CP = -300   # skip moves made from positions worse than this
CLAMP_CP = 1000          # clamp evals so mate scores don't inflate cp_loss
MATE_SCORE = 10000
ALT_MULTIPV = 8          # candidate moves examined for "also good" answers
ALT_MOVETIME = 0.40      # seconds for that MultiPV search
ALT_MARGIN_CP = 60       # within this of the best move counts as correct

STOCKFISH = shutil.which("stockfish") or "/opt/homebrew/bin/stockfish"


def clamp(cp: int) -> int:
    return max(-CLAMP_CP, min(CLAMP_CP, cp))


def phase_of(board: chess.Board) -> str:
    if board.fullmove_number <= 10:
        return "opening"
    minor_major = sum(
        1 for sq in chess.SQUARES
        if (p := board.piece_at(sq)) and p.piece_type not in (chess.PAWN, chess.KING)
    )
    return "endgame" if minor_major <= 6 else "middlegame"


def severity_of(eval_after: int) -> str:
    if eval_after < -100:
        return "losing"
    if eval_after <= 150:
        return "advantage_lost"
    return "still_winning"


def parse_increment(time_control: str) -> int:
    if "+" in (time_control or ""):
        try:
            return int(time_control.split("+")[1])
        except ValueError:
            return 0
    return 0


def opening_name(headers) -> str:
    eco_url = headers.get("ECOUrl", "")
    if eco_url:
        return eco_url.rstrip("/").rsplit("/", 1)[-1].replace("-", " ")
    return headers.get("ECO", "?")


def accept_threshold(best: int, played: int) -> int:
    """Lowest eval (mover POV, clamped) a move may keep and still count as
    solving the puzzle. Normally "within ALT_MARGIN_CP of best"; when the
    best line is crushing, any move that stays clearly winning and is far
    better than the game move is accepted too (e.g. a different mate-ish win)."""
    t = best - ALT_MARGIN_CP
    if best >= 400:
        t = min(t, max(400, played + 200))
    return t


def add_alternatives(engine, record: dict) -> None:
    """Fill record["ok_uci"] / ["alt_san"] with every good-enough move."""
    board = chess.Board(record["fen"])
    mover = board.turn
    infos = engine.analyse(board, chess.engine.Limit(time=ALT_MOVETIME),
                           multipv=ALT_MULTIPV)
    scored = []
    for info in infos:
        pv = info.get("pv") or []
        if not pv:
            continue
        cp = clamp(info["score"].pov(mover).score(mate_score=MATE_SCORE))
        scored.append((pv[0], cp))
    if not scored:
        record["ok_uci"] = [record["best_uci"]] if record["best_uci"] else []
        record["alt_san"] = []
        return
    best_cp = max(cp for _, cp in scored)
    t = accept_threshold(best_cp, record["eval_after_cp"])
    played = record["played_uci"]
    ok = [m for m, cp in scored if cp >= t and m.uci() != played]
    ok_uci = [record["best_uci"]] if record["best_uci"] else []
    for m in ok:
        if m.uci() not in ok_uci:
            ok_uci.append(m.uci())
    record["ok_uci"] = ok_uci
    record["alt_san"] = [board.san(chess.Move.from_uci(u)) for u in ok_uci[1:]]


def backfill_worker(records):
    """Worker: add ok_uci to records analyzed before that field existed."""
    engine = chess.engine.SimpleEngine.popen_uci(STOCKFISH)
    engine.configure({"Threads": ENGINE_THREADS, "Hash": 128})
    try:
        for r in records:
            add_alternatives(engine, r)
    finally:
        engine.quit()
    return records


def analyze_game(args):
    """Worker: analyze one game, return a list of blunder records."""
    pgn_text, username = args
    game = chess.pgn.read_game(io.StringIO(pgn_text))
    if game is None:
        return []
    h = game.headers
    user_is_white = h.get("White", "").lower() == username
    user_color = chess.WHITE if user_is_white else chess.BLACK
    increment = parse_increment(h.get("TimeControl", ""))

    engine = chess.engine.SimpleEngine.popen_uci(STOCKFISH)
    engine.configure({"Threads": ENGINE_THREADS, "Hash": 128})
    limit = chess.engine.Limit(time=MOVETIME)

    def probe(board):
        """Eval (White POV cp, mate-aware) + principal variation."""
        if board.is_game_over():
            outcome = board.outcome()
            if outcome and outcome.winner is None:
                return 0, None, []
            win = outcome.winner if outcome else None
            cp = MATE_SCORE if win == chess.WHITE else -MATE_SCORE
            return cp, None, []
        info = engine.analyse(board, limit)
        score = info["score"].white()
        cp = score.score(mate_score=MATE_SCORE)
        mate = score.mate()
        return cp, mate, info.get("pv", [])

    blunders = []
    try:
        board = game.board()
        prev_eval, prev_mate, prev_pv = probe(board)
        prev_clock = {chess.WHITE: None, chess.BLACK: None}
        prev_opp_san = None

        for node in game.mainline():
            move = node.move
            mover = board.turn
            san = board.san(move)
            fen_before = board.fen()
            phase = phase_of(board)
            fullmove = board.fullmove_number
            ply = board.ply()
            best_move = prev_pv[0] if prev_pv else None
            best_san = board.san(best_move) if best_move else None
            pv_san = []
            pv_board = board.copy()
            for pv_move in prev_pv[:5]:
                pv_san.append(pv_board.san(pv_move))
                pv_board.push(pv_move)

            board.push(move)
            cur_eval, cur_mate, cur_pv = probe(board)

            if mover == user_color:
                sign = 1 if user_color == chess.WHITE else -1
                before = clamp(sign * prev_eval)
                after = clamp(sign * cur_eval)
                cp_loss = before - after

                clock_after = node.clock()
                clock_before = prev_clock[mover]
                time_spent = None
                if clock_before is not None and clock_after is not None:
                    time_spent = round(clock_before - clock_after + increment, 1)

                if cp_loss >= BLUNDER_CP and before >= ALREADY_LOST_CP:
                    tags = []
                    board_before = chess.Board(fen_before)
                    reply = cur_pv[0] if cur_pv else None
                    board_after = board.copy()

                    if reply is not None and board_after.is_capture(reply):
                        victim_sq = reply.to_square
                        victim_now = board_after.piece_at(victim_sq)
                        if victim_now and victim_now.color == user_color:
                            was_there = board_before.piece_at(victim_sq)
                            attacked_before = board_before.is_attacked_by(
                                not user_color, victim_sq)
                            if (was_there and was_there.color == user_color
                                    and was_there.piece_type == victim_now.piece_type
                                    and attacked_before):
                                tags.append("missed_opponent_threat")
                            else:
                                tags.append("hung_piece")

                    if prev_mate is not None and (
                            (user_color == chess.WHITE and prev_mate > 0)
                            or (user_color == chess.BLACK and prev_mate < 0)):
                        tags.append("missed_mate")
                    elif best_move is not None and (
                            board_before.is_capture(best_move)
                            or board_before.gives_check(best_move)) and cp_loss >= 300:
                        tags.append("missed_tactic")

                    if cur_mate is not None and (
                            (user_color == chess.WHITE and cur_mate < 0)
                            or (user_color == chess.BLACK and cur_mate > 0)):
                        tags.append("allowed_mate")

                    if clock_before is not None and clock_before < 60:
                        tags.append("time_pressure")
                    if time_spent is not None and time_spent - increment <= 5:
                        tags.append("snap_move")
                    if phase == "opening":
                        tags.append("opening")
                    if not tags:
                        tags.append("unclassified")

                    record = {
                        "game_url": h.get("Link", h.get("Site", "")),
                        "game_date": h.get("UTCDate", h.get("Date", "")),
                        "color": "white" if user_is_white else "black",
                        "my_rating": h.get("WhiteElo" if user_is_white else "BlackElo"),
                        "opp_rating": h.get("BlackElo" if user_is_white else "WhiteElo"),
                        "opening": opening_name(h),
                        "time_control": h.get("TimeControl", ""),
                        "move_number": fullmove,
                        "ply": ply,
                        "fen": fen_before,
                        "opp_last_move": prev_opp_san,
                        "played_san": san,
                        "played_uci": move.uci(),
                        "best_san": best_san,
                        "best_uci": best_move.uci() if best_move else None,
                        "pv_san": pv_san,
                        "eval_before_cp": before,
                        "eval_after_cp": after,
                        "cp_loss": cp_loss,
                        "mate_before": prev_mate,
                        "mate_after": cur_mate,
                        "clock_before": clock_before,
                        "clock_after": clock_after,
                        "time_spent": time_spent,
                        "phase": phase,
                        "severity": severity_of(after),
                        "tags": tags,
                    }
                    if best_move is not None:
                        add_alternatives(engine, record)
                    blunders.append(record)
            else:
                prev_opp_san = san

            if node.clock() is not None:
                prev_clock[mover] = node.clock()
            prev_eval, prev_mate, prev_pv = cur_eval, cur_mate, cur_pv
    finally:
        engine.quit()
    return blunders


def split_games(pgn_path: Path):
    text = pgn_path.read_text(encoding="utf-8")
    games, current = [], []
    for line in text.splitlines():
        if line.startswith("[Event ") and current:
            games.append("\n".join(current))
            current = []
        current.append(line)
    if current:
        games.append("\n".join(current))
    return games


def header(pgn_text: str, key: str) -> str:
    m = re.search(r'^\[' + key + r' "([^"]*)"\]', pgn_text, re.M)
    return m.group(1) if m else ""


def user_lost(pgn_text: str, username: str) -> bool:
    white = header(pgn_text, "White").lower() == username
    result = header(pgn_text, "Result")
    return result == ("0-1" if white else "1-0")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("pgn")
    ap.add_argument("username")
    ap.add_argument("--out", default="data/blunders.json")
    ap.add_argument("--results", default="lost", choices=["lost", "any"],
                    help="which games to mine for blunders (default: losses)")
    ap.add_argument("--reanalyze", action="store_true",
                    help="ignore previous results and analyze every game")
    args = ap.parse_args()
    user = args.username.lower()

    out = Path(args.out)
    sidecar = out.with_suffix(".games.json")
    existing, done = [], set()
    if out.exists() and not args.reanalyze:
        existing = json.loads(out.read_text(encoding="utf-8"))
        if sidecar.exists():
            done = set(json.loads(sidecar.read_text(encoding="utf-8")))
        else:  # older runs: every game with a puzzle was analyzed
            done = {b["game_url"] for b in existing}

    games = split_games(Path(args.pgn))
    if args.results == "lost":
        games = [g for g in games if user_lost(g, user)]
    link = lambda g: header(g, "Link") or header(g, "Site")
    todo = [g for g in games if link(g) not in done]
    print(f"{len(games)} games selected, {len(games) - len(todo)} already "
          f"analyzed, {len(todo)} new", file=sys.stderr)

    new_blunders = []
    if todo:
        print(f"Analyzing {len(todo)} games with {WORKERS} engine workers "
              f"({MOVETIME}s/position)...", file=sys.stderr)
        jobs = [(g, user) for g in todo]
        with mp.Pool(WORKERS) as pool:
            for i, result in enumerate(pool.imap_unordered(analyze_game, jobs), 1):
                new_blunders.extend(result)
                print(f"  game {i}/{len(todo)} done, "
                      f"{len(new_blunders)} new blunders so far", file=sys.stderr)

    stale = [b for b in existing if "ok_uci" not in b and b.get("best_uci")]
    if stale:
        print(f"Adding alternative answers to {len(stale)} older puzzles...",
              file=sys.stderr)
        chunks = [stale[i::WORKERS] for i in range(WORKERS)]
        with mp.Pool(WORKERS) as pool:
            filled = [r for chunk in pool.map(backfill_worker, chunks) for r in chunk]
        by_key = {(r["game_url"], r["ply"]): r for r in filled}
        existing = [by_key.get((b["game_url"], b["ply"]), b) for b in existing]

    all_blunders = existing + new_blunders
    all_blunders.sort(key=lambda b: (b["game_date"], b["game_url"], b["ply"]))
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(all_blunders, indent=1), encoding="utf-8")
    sidecar.write_text(json.dumps(sorted(done | {link(g) for g in todo}), indent=0),
                       encoding="utf-8")

    tag_counts, phase_counts = {}, {}
    for b in all_blunders:
        phase_counts[b["phase"]] = phase_counts.get(b["phase"], 0) + 1
        for t in b["tags"]:
            tag_counts[t] = tag_counts.get(t, 0) + 1
    print(f"\n{len(all_blunders)} blunders -> {out} ({len(new_blunders)} new)",
          file=sys.stderr)
    print("By tag:  " + ", ".join(f"{k}={v}" for k, v in
          sorted(tag_counts.items(), key=lambda kv: -kv[1])), file=sys.stderr)
    print("By phase: " + ", ".join(f"{k}={v}" for k, v in
          sorted(phase_counts.items(), key=lambda kv: -kv[1])), file=sys.stderr)


if __name__ == "__main__":
    main()
