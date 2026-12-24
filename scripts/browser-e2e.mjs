#!/usr/bin/env node
/**
 * Browser end-to-end walkthrough of the built Twiggy Genie app.
 *
 * Usage:
 *   npm run build
 *   npx vite preview --port 4173 --host 127.0.0.1 &
 *   npx playwright install chromium      (once)
 *   node scripts/browser-e2e.mjs
 *
 * Env:
 *   TWIGGY_BASE   base URL of the preview server (default http://127.0.0.1:4173)
 *   TWIGGY_SHOTS  where to write screenshots (default docs/screenshots)
 *
 * It drives the app like a person would: landing → Genie order → confirmation →
 * live order update → profile → engine room → discover/menu → orders/tracker →
 * sign out/in → mobile landing/preview/cart. It asserts key outcomes and exits
 * non-zero if any assertion or browser console warning fails.
 */
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";

const BASE = process.env.TWIGGY_BASE ?? "http://127.0.0.1:4173";
const SHOTS = process.env.TWIGGY_SHOTS ?? "docs/screenshots";
mkdirSync(SHOTS, { recursive: true });

const failures = [];
const consoleErrors = [];
const ok = (condition, label) => {
  if (condition) console.log(`  ok   ${label}`);
  else {
    failures.push(label);
    console.log(`  FAIL ${label}`);
  }
};

const browser = await chromium.launch({ headless: true });

async function newPage(context, tag) {
  const page = await context.newPage();
  page.on("pageerror", (error) => consoleErrors.push(`[${tag}] pageerror: ${error.message}`));
  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(`[${tag}] console: ${message.text()}`);
  });
  return page;
}

async function shot(page, name) {
  await page.screenshot({ path: `${SHOTS}/${name}.jpg`, type: "jpeg", quality: 82 });
  console.log(`  shot ${name}.jpg`);
}

const count = async (locator) => locator.count();
const within = async (page, selector, text, timeout = 30000) =>
  (await page.locator(selector).innerText()).includes(text);

// ===========================================================================
// 1. Desktop journey (1440 × 900)
// ===========================================================================
console.log("\nDesktop (1440 × 900)");
const desktop = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "en-IN" });
const page = await newPage(desktop, "desktop");
await page.goto(BASE, { waitUntil: "networkidle" });
await page.locator("#genie-composer").waitFor({ timeout: 30000 });
await page.waitForTimeout(500);

const THREAD = '[aria-label="Conversation with Genie"]';
ok(await page.getByText("Say the word.").first().isVisible(), "landing headline is visible");
ok(await page.locator("aside").getByText("Your taste profile").isVisible(), "cart panel shows the taste profile");
await shot(page, "01-landing");

// --- A real order through Genie ---
await page.getByRole("button", { name: "Something spicy, under ₹300" }).click();
const confirm = page.getByRole("button", { name: /Yes, place my order/i }).first();
await confirm.waitFor({ timeout: 30000 }).catch(() => undefined);
ok((await count(confirm)) > 0, "Genie builds a cart and shows a final-check preview (not an order)");
ok(await page.getByText("Final check", { exact: false }).first().isVisible(), "preview card is labelled Final check");
ok((await page.locator("aside").innerText()).includes("All-in total"), "cart panel shows the live all-in total");
await page.waitForTimeout(400);
await shot(page, "02-final-check");

if ((await count(confirm)) > 0) {
  await confirm.click();
  const placed = page.getByText("Done — your order", { exact: false }).first();
  await placed.waitFor({ timeout: 30000 }).catch(() => undefined);
  ok((await count(placed)) > 0, "a yes places the order and Genie confirms it with an order id");
  await page.waitForTimeout(500);
  await shot(page, "03-order-placed");
  ok((await page.locator("aside").innerText()).includes("Your next meal starts"), "cart is emptied after the order is placed");

  // Status updates are pushed into the chat by the browser order ticker.
  let liveUpdateSeen = false;
  for (let attempt = 0; attempt < 12 && !liveUpdateSeen; attempt += 1) {
    await page.waitForTimeout(1000);
    liveUpdateSeen = await within(page, THREAD, "has accepted").catch(() => false);
  }
  ok(liveUpdateSeen, "kitchen acceptance is pushed into the chat as an order update");
  await shot(page, "04-live-order-update");
  ok(/order update/i.test(await page.locator(THREAD).innerText()), "update is labelled Order update");
}

