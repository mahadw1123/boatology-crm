import fs from "fs";
import path from "path";

// Draws the Boatology logo into a pdfkit document as vector paths. pdfkit
// can't embed SVG files directly, but the logo is nothing but filled paths,
// so the path data is read straight out of the brand SVG and drawn natively
// (stays sharp at any zoom, no image library needed).

type LogoData = { width: number; height: number; fill: string; paths: string[] };
let cached: LogoData | null | undefined;

function loadLogo(): LogoData | null {
  if (cached !== undefined) return cached;
  cached = null;
  try {
    const file = path.resolve(process.cwd(), "src", "assets", "brand", "logo.svg");
    const svg = fs.readFileSync(file, "utf8");
    const box = svg.match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/);
    const paths = [...svg.matchAll(/<path[^>]*\sd="([^"]+)"/g)].map((m) => m[1]);
    if (box && paths.length > 0) {
      cached = {
        width: Number(box[1]),
        height: Number(box[2]),
        fill: svg.match(/fill="(#[0-9a-fA-F]{3,8})"/)?.[1] || "#0B2239",
        paths,
      };
    }
  } catch (error) {
    console.error("[pdf] Could not load the logo for PDFs — continuing without it:", error);
  }
  return cached;
}

/** Draws the logo with its top-right corner at (right, top). Never throws. */
export function drawLogoTopRight(doc: any, right: number, top: number, width = 90) {
  const logo = loadLogo();
  if (!logo) return;
  try {
    const scale = width / logo.width;
    doc.save();
    doc.translate(right - width, top);
    doc.scale(scale);
    for (const d of logo.paths) doc.path(d).fill(logo.fill, "evenodd");
    doc.restore();
  } catch (error) {
    console.error("[pdf] Could not draw the logo:", error);
  }
}
