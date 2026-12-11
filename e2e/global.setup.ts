import { clerkSetup, setupClerkTestingToken } from "@clerk/testing/playwright";
import { expect, test as setup } from "@playwright/test";

// The e2e user exists in the dev Clerk instance (created via the app's own
// sign-up flow with Clerk's test-email convention). Test emails accept the
// fixed verification code 424242 when a new-device check appears.
const E2E_EMAIL = "e2e+clerk_test@example.com";
const E2E_PASSWORD = process.env.E2E_CLERK_PASSWORD;
if (!E2E_PASSWORD) {
  throw new Error("E2E_CLERK_PASSWORD is not set — put the e2e user's password in .env.local");
}

setup.describe.configure({ mode: "serial" });

setup("authenticate", async ({ page }) => {
  await clerkSetup();
  await setupClerkTestingToken({ page });

  await page.goto("/sign-in");
  const email = page.locator('input[name="identifier"]');
  await email.waitFor({ state: "visible" });
  await email.fill(E2E_EMAIL);
  await page.getByRole("button", { name: /^Continue/ }).click();

  const password = page.locator('input[name="password"]');
  await password.waitFor({ state: "visible" });
  await password.fill(E2E_PASSWORD);
  await page.getByRole("button", { name: /^Continue/ }).click();

  // New-device verification may or may not appear.
  const otpOrDashboard = await Promise.race([
    page.getByText("Check your email").waitFor({ state: "visible", timeout: 15_000 }).then(() => "otp" as const),
    page.getByText("Linked accounts").waitFor({ state: "visible", timeout: 15_000 }).then(() => "in" as const),
  ]);
  if (otpOrDashboard === "otp") {
    await page.keyboard.type("424242", { delay: 60 });
    await expect(page.getByText("Linked accounts")).toBeVisible({ timeout: 20_000 });
  }

  await page.context().storageState({ path: "e2e/.auth/user.json" });
});
