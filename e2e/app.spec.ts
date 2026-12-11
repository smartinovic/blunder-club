import { expect, test, type Locator, type Page } from "@playwright/test";
import { Chess } from "chess.js";

async function expectNoHorizontalScroll(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow, "page should not scroll horizontally").toBeLessThanOrEqual(1);
}

/** Inside the viewport as it stands — not merely somewhere in the document. */
async function expectOnScreen(page: Page, locator: Locator, what: string) {
  const box = await locator.boundingBox();
  const height = page.viewportSize()!.height;
  expect(box, `${what} should be rendered`).not.toBeNull();
  expect(box!.y, `${what} should not sit above the viewport`).toBeGreaterThanOrEqual(0);
  expect(
    Math.round(box!.y + box!.height),
    `${what} should be readable without scrolling`,
  ).toBeLessThanOrEqual(height);
}

test("dashboard shows accounts, analysis coverage, and no overflow", async ({ page }) => {
  await page.goto("/dashboard");
  await expect(page.getByRole("heading", { name: "Linked accounts" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Engine analysis" })).toBeVisible();
  await expect(page.getByText(/of \d+ imported games analyzed/)).toBeVisible();
  await expectNoHorizontalScroll(page);
});

test("train: board renders, a real move is judged, next puzzle loads", async ({ page }) => {
  // Grab the first queued puzzle so the test can compute a legal move itself.
  const queue = await page.request.get("/api/train/queue").then((r) => r.json());
  test.skip(!queue.queue?.length, "no puzzles due for the e2e user");
  const item = queue.queue[0];

  await page.goto("/train");
  await expect(page.getByText(/to move/).filter({ visible: true }).first()).toBeVisible();
  await expect(page.locator("[data-square]").first()).toBeVisible();
  // Count the pieces the FEN actually has: "more than 4" fails legitimately on
  // endgame blunders, which the deck serves plenty of.
  const expectedPieces = item.fen.split(" ")[0].replace(/[^a-zA-Z]/g, "").length;
  await expect(page.locator("img[alt^='w'], img[alt^='b']")).toHaveCount(expectedPieces);
  await expectNoHorizontalScroll(page);

  // Play any legal move for the puzzle's side via tap-tap.
  const chess = new Chess(item.fen);
  const move = chess.moves({ verbose: true })[0];
  await page.locator(`[data-square="${move.from}"]`).click();
  await page.locator(`[data-square="${move.to}"]`).click();

  // A verdict always appears. Five are possible now — a non-book move that
  // holds up gets "Also good", and an engine that cannot run gets
  // "Couldn't check" — and the equivalence check needs a moment to answer.
  // The phone line and the desktop card both carry it, so take the shown one.
  await expect(
    page
      .getByText(/That's the move|Also good|Not this time|same move you played|Couldn't check/)
      .filter({ visible: true })
      .first(),
  ).toBeVisible({ timeout: 25_000 });
  // The moved piece is actually shown on its target square now.
  await expect(page.locator(`[data-square="${move.to}"] img`).first()).toBeVisible();

  const counterBefore = await page.getByText(/^\d+ \/ \d+$/).filter({ visible: true }).first().innerText();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(page.getByText(/^\d+ \/ \d+$/).filter({ visible: true }).first()).not.toHaveText(counterBefore);
});

test("train: a reload resumes the session instead of restarting it", async ({ page }) => {
  const queue = await page.request.get("/api/train/queue").then((r) => r.json());
  test.skip(!queue.queue?.length, "no puzzles due for the e2e user");

  await page.goto("/train");
  await expect(page.getByText(/to move/).filter({ visible: true }).first()).toBeVisible();
  // Advance two cards through the reveal path (no SRS scoring surprises).
  for (let i = 0; i < 2; i++) {
    await page.getByRole("button", { name: "Show answer" }).click();
    await expect(page.getByText("Here's the answer.")).toBeVisible();
    await page.getByRole("button", { name: "Next", exact: true }).click();
  }
  const before = await page.getByText(/^\d+ \/ \d+$/).filter({ visible: true }).first().innerText();

  await page.reload();
  await expect(page.getByText(/to move/).filter({ visible: true }).first()).toBeVisible();
  // The counter used to reset to "1 / 30" here, which reads as lost progress.
  await expect(page.getByText(/^\d+ \/ \d+$/).filter({ visible: true }).first()).toHaveText(before);
});

test("train: reveal path shows the engine answer", async ({ page }) => {
  const queue = await page.request.get("/api/train/queue").then((r) => r.json());
  test.skip(!queue.queue?.length, "no puzzles due for the e2e user");

  await page.goto("/train");
  await expect(page.getByText(/to move/).filter({ visible: true }).first()).toBeVisible();
  await page.getByRole("button", { name: "Show answer" }).click();
  await expect(page.getByText("Here's the answer.")).toBeVisible();
  await expect(page.getByText(/Engine:/)).toBeVisible();
});

test("mobile: board, verdict and next are all on one screen", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "mobile", "about the phone viewport specifically");
  const queue = await page.request.get("/api/train/queue").then((r) => r.json());
  test.skip(!queue.queue?.length, "no puzzles due for the e2e user");

  await page.goto("/train");
  await expect(page.locator("[data-square]").first()).toBeVisible();
  // The board used to start ~330px down (a wrapping nav, a big title, two rows
  // of deck chips) and the verdict landed 200px below the fold.
  await expectOnScreen(page, page.locator("[data-square]").last(), "the bottom of the board");

  await page.getByRole("button", { name: "Show answer" }).click();
  await expect(page.getByText(/The answer:/)).toBeVisible();
  expect(await page.evaluate(() => window.scrollY), "nothing should have scrolled").toBe(0);
  await expectOnScreen(page, page.getByText(/The answer:/).first(), "the verdict");
  await expectOnScreen(
    page,
    page.getByRole("button", { name: "Next", exact: true }).first(),
    "the Next button",
  );
});

test("drills: program is ranked by profile and a set opens", async ({ page }) => {
  await page.goto("/drills");
  await expect(page.getByText("Hanging pieces")).toBeVisible();
  await expect(page.getByText(/cycle \d+ · \d+\/60/).first()).toBeVisible();
  await expectNoHorizontalScroll(page);

  await page.getByText("Hanging pieces").first().click();
  // Setup move auto-plays, then the position is live.
  await expect(page.locator("[data-square]").first()).toBeVisible();
  await expect(page.getByText(/cycle \d+ ·/).filter({ visible: true }).first()).toBeVisible();
  await expectNoHorizontalScroll(page);
  await page.getByRole("button", { name: "Back to program" }).click();
  await expect(page.getByText(/chosen by what your own games/)).toBeVisible();
});

test("dashboard: today card names a concrete next action", async ({ page }) => {
  const today = await page.request.get("/api/today?tz=UTC").then((r) => r.json());
  expect(today).toHaveProperty("deckDue");
  expect(today).toHaveProperty("streak");

  await page.goto("/dashboard");
  const card = page.locator(".card", { hasText: "Today" }).first();
  await expect(card).toBeVisible();
  // Either there is work with a call to action, or it says so plainly.
  const hasWork = today.deckDue + today.deckNew + today.fundamentalsDue + today.openingsDue > 0;
  await expect(
    hasWork
      ? card.getByRole("link", { name: /Train|Re-verify|Recall/ }).first()
      : card.getByText(/Nothing due/),
  ).toBeVisible();
  await expectNoHorizontalScroll(page);
});

test("fundamentals: curriculum lists and a position loads", async ({ page }) => {
  await page.goto("/fundamentals");
  await expect(page.getByText("Queen checkmate")).toBeVisible();
  await expect(page.getByText(/mastered \d+\/\d+/i)).toBeVisible();
  // One list now, so the position opens from its own row rather than a
  // duplicate "recommended" card.
  await page.getByRole("button", { name: /Queen checkmate/ }).click();
  await expect(page.locator("[data-square]").first()).toBeVisible();
  await expect(page.getByText(/your job: win this/)).toBeVisible();
  await expectNoHorizontalScroll(page);
  await page.getByRole("button", { name: "Back to list" }).click();

  // The curriculum is not only endgames: attacking, defending and imbalance
  // positions each carry their own goal, and "convert" is not win or draw.
  for (const group of ["Attacking", "Defending", "Imbalances"]) {
    await expect(page.getByRole("heading", { name: group })).toBeVisible();
  }
  await page.getByRole("button", { name: /knight forks the rook/ }).click();
  await expect(page.locator("[data-square]").first()).toBeVisible();
  await expect(page.getByText(/your job: keep the advantage/)).toBeVisible();
  // The method has to be readable before the first move, not only after failing.
  await expect(page.getByText(/stand a knight move apart/)).toBeVisible();
  await expectNoHorizontalScroll(page);
  await page.getByRole("button", { name: "Back to list" }).click();
});

test("openings: learn a line, then play it from memory", async ({ page }) => {
  await page.goto("/openings");
  await expect(page.getByRole("heading", { name: "White: the Italian Game" })).toBeVisible();
  await expect(page.getByText(/learned \d+\/\d+/i)).toBeVisible();
  await expect(page.getByRole("heading", { name: /Free courses/ })).toBeVisible();

  const row = page.locator(".card", { hasText: "Legal's mate against the early pin" });
  await row.getByRole("button", { name: "Learn" }).click();
  await expect(page.locator("[data-square]").first()).toBeVisible();
  await page.getByRole("button", { name: "Next move →" }).click();
  await expect(page.getByText(/Takes the centre|1\.e4/).first()).toBeVisible();
  await expectNoHorizontalScroll(page);

  // Recall: a wrong move is refused and the line's move is named instead.
  await page.getByRole("button", { name: "Now play it from memory" }).click();
  await page.locator('[data-square="d2"]').click();
  await page.locator('[data-square="d4"]').click();
  await expect(page.getByText(/the line plays/)).toBeVisible();
  await page.locator('[data-square="e2"]').click();
  await page.locator('[data-square="e4"]').click();
  await expect(page.getByText(/misses 1/)).toBeVisible();
  await page.getByRole("button", { name: "Back to list" }).click();
});

test("a missing static asset 404s instead of crashing the shared layout", async ({ page }) => {
  // Paths the proxy matcher skips get no Clerk context; the layout must still
  // render the 404 rather than throwing and turning it into a 500.
  for (const path of ["/engine/does-not-exist.js", "/pieces/does-not-exist.svg"]) {
    const res = await page.request.get(path, { failOnStatusCode: false });
    expect(res.status(), `${path} should 404`).toBe(404);
  }
});

test("settings: board theme and time control live here, not on the board pages", async ({ page }) => {
  await page.goto("/train");
  // The theme swatches used to sit under every board, eating mobile space.
  await expect(page.getByRole("group", { name: "Board theme" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: /How this deck decides/ })).toBeVisible();

  await page.getByRole("link", { name: "Settings" }).click();
  await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
  const themes = page.getByRole("group", { name: "Board theme" });
  await expect(themes).toBeVisible();

  // Switching theme persists across a reload.
  await themes.getByRole("button", { name: /Green/ }).click();
  await expect(themes.getByRole("button", { name: /Green/ })).toHaveAttribute("aria-pressed", "true");
  await page.reload();
  await expect(
    page.getByRole("group", { name: "Board theme" }).getByRole("button", { name: /Green/ }),
  ).toHaveAttribute("aria-pressed", "true");
  await expectNoHorizontalScroll(page);

  // Restore the default so later runs start from a known state.
  await page.getByRole("group", { name: "Board theme" }).getByRole("button", { name: /Brown/ }).click();
});

test("plan and report render personalized content", async ({ page }) => {
  await page.goto("/plan");
  await expect(
    page.getByRole("heading", { name: "Your training plan" }).or(page.getByText("No plan yet.")),
  ).toBeVisible();
  await expectNoHorizontalScroll(page);

  await page.goto("/report");
  await expect(page.getByText("Blunders", { exact: true })).toBeVisible();
  await expect(page.getByText("What kind of mistakes")).toBeVisible();
  await expectNoHorizontalScroll(page);
});
