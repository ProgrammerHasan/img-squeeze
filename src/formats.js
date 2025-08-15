export const SUPPORTED_IN = new Set(["jpg", "jpeg", "png", "webp", "avif"]);
export function detectFormatFromPath(p) {
    const ext = p.split(".").pop()?.toLowerCase() || "";
    if (ext === "jpg") return "jpeg";
    return ext;
}

export function normalizeOutFormat(fmt, inputFmt) {
    if (!fmt || fmt === "auto") return inputFmt === "jpg" ? "jpeg" : inputFmt;
    if (fmt === "jpg") return "jpeg";
    return fmt;
}
