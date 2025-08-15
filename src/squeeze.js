import fs from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { ensureDir, makeOutPath } from "./utils.js";
import { SUPPORTED_IN, detectFormatFromPath, normalizeOutFormat } from "./formats.js";

/**
 * Options:
 *  - maxW, maxH: resize bounds (number, px)
 *  - targetKB: try to reach (approx) this size or lower
 *  - quality: starting quality (1-100) for lossy formats
 *  - minQuality: floor while iterating (default 40)
 *  - format: "auto" | "jpeg" | "png" | "webp" | "avif"
 *  - stripMeta: remove metadata (default true)
 *  - suffix: filename suffix (default "min")
 *  - outDir: output directory (default same as input)
 */
export async function squeeze(inputPath, opts = {}) {
    const {
        maxW, maxH,
        targetKB,
        quality = 85,
        minQuality = 40,
        format = "auto",
        stripMeta = true,
        suffix = "min",
        outDir,
    } = opts;

    const inputFmtRaw = detectFormatFromPath(inputPath);
    if (!SUPPORTED_IN.has(inputFmtRaw)) {
        throw new Error(`Unsupported input format: ${inputFmtRaw}`);
    }

    const outFmt = normalizeOutFormat(format, inputFmtRaw);
    const outDirectory = outDir || path.dirname(inputPath);
    await ensureDir(outDirectory);

    const basePipeline = sharp(inputPath, { failOn: "none" });

    const meta = await basePipeline.metadata();
    let w = meta.width ?? null;
    let h = meta.height ?? null;

    // Initial resize if needed
    let pipeline = sharp(inputPath, { failOn: "none" });
    if (maxW || maxH) {
        pipeline = pipeline.resize({
            width: maxW || null,
            height: maxH || null,
            fit: "inside",
            withoutEnlargement: true
        });
    }

    let q = quality;
    let buf;

    // apply encoder based on outFmt
    const encode = (inst, qv) => {
        switch (outFmt) {
            case "jpeg":
                inst = inst.jpeg({ quality: qv, mozjpeg: true });
                break;
            case "webp":
                inst = inst.webp({ quality: qv });
                break;
            case "avif":
                // AVIF quality scale is different; ~45-60 is often good
                inst = inst.avif({ quality: Math.max(Math.min(qv, 80), 30) });
                break;
            case "png":
                // PNG is lossless by default; use palette + quality-like control via compression level
                // Convert to palette if alpha present; otherwise try webp/jpeg unless explicitly png requested
                inst = inst.png({ compressionLevel: 9, palette: true });
                break;
            default:
                inst = inst.jpeg({ quality: qv, mozjpeg: true });
        }
        if (stripMeta) inst = inst.withMetadata({ exif: undefined, icc: undefined, orientation: undefined });
        return inst;
    };

    // If no targetKB, single pass
    if (!targetKB) {
        buf = await encode(pipeline, q).toBuffer();
    } else {
        // Iteratively reduce quality and, if needed, scale down a bit
        let scale = 1.0;
        for (;;) {
            const inst = pipeline.clone().resize({
                width: w ? Math.floor(w * scale) : undefined,
                height: h ? Math.floor(h * scale) : undefined,
                fit: "inside",
                withoutEnlargement: true
            });
            buf = await encode(inst, q).toBuffer();
            const kb = Math.ceil(buf.length / 1024);

            if (kb <= targetKB || (q <= minQuality && scale <= 0.7)) break;

            // reduce quality first; if already low, reduce scale slightly
            if (q > minQuality) {
                q = Math.max(minQuality, q - 7);
            } else {
                scale = Math.max(0.7, scale - 0.05);
            }
        }
    }

    // const { default: path } = await import("node:path");
    const outPath = makeOutPath(inputPath, outDirectory, suffix, outFmt);
    await fs.writeFile(outPath, buf);

    return {
        input: inputPath,
        output: outPath,
        bytes: buf.length,
        kb: Math.ceil(buf.length / 1024),
        format: outFmt,
        qualityUsed: q
    };
}

/**
 * Compress multiple images using glob patterns or file array
 * @param {string|string[]} inputs - glob pattern(s) or array of paths
 * @param {object} opts - same as squeeze()
 */
export async function squeezeMany(inputs, opts = {}) {
    const patterns = Array.isArray(inputs) ? inputs : [inputs];
    const { globby } = await import("globby");
    const paths = await globby(patterns, { expandDirectories: false, onlyFiles: true });
    const out = [];
    for (const p of paths) {
        try {
            // eslint-disable-next-line no-await-in-loop
            const res = await squeeze(p, opts);
            out.push(res);
        } catch (e) {
            out.push({ input: p, error: String(e?.message || e) });
        }
    }
    return out;
}
