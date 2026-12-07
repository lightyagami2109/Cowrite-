import { expect, test, type Browser, type Page } from "@playwright/test";

let counter = 0;

async function signUp(browser: Browser, name: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto("/register");
  await page.getByLabel("Name").fill(name);
  await page.getByLabel("Email").fill(`${name.toLowerCase()}-${Date.now()}-${++counter}@example.com`);
  await page.getByLabel("Password").fill("password123");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("heading", { name: "Documents", exact: true })).toBeVisible();
  return page;
}

/** Owner creates a share link and returns its URL (read from the page, no clipboard needed). */
async function createLink(owner: Page, kind: "edit" | "view-only"): Promise<string> {
  await owner.getByRole("button", { name: "Share" }).click();
  await owner.getByLabel("Access for new link").selectOption(kind === "edit" ? "editor" : "viewer");
  const responsePromise = owner.waitForResponse((r) => r.url().includes("/share-links") && r.request().method() === "POST");
  await owner.getByRole("button", { name: "Create link" }).click();
  const { token } = await (await responsePromise).json();
  await owner.keyboard.press("Escape");
  return `/join/${token}`;
}

test("sign-in is required", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/login/);
});

test("two users edit live, comment, and a viewer cannot edit", async ({ browser }) => {
  const alice = await signUp(browser, "Alice");
  const bob = await signUp(browser, "Bob");
  const vic = await signUp(browser, "Vic");

  await alice.getByRole("button", { name: "New document" }).click();
  await expect(alice.getByRole("status", { name: "Live" })).toBeVisible();
  await alice.getByLabel("Document title").fill("Team plan");
  await alice.locator(".cowrite-editor").click();
  await alice.keyboard.type("Hello from Alice");

  // Bob joins with an edit link
  const editLink = await createLink(alice, "edit");
  await bob.goto(editLink);
  await expect(bob.getByLabel("Document title")).toHaveValue("Team plan");
  await expect(bob.locator(".cowrite-editor")).toContainText("Hello from Alice");

  await bob.locator(".cowrite-editor").click();
  await bob.keyboard.press("End");
  await bob.keyboard.type(" and Bob");
  await expect(alice.locator(".cowrite-editor")).toContainText("Hello from Alice and Bob");

  // Comment on a selection, visible to Bob
  await alice.locator(".cowrite-editor p").first().click();
  await alice.keyboard.press("End");
  for (let i = 0; i < 3; i++) await alice.keyboard.press("Shift+ArrowLeft");
  await alice.getByRole("button", { name: "Comment on selection" }).click();
  await alice.getByLabel("Add a comment…").fill("Nice work");
  await alice.getByRole("button", { name: "Comment", exact: true }).click();
  await expect(bob.locator(".comment-mark")).toHaveCount(1);

  // Vic joins view-only: sees text, cannot type
  const viewLink = await createLink(alice, "view-only");
  await vic.goto(viewLink);
  await expect(vic.locator(".cowrite-editor")).toContainText("Hello from Alice and Bob");
  await expect(vic.getByText("View only", { exact: true })).toBeVisible();
  await expect(vic.locator(".cowrite-editor")).toHaveAttribute("contenteditable", "false");

  await expect(alice.getByLabel("3 people in this document")).toBeVisible();
});

test("version history restores an older version for everyone", async ({ browser }) => {
  const alice = await signUp(browser, "Hana");
  await alice.getByRole("button", { name: "New document" }).click();
  await expect(alice.getByRole("status", { name: "Live" })).toBeVisible();
  const editor = alice.locator(".cowrite-editor:not(.cowrite-editor--preview)");
  await editor.click();
  await alice.keyboard.type("First draft");

  await alice.getByRole("button", { name: "Version history" }).click();
  await alice.getByLabel("Version name").fill("Draft 1");
  await alice.getByRole("button", { name: "Save", exact: true }).click();
  await expect(alice.getByText("Draft 1")).toBeVisible();

  await editor.click();
  await alice.keyboard.press("End");
  await alice.keyboard.type(" plus a mistake");
  await expect(editor).toContainText("plus a mistake");

  await alice.getByText("Draft 1").click();
  alice.once("dialog", (d) => void d.accept());
  await alice.getByRole("button", { name: "Restore this version" }).click();
  await expect(editor).not.toContainText("plus a mistake");
  await expect(editor).toContainText("First draft");
});

test("writing tools: slash menu, table, checklist, colour, find and replace, export", async ({ browser }) => {
  const page = await signUp(browser, "Writer");
  await page.getByRole("button", { name: "New document" }).click();
  await expect(page.getByRole("status", { name: "Live" })).toBeVisible();
  const editor = page.locator("article .cowrite-editor");
  await editor.click();

  // "/" menu inserts blocks
  await page.keyboard.type("/h2");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Plan");
  await page.keyboard.press("Enter");
  await expect(editor.locator("h2")).toHaveText("Plan");

  // Checklist
  await page.getByRole("button", { name: "Checklist" }).click();
  await page.keyboard.type("Draft the intro");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await expect(editor.locator('ul[data-type="taskList"] li')).toHaveCount(1);

  // Text colour on a selection
  await page.keyboard.type("Important note");
  for (let i = 0; i < 4; i++) await page.keyboard.press("Shift+ArrowLeft");
  await page.getByLabel("Text colour").click();
  await page.getByRole("button", { name: "Red", exact: true }).click();
  await expect(editor.locator('span[style*="--tc-red"]')).toHaveText("note");
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");

  // Table
  await page.keyboard.type("/table");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Owner");
  await expect(editor.locator("table th").first()).toHaveText("Owner");
  await page.getByRole("button", { name: "Insert row below" }).click();
  await expect(editor.locator("table tr")).toHaveCount(4);

  // Find and replace
  await page.getByRole("button", { name: "Find and replace" }).click();
  await page.getByLabel("Find", { exact: true }).fill("Owner");
  await expect(page.getByText("1 of 1", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Replace", exact: true }).click();
  await page.getByLabel("Replace with").fill("Lead");
  await page.getByRole("button", { name: "Replace all" }).click();
  await expect(editor.locator("table th").first()).toHaveText("Lead");

  // Export to Markdown keeps the structure
  const download = page.waitForEvent("download");
  await page.getByLabel("Export").click();
  await page.getByRole("menuitem", { name: "Markdown" }).click();
  const file = await download;
  const text = await (await file.createReadStream()).toArray().then((c) => Buffer.concat(c).toString());
  expect(text).toContain("## Plan");
  expect(text).toContain("- [ ] Draft the intro");
  expect(text).toContain("| Lead |");
});
