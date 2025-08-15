import fs from "node:fs/promises";
import path from "node:path";

export async function ensureDir(dir) {
    await fs.mkdir(dir, { recursive: true });
}

export function makeOutPath(inputPath, outDir, suffix, outFmt) {
    const base = path.basename(inputPath).replace(/\.[^.]+$/, "");
    const ext = outFmt ? `.${outFmt}` : path.extname(inputPath);
    return path.join(outDir, `${base}${suffix ? "-" + suffix : ""}${ext}`);
}

export async function statSize(filePath) {
    const s = await fs.stat(filePath);
    return s.size;
}
