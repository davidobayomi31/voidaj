// Real-browser tests (e2e/). They drive the app the way people do: a phone
// screen and a desktop screen, tapping the same buttons, with the real
// server and a real database behind it.
//
// Two ways to run:
//   - Full run (CI's "Browser tests" job, and locally): starts the built app
//     with `node server/index.js` on a throwaway database and runs every
//     test, including ones that make accounts and posts.
//       npm run build && npx playwright install chromium webkit
//       DATABASE_URL=postgres://…/voidaj_e2e npm run test:e2e
//   - Against a deployed site: set E2E_BASE_URL (a Vercel preview, say).
//     Only tests tagged @live run, because those don't make accounts or
//     posts; the signed-in ones need E2E_EMAIL and E2E_PASSWORD for an
//     existing test account and are skipped without them.
import { defineConfig, devices } from '@playwright/test'

const live = process.env.E2E_BASE_URL
const port = Number(process.env.E2E_PORT || 8790)
// E2E_CHANNEL=chrome runs the two Chrome projects in the Chrome already on
// this machine, with nothing to download.
const channel = process.env.E2E_CHANNEL || undefined
// The QA robot gets a pretend camera and microphone (Chrome only), so taking a
// photo and recording a voice message can be pressed too.
const pretend = process.env.QA ? { launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] }, permissions: ['camera', 'microphone', 'clipboard-read', 'clipboard-write'] } : {}
const baseURL = live || `http://localhost:${port}`
// Vercel previews can sit behind Vercel's login. Its "Protection Bypass for
// Automation" secret lets tests through (Vercel → Settings → Deployment
// Protection).
const bypass = process.env.VERCEL_AUTOMATION_BYPASS_SECRET
  ? { 'x-vercel-protection-bypass': process.env.VERCEL_AUTOMATION_BYPASS_SECRET, 'x-vercel-set-bypass-cookie': 'true' }
  : undefined

export default defineConfig({
  testDir: 'e2e',
  // The QA robot (e2e/qa) takes much longer, so it has its own GitHub job
  // (.github/workflows/qa-robot.yml) and only runs when asked: QA=1.
  testIgnore: process.env.QA ? undefined : /qa\//,
  // Accounts and posts are separate per test, so files can run side by side.
  fullyParallel: true,
  workers: process.env.CI ? 3 : undefined,
  forbidOnly: !!process.env.CI,
  // One retry in CI, so a slow runner doesn't fail a pull request; a test
  // that only passes on retry is still listed as "flaky" in the report.
  retries: process.env.CI ? 1 : 0,
  timeout: 45_000,
  expect: { timeout: 10_000 },
  grep: live ? /@live/ : undefined,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }], ['github']] : [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL,
    extraHTTPHeaders: bypass,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: channel ? 'off' : 'retain-on-failure', // recording needs Playwright's own download
  },
  projects: [
    // Most VOIDAJ members are on Android phones.
    { name: 'android-phone', use: { ...devices['Pixel 7'], channel, ...pretend } },
    // iPhone Safari's engine.
    { name: 'iphone', use: { ...devices['iPhone 13'] } },
    { name: 'desktop', use: { ...devices['Desktop Chrome'], channel, viewport: { width: 1366, height: 800 }, ...pretend } },
  ],
  webServer: live ? undefined : {
    command: 'node server/index.js',
    url: `${baseURL}/api/health`,
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
    stdout: 'pipe',
    env: {
      API_PORT: String(port),
      DATABASE_URL: process.env.DATABASE_URL || 'postgres://postgres@127.0.0.1:5432/voidaj_e2e',
      JWT_SECRET: 'e2e-secret-that-is-long-enough-to-sign-tokens',
      // Every test signs up from the same address; the limits themselves
      // are tested in test/account-errors.test.js.
      RATE_LIMITS: 'off',
      // The sign-up code step, as on voidaj.com. Without email set up the
      // code is shown on the page (not in production), so a test can type it.
      SIGNUP_CODE_FIRST: '1',
      SHOW_SAMPLES: 'off',
      RESEND_API_KEY: '', ANTHROPIC_API_KEY: '', PAYSTACK_SECRET_KEY: '', ELEVENLABS_API_KEY: '',
      SUPABASE_URL: '', SUPABASE_SERVICE_ROLE_KEY: '',
      LIVEKIT_URL: '', LIVEKIT_API_KEY: '', LIVEKIT_API_SECRET: '',
      VAPID_PUBLIC_KEY: '', VAPID_PRIVATE_KEY: '',
      R2_ACCOUNT_ID: '', R2_ACCESS_KEY_ID: '', R2_SECRET_ACCESS_KEY: '', R2_PUBLIC_URL: '',
    },
  },
})
