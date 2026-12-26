import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const webRoot = resolve(__dirname, "..");
const repoRoot = resolve(webRoot, "..", "..");

const candidates = [
  resolve(webRoot, "node_modules/pdfjs-dist/build/pdf.worker.min.mjs"),
  resolve(webRoot, "node_modules/pdfjs-dist/legacy/build/pdf.worker.min.mjs"),
  resolve(repoRoot, "node_modules/pdfjs-dist/build/pdf.worker.min.mjs"),
  resolve(repoRoot, "node_modules/pdfjs-dist/legacy/build/pdf.worker.min.mjs"),
];

const src = candidates.find((p) => existsSync(p));
if (src) {
  const destDir = resolve(webRoot, "public");
  mkdirSync(destDir, { recursive: true });
  copyFileSync(src, resolve(destDir, "pdf.worker.min.mjs"));
}
