// ─────────────────────────────────────────────────────────────────────────────
// WHERE CHROMIUM IS
//
// Every suite in this directory used to carry the same line:
//
//     const EXE = '/opt/pw-browsers/chromium-1194/chrome-linux/chrome';
//
// Twenty copies of a path with a BUILD NUMBER in it. The sandbox was rebuilt
// on 29 November with Chromium 1243 in `chrome-linux64` rather than
// `chrome-linux`, and all twenty suites stopped launching at once — not with
// a test failure, which would have been fine, but with
// "Failed to launch chromium because executable doesn't exist", which reads
// like the browser tests are broken rather than the path is.
//
// Playwright already knows where its own browser is. Ask it.
//
// `EXE` is `undefined` when Playwright's default is good, and launch()
// ignores an undefined option — so the normal case is simply letting the
// library do its job. The fallbacks are for a project that pins a different
// Playwright than the browsers installed here.
// ─────────────────────────────────────────────────────────────────────────────

// ── AND WHERE PLAYWRIGHT IS ─────────────────────────────────────────────────
//
// `import { chromium } from 'playwright'` does not resolve in this sandbox.
// Playwright is installed globally and the global directory is on NODE_PATH —
// which CommonJS `require` honours and ESM import deliberately does not. So
// every suite's bare import worked right up until the day it was an ESM
// import in a sandbox with no local node_modules, and then none of them ran.
//
// createRequire gives the CommonJS resolver, NODE_PATH and all, from inside a
// module. One line, and the suites stop caring where Playwright is installed.
import { createRequire } from 'node:module';
import { existsSync, readdirSync } from 'node:fs';

const require = createRequire(import.meta.url);
export const { chromium, devices } = require('playwright');

function resolveExecutable() {
  // 1. Playwright's own answer, which is right whenever the two were
  //    installed together.
  try {
    const own = chromium.executablePath();
    if (own && existsSync(own)) return undefined;   // undefined = use the default
  } catch (e) { /* a pinned Playwright with no browser of its own */ }

  // 2. The stable symlink the sandbox maintains across rebuilds.
  if (existsSync('/opt/pw-browsers/chromium')) return '/opt/pw-browsers/chromium';

  // 3. Whatever build is actually on the machine, newest first.
  try {
    const dirs = readdirSync('/opt/pw-browsers')
      .filter(d => /^chromium-\d+$/.test(d))
      .sort((a, b) => Number(b.split('-')[1]) - Number(a.split('-')[1]));
    for (const d of dirs) {
      for (const layout of ['chrome-linux64/chrome', 'chrome-linux/chrome']) {
        const p = '/opt/pw-browsers/' + d + '/' + layout;
        if (existsSync(p)) return p;
      }
    }
  } catch (e) { /* fall through */ }

  return undefined;
}

export const EXE = resolveExecutable();

/** The launch every suite wants: the right binary, and --no-sandbox. */
export function launchChromium(opts = {}) {
  return chromium.launch({ executablePath: EXE, args: ['--no-sandbox'], ...opts });
}

export default { EXE, chromium, devices, launchChromium };
