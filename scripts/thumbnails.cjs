// Optional, offline task for replacing the five source images. Keep originals untouched.
const { existsSync, mkdirSync, readFileSync, writeFileSync } = require("node:fs");
const { resolve } = require("node:path");
const { chromium } = require("playwright-core");

const assets = resolve(__dirname, "../assets");
const edge = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const executablePath = process.env.BROWSER_PATH || (existsSync(edge) ? edge : undefined);
const groups = [
  { folder: "music", files: ["piano", "guitar", "counting-stars"], width: 80, height: 80 },
  { folder: "showcase", files: ["kotori", "yoshino"], width: 72, height: 48 }
];

async function main() {
  const browser = await chromium.launch({ executablePath });
  try {
    const page = await browser.newPage();
    mkdirSync(resolve(assets, "thumbs"), { recursive: true });
    for (const { folder, files, width, height } of groups) {
      for (const name of files) {
        const src = readFileSync(resolve(assets, folder, name + ".webp")).toString("base64");
        const versions = await page.evaluate(async ({ src, width, height }) => {
          const img = new Image();
          img.src = "data:image/webp;base64," + src;
          await img.decode();
          // Match the centred object-fit: cover crop, before downsampling.
          const scale = Math.min(img.width / width, img.height / height);
          const w = width * scale, h = height * scale;
          return [1, 2, 3].map(density => {
            const canvas = document.createElement("canvas");
            canvas.width = width * density;
            canvas.height = height * density;
            const ctx = canvas.getContext("2d");
            ctx.imageSmoothingQuality = "high";
            ctx.drawImage(img, (img.width - w) / 2, (img.height - h) / 2, w, h,
              0, 0, canvas.width, canvas.height);
            const url = canvas.toDataURL("image/webp", 0.88);
            if (!url.startsWith("data:image/webp;base64,")) throw Error("WebP encoding failed");
            return url.split(",")[1];
          });
        }, { src, width, height });
        versions.forEach((bytes, i) => {
          const file = resolve(assets, "thumbs", name + "-" + (i + 1) + "x.webp");
          writeFileSync(file, Buffer.from(bytes, "base64"));
        });
      }
    }
  } finally {
    await browser.close();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
