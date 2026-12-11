export const metadata = { title: "Credits and licences — Blunder Club" };

const APP_SOURCE = "https://github.com/smartinovic/blunder-club";

const ENGINE_COMMIT =
  "https://github.com/nmrugg/stockfish.js/tree/93c994592dcf3b4b21052ab925e9b534df9c0918";

export default function CreditsPage() {
  return (
    <div className="mx-auto max-w-2xl">
      <h1 className="text-2xl">Credits and licences</h1>
      <p className="mt-3 text-ink-2">
        Blunder Club is built on free software and openly licensed artwork. This page lists what
        it ships and where to get the source.
      </p>

      <div className="mt-6 flex flex-col gap-4">
        <div className="card">
          <h2 className="text-lg">Chess engine: Stockfish</h2>
          <p className="mt-2 text-sm text-ink-2">
            Analysis runs in your browser with Stockfish 18 by the Stockfish developers, in the
            WebAssembly build from stockfish.js 18.0.8 by Nathan Rugg. The engine files are served
            unmodified from <a href="/engine/SOURCE.txt">/engine/</a> under the{" "}
            <a href="/engine/COPYING.txt">GNU General Public License v3</a>.
          </p>
          <ul className="mt-2 flex list-disc flex-col gap-1.5 pl-4 text-sm text-ink-2">
            <li>
              Source code and build scripts for the exact build:{" "}
              <a href={ENGINE_COMMIT}>stockfish.js at the 18.0.8 commit</a>
            </li>
            <li>
              Upstream project:{" "}
              <a href="https://github.com/official-stockfish/Stockfish">official-stockfish/Stockfish</a>
            </li>
          </ul>
        </div>

        <div className="card">
          <h2 className="text-lg">Drill puzzles: lichess puzzle database</h2>
          <p className="mt-2 text-sm text-ink-2">
            The drill sets are selected from the{" "}
            <a href="https://database.lichess.org/#puzzles">lichess.org open puzzle database</a>,
            released into the public domain (CC0) by lichess.
          </p>
        </div>

        <div className="card">
          <h2 className="text-lg">Chess pieces: cburnett</h2>
          <p className="mt-2 text-sm text-ink-2">
            The piece set is by Colin M.L. Burnett, used under the{" "}
            <a href="https://www.gnu.org/licenses/old-licenses/gpl-2.0.html">GNU GPL v2 or later</a>{" "}
            (it is also available under CC BY-SA 3.0), in the version used by lichess.
          </p>
        </div>

        <div className="card">
          <h2 className="text-lg">Blunder Club itself</h2>
          <p className="mt-2 text-sm text-ink-2">
            The app is free software under the GNU GPL v3 or later. Source code:{" "}
            <a href={APP_SOURCE}>github.com/smartinovic/blunder-club</a>
          </p>
        </div>
      </div>
    </div>
  );
}
