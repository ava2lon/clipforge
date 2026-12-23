import { test, expect } from "@playwright/test";
import path from "node:path";
import fs from "node:fs";

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function pollJson(
  request: import("@playwright/test").APIRequestContext,
  url: string,
  isTerminal: (payload: Record<string, any>) => boolean,
  timeoutMs: number,
  headers: Record<string, string> = {},
) {
  const deadline = Date.now() + timeoutMs;
  let lastPayload: Record<string, any> = {};
  while (Date.now() < deadline) {
    const response = await request.get(url, { timeout: 60_000, headers });
    if (response.ok()) {
      lastPayload = await response.json();
      if (isTerminal(lastPayload)) return lastPayload;
    } else if (![429, 502, 503, 504].includes(response.status())) {
      throw new Error(`Polling ${url} failed with HTTP ${response.status()}: ${(await response.text()).slice(0, 500)}`);
    }
    await wait(10_000);
  }
  throw new Error(`Timed out polling ${url}. Last payload: ${JSON.stringify(lastPayload)}`);
}

test("authenticated upload → clipping → editor render → durable download", async ({ page }) => {
  test.setTimeout(165 * 60 * 1000);

  const email = process.env.E2E_TEST_EMAIL;
  const password = process.env.E2E_TEST_PASSWORD;
  const sourceFile = process.env.E2E_SOURCE_FILE || path.resolve("artifacts/test-source.mp4");
  const baseURL = process.env.E2E_BASE_URL || "https://clipforge-ai-ava2lon.vercel.app";
  const vercelBypassSecret = process.env.VERCEL_AUTOMATION_BYPASS_SECRET;
  if (!vercelBypassSecret) {
    throw new Error("Missing required workflow secret: VERCEL_AUTOMATION_BYPASS_SECRET");
  }
  const bypassHeaders = { "x-vercel-protection-bypass": vercelBypassSecret };
  const applicationOrigin = new URL(baseURL).origin;

  // Add the deployment-protection bypass only to requests for this app origin.
  // Never forward the secret to Supabase, the video CDN, or other third parties.
  await page.route("**/*", async (route) => {
    const requestUrl = new URL(route.request().url());
    if (requestUrl.origin !== applicationOrigin) {
      await route.continue();
      return;
    }
    await route.continue({
      headers: { ...route.request().headers(), ...bypassHeaders },
    });
  });

  for (const [name, value] of Object.entries({ E2E_TEST_EMAIL: email, E2E_TEST_PASSWORD: password })) {
    if (!value) throw new Error(`Missing required workflow secret/environment value: ${name}`);
  }
  if (!fs.existsSync(sourceFile)) throw new Error(`E2E source video does not exist: ${sourceFile}`);
  const sourceStat = fs.statSync(sourceFile);
  if (sourceStat.size <= 0 || sourceStat.size > 50_000_000) {
    throw new Error(`E2E source video must be between 1 byte and 50 MB; got ${sourceStat.size} bytes.`);
  }

  await page.goto(new URL("/login", baseURL).toString(), { waitUntil: "domcontentloaded" });
  const emailInput = page.locator("#email");
  const passwordInput = page.locator("#password");
  await expect(emailInput).toBeVisible({ timeout: 30_000 });
  await expect(passwordInput).toBeVisible({ timeout: 30_000 });
  await emailInput.fill(email!);
  await passwordInput.fill(password!);
  await page.getByRole("button", { name: "Log in", exact: true }).click();

  // The alert container is mounted even when empty. Only treat it as an
  // authentication failure when it contains actual text, and keep waiting while
  // the server action button remains in its Processing state.
  const authAlert = page.getByRole("alert");
  const loginButton = page.getByRole("button", { name: /^(Log in|Processing\.\.\.)$/ });
  let loginOutcome = "pending";
  let idleSince: number | null = null;
  const loginDeadline = Date.now() + 60_000;
  while (Date.now() < loginDeadline && loginOutcome === "pending") {
    const pathname = new URL(page.url()).pathname;
    if (pathname === "/dashboard" || pathname.startsWith("/dashboard/")) {
      loginOutcome = "dashboard";
      break;
    }

    const alertText = (await authAlert.innerText().catch(() => "")).trim();
    if (alertText.length > 0) {
      loginOutcome = `error: ${alertText}`;
      break;
    }

    const buttonText = (await loginButton.innerText().catch(() => "")).trim();
    const buttonDisabled = await loginButton.isDisabled().catch(() => false);
    if (buttonText === "Log in" && !buttonDisabled) {
      // A Server Action can finish before the App Router completes its redirect
      // navigation. Require a sustained idle state before classifying this as
      // a missing redirect; a single idle poll is not sufficient evidence.
      idleSince ??= Date.now();
      if (Date.now() - idleSince >= 5_000) {
        loginOutcome = "completed-without-redirect";
        break;
      }
    } else {
      idleSince = null;
    }

    await wait(500);
  }

  if (loginOutcome === "pending") {
    const buttonText = (await loginButton.innerText().catch(() => "unavailable")).trim();
    throw new Error(`Login action timed out after 60 seconds (current path: ${new URL(page.url()).pathname}, button: ${buttonText}).`);
  }

  if (loginOutcome !== "dashboard") {
    const authError = loginOutcome.startsWith("error: ")
      ? loginOutcome.slice("error: ".length)
      : "Login action completed but did not navigate to /dashboard.";
    throw new Error(`Authentication failed before upload: ${authError} (current path: ${new URL(page.url()).pathname})`);
  }

  await page.goto("/dashboard/upload");
  const projectSelect = page.locator("#clipforge-project-id");
  await expect(projectSelect.locator("option").first()).not.toHaveText("Loading projects...", { timeout: 30_000 });

  let projectOptions = await projectSelect.locator("option").evaluateAll((options) =>
    options
      .map((option) => ({
        value: (option as HTMLOptionElement).value,
        label: option.textContent?.trim() ?? "",
      }))
      .filter((option) => option.value),
  );

  // Dedicated E2E accounts may start without a project. Exercise the same
  // first-party project-creation flow exposed to normal users.
  if (projectOptions.length === 0) {
    // The authenticated E2E job targets the Vercel production deployment. Wait for
    // the deployment to expose the project-creation control before interacting;
    // CI can start before Vercel has finished promoting the commit.
    const newProjectNameInput = page.locator("#clipforge-new-project-name");
    await expect(newProjectNameInput).toBeVisible({ timeout: 5 * 60_000 });
    await newProjectNameInput.fill(`E2E lifecycle ${new Date().toISOString()}`);
    await page.getByRole("button", { name: "Create project", exact: true }).click();
    await expect(projectSelect).toBeEnabled({ timeout: 30_000 });
    await expect.poll(async () => projectSelect.locator("option").count(), { timeout: 30_000 }).toBeGreaterThan(1);
    projectOptions = await projectSelect.locator("option").evaluateAll((options) =>
      options
        .map((option) => ({
          value: (option as HTMLOptionElement).value,
          label: option.textContent?.trim() ?? "",
        }))
        .filter((option) => option.value),
    );
  } else {
    await expect(projectSelect).toBeEnabled({ timeout: 30_000 });
  }

  expect(projectOptions.length, "The authenticated account must have a selectable project.").toBeGreaterThan(0);
  // Select the first project returned for this authenticated account. No project
  // UUID needs to be stored as a GitHub secret.
  await projectSelect.selectOption(projectOptions[0].value);

  await page.locator("#clipforge-video").setInputFiles(sourceFile);
  const submitResponsePromise = page.waitForResponse((response) =>
    response.url().includes("/api/studio/jobs") &&
    response.request().method() === "POST",
    { timeout: 60_000 },
  );
  await page.getByRole("button", { name: "Upload and generate clips" }).click();

  const submitResponse = await submitResponsePromise;
  const submitted = await submitResponse.json();
  expect(submitResponse.status(), JSON.stringify(submitted)).toBe(202);
  expect(submitted.jobId).toMatch(/^[a-f0-9-]{36}$/);
  const jobId = submitted.jobId as string;
  const originalRequest = submitResponse.request().postDataJSON() as Record<string, unknown>;
  expect(originalRequest.clientJobId).toBe(jobId);
  expect(String(originalRequest.clientJobId)).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);

  // Replay the exact request twice. Both responses must resolve to the same
  // owned job instead of reserving quota or creating additional worker jobs.
  const [replayA, replayB] = await Promise.all([
    page.request.post("/api/studio/jobs", { data: originalRequest, timeout: 60_000, headers: bypassHeaders }),
    page.request.post("/api/studio/jobs", { data: originalRequest, timeout: 60_000, headers: bypassHeaders }),
  ]);
  const [replayedA, replayedB] = await Promise.all([replayA.json(), replayB.json()]);
  expect(replayA.status(), JSON.stringify(replayedA)).toBe(202);
  expect(replayB.status(), JSON.stringify(replayedB)).toBe(202);
  expect(replayedA.jobId).toBe(jobId);
  expect(replayedB.jobId).toBe(jobId);
  expect(replayedA.idempotentReplay || replayedB.idempotentReplay).toBeTruthy();

  expect(await page.evaluate(() => window.sessionStorage.getItem("clipforge:last-job-id"))).toBe(jobId);
  const persistedRequest = await page.evaluate(() => window.sessionStorage.getItem("clipforge:last-job-request"));
  expect(persistedRequest, "The original idempotent request must survive a page reload").toBeTruthy();
  expect(JSON.parse(persistedRequest!).projectId).toBe(projectOptions[0].value);
  await page.reload();
  await expect(page.locator('section[aria-live="polite"]').first()).toBeVisible({ timeout: 30_000 });

  const job = await pollJson(
    page.request,
    `/api/studio/jobs/${jobId}`,
    (payload) => ["completed", "failed"].includes(String(payload.status).toLowerCase()),
    110 * 60 * 1000,
    bypassHeaders,
  );
  expect(job.status, JSON.stringify(job)).toBe("completed");
  expect(job.artifactPersisted, "The generated ZIP must be persisted in private Supabase Storage").toBe(true);

  const manifestResponse = await page.request.get(`/api/studio/jobs/${jobId}/manifest`, { headers: bypassHeaders });
  const manifest = await manifestResponse.json();
  expect(manifestResponse.ok(), JSON.stringify(manifest)).toBeTruthy();
  expect(Array.isArray(manifest.clips)).toBe(true);
  expect(manifest.clips.length, "The source must produce at least one clip").toBeGreaterThan(0);

  const clip = manifest.clips[0];
  expect(clip.name).toMatch(/^clip-\d{2}\.mp4$/);
  const clipDuration = Number(clip.duration);
  expect(clipDuration).toBeGreaterThan(0.25);

  // Exercise the manifest-backed My Clips library using the job created above.
  // This validates discovery, preview and download through authenticated routes.
  await page.goto("/dashboard/clips");
  const clipPreview = page.getByLabel(`Preview ${clip.name}`);
  await expect(clipPreview).toBeVisible({ timeout: 60_000 });

  const libraryPreview = await page.request.get(
    `/api/studio/jobs/${jobId}/clips/${encodeURIComponent(clip.name)}`,
    { timeout: 120_000, headers: bypassHeaders },
  );
  expect([200, 206], `Library preview failed: HTTP ${libraryPreview.status()}`).toContain(libraryPreview.status());
  expect(libraryPreview.headers()["content-type"]).toContain("video/mp4");

  const libraryDownload = await page.request.get(
    `/api/studio/jobs/${jobId}/clips/${encodeURIComponent(clip.name)}?download=1`,
    { timeout: 120_000, headers: bypassHeaders },
  );
  expect(libraryDownload.ok(), `Library download failed: HTTP ${libraryDownload.status()}`).toBeTruthy();
  expect(libraryDownload.headers()["content-disposition"]).toContain("attachment");
  expect((await libraryDownload.body()).byteLength).toBeGreaterThan(1024);

  const searchBox = page.getByLabel("Search clips");
  await searchBox.fill(String(clip.transcript || "").slice(0, 16));
  await expect(clipPreview).toBeVisible();
  await searchBox.clear();

  const saveResponse = await page.request.post(
    `/api/studio/jobs/${jobId}/clips/${clip.name}/edits`,
    {
      data: {
        trim_start: 0,
        trim_end: Math.min(clipDuration, 10),
        captions: [],
        aspect_ratio: "9:16",
        caption_style: "karaoke",
        caption_position: "bottom",
        transition: "none",
        transition_duration: 0,
        brand_template: "classic",
      },
      timeout: 60_000,
      headers: bypassHeaders,
    },
  );
  const saved = await saveResponse.json();
  expect(saveResponse.status(), JSON.stringify(saved)).toBe(201);
  expect(saved.edit_id).toMatch(/^[a-f0-9]{32}$/);
  const editId = saved.edit_id as string;

  // Exercise the actual Studio editor controls: saved configuration and
  // rendered output are separate actions, and a saved draft must not appear dirty.
  await page.goto(`/dashboard/studio/${jobId}/editor`);
  await expect(page.getByRole("heading", { name: "Studio editor" })).toBeVisible({ timeout: 60_000 });

  // Verify the side panels collapse into usable drawers on mobile widths.
  await page.setViewportSize({ width: 390, height: 844 });
  const transcriptPanelButton = page.getByRole("button", { name: "Transcript & context" });
  await expect(transcriptPanelButton).toBeVisible();
  await transcriptPanelButton.click();
  await expect(page.getByRole("heading", { name: "Editable word-level transcript" })).toBeVisible();
  await page.getByRole("button", { name: "Close", exact: true }).click();
  const settingsPanelButton = page.getByRole("button", { name: "Edit properties" });
  await settingsPanelButton.click();
  await expect(page.getByRole("heading", { name: "Output settings" })).toBeVisible();
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await page.setViewportSize({ width: 1280, height: 900 });

  const saveButton = page.getByRole("button", { name: "Save changes", exact: true });
  await expect(saveButton).toBeDisabled({ timeout: 60_000 });
  const renderButton = page.getByRole("button", { name: "Render MP4", exact: true });
  await expect(renderButton).toBeEnabled({ timeout: 60_000 });
  const renderResponsePromise = page.waitForResponse((response) =>
    response.url().includes(`/api/studio/jobs/${jobId}/edits/${editId}`)
      && response.request().method() === "POST",
    { timeout: 60_000 },
  );
  await renderButton.click();
  const renderResponse = await renderResponsePromise;
  const renderPayload = await renderResponse.json();
  expect(renderResponse.status(), JSON.stringify(renderPayload)).toBe(202);

  const edit = await pollJson(
    page.request,
    `/api/studio/jobs/${jobId}/edits/${editId}`,
    (payload) => ["COMPLETED", "FAILED"].includes(String(payload.state).toUpperCase()),
    45 * 60 * 1000,
    bypassHeaders,
  );
  expect(edit.state, JSON.stringify(edit)).toBe("COMPLETED");
  expect(edit.artifactPersisted, "Edited MP4 must be persisted in private Supabase Storage").toBe(true);
  await expect(page.getByRole("link", { name: "Download edited MP4" })).toBeVisible({ timeout: 30_000 });

  const download = await page.request.get(`/api/studio/jobs/${jobId}/edits/${editId}/download`, {
    timeout: 120_000,
    headers: bypassHeaders,
  });
  expect(download.ok(), `Edited download failed: HTTP ${download.status()}`).toBeTruthy();
  expect(download.headers()["content-type"]).toContain("video/mp4");
  const bytes = await download.body();
  expect(bytes.byteLength).toBeGreaterThan(1024);
  expect(bytes.subarray(4, 8).toString("ascii")).toBe("ftyp");
});
