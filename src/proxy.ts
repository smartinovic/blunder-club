import { clerkMiddleware, createRouteMatcher } from "@clerk/nextjs/server";

// Every route that reads user data. API routes additionally check ownership
// themselves (requireUser + userId-scoped queries) — this only saves the
// signed-out visitor a pointless round trip and a broken-looking page.
const isProtected = createRouteMatcher([
  "/dashboard(.*)",
  "/train(.*)",
  "/drills(.*)",
  "/fundamentals(.*)",
  "/openings(.*)",
  "/plan(.*)",
  "/report(.*)",
  "/settings(.*)",
  "/api(.*)",
]);

export default clerkMiddleware(async (auth, req) => {
  if (isProtected(req)) {
    await auth.protect();
  }
});

export const config = {
  matcher: [
    "/((?!_next|engine|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest|wasm)).*)",
    "/(api|trpc)(.*)",
  ],
};
