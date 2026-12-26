import fs from "node:fs";
import path from "node:path";
import { defineConfig, devices } from "@playwright/test";

const localCachedChrome = path.join(
  process.env.LOCALAPPDATA || "",
  "ms-playwright",
  "chromium-1255",
  "chrome-win64",
  "chrome.exe"
);

export default defineConfig({
  testDir: "./tests/e2e",
  timeout: 45_000,
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [["list"]],
  use: {
    baseURL:
      process.env.BASE_URL || "https://synqronize-58ae5e317e4c.herokuapp.com",
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
    actionTimeout: 12_000,
    ...(fs.existsSync(localCachedChrome)
      ? { launchOptions: { executablePath: localCachedChrome } }
      : {}),
  },
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1440, height: 900 },
      },
    },
  ],
});
