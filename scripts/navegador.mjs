// Locates a Chrome/Chromium/Edge binary for the puppeteer-core verification scripts.
// Set CHROME_PATH to override; otherwise common Linux, macOS and Windows locations are tried.
import fs from 'node:fs';

const CANDIDATOS = [
  process.env.CHROME_PATH,
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/usr/bin/microsoft-edge',
  '/usr/bin/microsoft-edge-stable',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
];

export const CHROME_PATH = CANDIDATOS.find((p) => p && fs.existsSync(p));