// --- Taste profile ---
await page.getByRole("button", { name: "Open taste profile" }).click();
await page.getByText("Make Genie").waitFor({ timeout: 8000 });
ok((await count(page.getByLabel("Usual budget per order"))) === 1, "profile editor exposes the usual budget field");
ok((await page.getByRole("group", { name: "Diet preference" }).getByRole("button", { pressed: true }).innerText()).includes("Vegetarian"), "profile shows the saved vegetarian preference");
await page.waitForTimeout(350);
await shot(page, "05-taste-profile");
await page.getByRole("button", { name: "Close profile" }).click();
await page.waitForTimeout(250);

// --- Engine room ---
await page.getByRole("button", { name: /MCP · live/i }).click();
await page.getByText("The engine room.").waitFor({ timeout: 8000 });
const engineText = await page.getByRole("dialog").innerText();
ok(/46\s*\/\s*48/.test(engineText.replace(/\s+/g, " ")), "engine room shows the 46/48 evaluation baseline");
ok(engineText.includes("place_order") && engineText.includes("preview_order"), "engine room lists the tool contract");
ok(engineText.includes("api/eval/token"), "engine room documents the test-token contract");
await page.waitForTimeout(350);
await shot(page, "06-engine-room");

// Re-run the evaluator live from the browser.
const rerun = page.getByRole("button", { name: /Run evals again/i });
if ((await count(rerun)) > 0) {
  await rerun.click();
  await page.getByRole("button", { name: /Run evals again/i }).waitFor({ timeout: 30000 }).catch(() => undefined);
  await page.waitForTimeout(1200);
  const after = (await page.getByRole("dialog").innerText()).replace(/\s+/g, " ");
  ok(/46\s*\/\s*48/.test(after), "in-browser re-run of the evaluator reports 46/48");
}
await page.getByRole("button", { name: "Close engine room" }).click();
await page.waitForTimeout(250);

// --- Discover + menu ---
await page.getByRole("button", { name: "Discover", exact: true }).first().click();
await page.getByText("Good food,").waitFor({ timeout: 8000 });
await page.waitForTimeout(400);
const kitchens = await count(page.getByRole("button", { name: /Open .* menu/i }));
ok(kitchens >= 15, `discover lists the city's kitchens (${kitchens} found)`);
await shot(page, "07-discover");
await page.getByRole("button", { name: /Open .* menu/i }).first().click();
await page.getByRole("button", { name: "Close menu" }).waitFor({ timeout: 8000 });
await page.waitForTimeout(300);
ok((await page.getByRole("dialog").innerText()).includes("Only what fits me"), "menu browser marks profile-safe dishes and offers a fits-me filter");
await shot(page, "08-menu");
await page.getByRole("button", { name: "Close menu" }).click();
await page.waitForTimeout(250);

// --- Orders + tracker ---
await page.getByRole("button", { name: "Orders", exact: true }).first().click();
await page.getByText("From craving").waitFor({ timeout: 8000 });
await page.waitForTimeout(400);
ok((await count(page.getByRole("button", { name: /Track order/i }))) >= 1, "the placed order appears in Orders");
await shot(page, "09-orders");
const track = page.getByRole("button", { name: /Track order/i }).first();
if ((await count(track)) > 0) {
  await track.click();
  await page.getByText("Live order").waitFor({ timeout: 8000 });
  await page.waitForTimeout(400);
  ok((await page.getByRole("dialog").innerText()).includes("Paid on delivery"), "tracker shows status, bill and payment method");
  await shot(page, "10-order-tracker");
  await page.keyboard.press("Escape");
  await page.waitForTimeout(200);
}

