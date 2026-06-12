// Experimental automatic wall detection.
//
// Works on typical architectural drawings where walls are the darkest, thick,
// mostly axis-aligned strokes: threshold the image, find long horizontal and
// vertical runs of dark pixels, merge adjacent runs into bands and emit each
// band as a wall centerline with thickness.

import { uid } from './state.js';

export function detectWalls(image) {
  const maxDim = 1100;
  const k = Math.min(1, maxDim / Math.max(image.naturalWidth, image.naturalHeight));
  const w = Math.max(1, Math.round(image.naturalWidth * k));
  const h = Math.max(1, Math.round(image.naturalHeight * k));

  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(image, 0, 0, w, h);
  const { data } = ctx.getImageData(0, 0, w, h);

  // Adaptive threshold from the luminance histogram: walls are the dark tail.
  const hist = new Array(256).fill(0);
  const lum = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const r = data[i * 4], g = data[i * 4 + 1], b = data[i * 4 + 2], a = data[i * 4 + 3];
    const v = a < 40 ? 255 : Math.round(0.299 * r + 0.587 * g + 0.114 * b);
    lum[i] = v;
    hist[v]++;
  }
  let darkCount = 0, threshold = 90;
  for (let v = 0; v < 160; v++) {
    darkCount += hist[v];
    if (darkCount > w * h * 0.04) { threshold = Math.max(60, v); break; }
  }

  const dark = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) dark[i] = lum[i] < threshold ? 1 : 0;

  const minLen = Math.round(Math.max(w, h) * 0.05); // ignore text/symbols
  const minThick = 3;
  const maxThick = Math.round(Math.max(w, h) * 0.035);

  const segs = [
    ...extractBands(dark, w, h, minLen, minThick, maxThick, false),
    ...extractBands(dark, w, h, minLen, minThick, maxThick, true),
  ];

  // Back to original image coordinates.
  const walls = segs.map(s => ({
    id: uid(),
    x1: s.x1 / k, y1: s.y1 / k,
    x2: s.x2 / k, y2: s.y2 / k,
    thickness: Math.min(s.thickness / k, 60 / k),
  }));
  return walls;
}

// Find long dark runs per row (or per column when `vertical`), then merge
// runs that overlap across adjacent rows into a band = one wall.
function extractBands(dark, w, h, minLen, minThick, maxThick, vertical) {
  const lines = vertical ? w : h;       // number of scan lines
  const span = vertical ? h : w;        // length of each scan line
  const at = vertical
    ? (line, pos) => dark[pos * w + line]
    : (line, pos) => dark[line * w + pos];

  // open bands: {start, end (run interval), firstLine, lastLine, minS, maxE}
  let open = [];
  const done = [];

  for (let line = 0; line < lines; line++) {
    // collect runs in this scan line
    const runs = [];
    let runStart = -1;
    for (let pos = 0; pos <= span; pos++) {
      const v = pos < span ? at(line, pos) : 0;
      if (v && runStart < 0) runStart = pos;
      if (!v && runStart >= 0) {
        if (pos - runStart >= minLen) runs.push([runStart, pos]);
        runStart = -1;
      }
    }

    const nextOpen = [];
    const used = new Array(runs.length).fill(false);
    for (const band of open) {
      // find a run overlapping this band
      let matched = false;
      for (let i = 0; i < runs.length; i++) {
        if (used[i]) continue;
        const [s, e] = runs[i];
        const ov = Math.min(e, band.end) - Math.max(s, band.start);
        if (ov > 0.6 * Math.min(e - s, band.end - band.start)) {
          used[i] = true;
          matched = true;
          band.start = s; band.end = e;
          band.minS = Math.min(band.minS, s);
          band.maxE = Math.max(band.maxE, e);
          band.lastLine = line;
          nextOpen.push(band);
          break;
        }
      }
      if (!matched) done.push(band);
    }
    for (let i = 0; i < runs.length; i++) {
      if (!used[i]) {
        const [s, e] = runs[i];
        nextOpen.push({ start: s, end: e, minS: s, maxE: e, firstLine: line, lastLine: line });
      }
    }
    open = nextOpen;
  }
  done.push(...open);

  const segs = [];
  for (const b of done) {
    const thick = b.lastLine - b.firstLine + 1;
    if (thick < minThick || thick > maxThick) continue;
    const center = (b.firstLine + b.lastLine + 1) / 2;
    if (vertical) {
      segs.push({ x1: center, y1: b.minS, x2: center, y2: b.maxE, thickness: thick });
    } else {
      segs.push({ x1: b.minS, y1: center, x2: b.maxE, y2: center, thickness: thick });
    }
  }
  return segs;
}
