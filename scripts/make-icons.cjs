// Genera los PNG de la PWA a partir de los SVG de public/icons (node scripts/make-icons.cjs).
// Usa el Chromium de Playwright; los PNG se suben al repo para no depender de él al compilar.
const { chromium } = require("playwright");
const fs = require("fs");
const path = require("path");

const dir = path.join(__dirname, "..", "public", "icons");
const jobs = [
  ["icon.svg", "icon-192.png", 192],
  ["icon.svg", "icon-512.png", 512],
  ["icon.svg", "favicon-32.png", 32],
  ["icon-maskable.svg", "icon-maskable-512.png", 512],
  ["icon-maskable.svg", "icon-maskable-192.png", 192],
  ["icon-apple.svg", "apple-touch-icon.png", 180],
];

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  for (const [src, out, size] of jobs) {
    const svg = fs.readFileSync(path.join(dir, src), "utf8");
    await page.setViewportSize({ width: size, height: size });
    await page.setContent(
      `<html><body style="margin:0;background:transparent">${svg.replace("<svg ", `<svg width="${size}" height="${size}" `)}</body></html>`,
    );
    await page.locator("svg").screenshot({ path: path.join(dir, out), omitBackground: true });
    console.log(out, size);
  }
  await browser.close();
})();