// --- Sign out → auth screen → demo sign in again ---
await page.getByRole("button", { name: "Open taste profile" }).click();
await page.getByRole("button", { name: "Sign out" }).click();
await page.getByText("Welcome back.").waitFor({ timeout: 8000 });
await page.waitForTimeout(300);
await shot(page, "11-sign-in");
ok((await page.getByRole("button", { name: /Explore the demo account/i }).count()) === 1, "signed-out screen offers the demo account");
await page.getByRole("button", { name: /Explore the demo account/i }).click();
await page.locator("#genie-composer").waitFor({ timeout: 15000 });
await page.getByText("Done — your order", { exact: false }).first().waitFor({ timeout: 8000 }).catch(() => undefined);
ok(await within(page, THREAD, "Done — your order").catch(() => false), "chat history and order survive signing out and back in");
await desktop.close();

// ===========================================================================
// 2. Mobile journey (390 × 844)
// ===========================================================================
console.log("\nMobile (390 × 844)");
const mobile = await browser.newContext({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
  locale: "en-IN",
});
const m = await newPage(mobile, "mobile");
await m.goto(BASE, { waitUntil: "networkidle" });
await m.locator("#genie-composer").waitFor({ timeout: 30000 });
await m.waitForTimeout(500);
// A server-backed demo account can already have chat history from the desktop pass.
const mobileNewChat = m.getByRole("button", { name: "New chat" });
if ((await count(mobileNewChat)) > 0) {
  await mobileNewChat.click();
}
await m.getByText("Say the word.").first().waitFor({ timeout: 8000 });
ok(await m.getByText("Say the word.").first().isVisible(), "mobile landing headline is visible");
ok(await m.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), "no horizontal overflow on mobile");
ok((await count(m.locator(".mobile-tabbar"))) === 1, "mobile tab bar is present");
await shot(m, "12-mobile-landing");

await m.locator("#genie-composer").fill("A light Jain lunch");
await m.locator("#genie-composer").press("Enter");
const mConfirm = m.getByRole("button", { name: /Yes, place my order/i }).first();
await mConfirm.waitFor({ timeout: 30000 }).catch(() => undefined);
ok((await count(mConfirm)) > 0, "mobile composer builds a preview with a confirm button");
await m.waitForTimeout(500);
await shot(m, "13-mobile-final-check");

const openCart = m.getByRole("button", { name: /Open cart/i }).first();
if ((await count(openCart)) > 0) {
  await openCart.click();
  await m.waitForTimeout(450);
  const cartText = await m.locator('[aria-label="Your cart"]').last().innerText();
  ok(cartText.includes("All-in total") && cartText.includes("Usual budget"), "mobile cart sheet shows the live bill and usual budget");
  await shot(m, "14-mobile-cart");
  const closeCart = m.getByRole("button", { name: "Close cart" }).first();
  if ((await count(closeCart)) > 0) await closeCart.click();
  await m.waitForTimeout(250);
}
await mobile.close();
await browser.close();

// ===========================================================================
// 3. Result
// ===========================================================================
if (consoleErrors.length) {
  console.log("\nBrowser errors:");
  for (const error of consoleErrors) console.log(`  ${error}`);
}
const hardFailures = [...failures];
console.log(
  `\nBrowser E2E: ${hardFailures.length === 0 && consoleErrors.length === 0 ? "PASS" : "FAIL"} — ${failures.length} failed assertion(s), ${consoleErrors.length} browser error(s)`,
);
if (consoleErrors.length) process.exitCode = 1;
if (failures.length) {
  for (const failure of failures) console.log(`  ✗ ${failure}`);
  process.exitCode = 1;
}
