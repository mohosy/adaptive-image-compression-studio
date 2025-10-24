const qualityInput = document.getElementById("quality");
const subsamplingSelect = document.getElementById("subsampling");
const blockSizeInput = document.getElementById("blockSize");
const regenerateBtn = document.getElementById("regenerate");
const compressBtn = document.getElementById("compress");
const metricsEl = document.getElementById("metrics");

const originalCanvas = document.getElementById("original");
const originalCtx = originalCanvas.getContext("2d", { willReadFrequently: true });
const compressedCanvas = document.getElementById("compressed");
const compressedCtx = compressedCanvas.getContext("2d", { willReadFrequently: true });
const heatmapCanvas = document.getElementById("heatmap");
const heatmapCtx = heatmapCanvas.getContext("2d", { willReadFrequently: true });

const W = 320;
const H = 192;

function updateLabels() {
  document.getElementById("qualityValue").textContent = qualityInput.value;
  document.getElementById("blockSizeValue").textContent = `${blockSizeInput.value} px`;
}

function setupCanvas(canvas, ctx) {
  const dpr = window.devicePixelRatio || 1;
  canvas.width = W;
  canvas.height = H;
  canvas.style.aspectRatio = `${W}/${H}`;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
}

function generateSource() {
  setupCanvas(originalCanvas, originalCtx);

  const img = originalCtx.createImageData(W, H);
  for (let y = 0; y < H; y += 1) {
    for (let x = 0; x < W; x += 1) {
      const i = (y * W + x) * 4;

      const gradR = (x / W) * 255;
      const gradG = (y / H) * 255;
      const waves = 60 + 50 * Math.sin(x * 0.08) * Math.cos(y * 0.06);
      const rings = 70 + 60 * Math.sin(Math.hypot(x - W * 0.5, y - H * 0.5) * 0.1);

      let r = gradR * 0.5 + waves * 0.8;
      let g = gradG * 0.6 + rings * 0.7;
      let b = 80 + rings * 0.4 + waves * 0.5;

      if (x > 80 && x < 240 && y > 50 && y < 140) {
        r = r * 0.5 + 140;
        g = g * 0.4 + 90;
        b = b * 0.4 + 70;
      }

      img.data[i] = Math.max(0, Math.min(255, r));
      img.data[i + 1] = Math.max(0, Math.min(255, g));
      img.data[i + 2] = Math.max(0, Math.min(255, b));
      img.data[i + 3] = 255;
    }
  }

  originalCtx.putImageData(img, 0, 0);
}

function rgbToYCbCr(r, g, b) {
  const y = 0.299 * r + 0.587 * g + 0.114 * b;
  const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
  const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
  return [y, cb, cr];
}

function yCbCrToRgb(y, cb, cr) {
  const r = y + 1.402 * (cr - 128);
  const g = y - 0.344136 * (cb - 128) - 0.714136 * (cr - 128);
  const b = y + 1.772 * (cb - 128);
  return [
    Math.max(0, Math.min(255, r)),
    Math.max(0, Math.min(255, g)),
    Math.max(0, Math.min(255, b))
  ];
}

function compressImage() {
  setupCanvas(compressedCanvas, compressedCtx);
  setupCanvas(heatmapCanvas, heatmapCtx);

  const src = originalCtx.getImageData(0, 0, W, H);
  const out = compressedCtx.createImageData(W, H);
  const err = heatmapCtx.createImageData(W, H);

  const block = Number(blockSizeInput.value);
  const q = Number(qualityInput.value);
  const stepY = Math.max(1, Math.round((100 - q) / 4));
  const stepC = Math.max(2, Math.round((100 - q) / 2.5));
  const subs = subsamplingSelect.value;

  let mse = 0;

  for (let by = 0; by < H; by += block) {
    for (let bx = 0; bx < W; bx += block) {
      const pixels = [];

      for (let y = by; y < Math.min(H, by + block); y += 1) {
        for (let x = bx; x < Math.min(W, bx + block); x += 1) {
          const i = (y * W + x) * 4;
          const r = src.data[i];
          const g = src.data[i + 1];
          const b = src.data[i + 2];
          pixels.push({ x, y, i, r, g, b, ycbcr: rgbToYCbCr(r, g, b) });
        }
      }

      let cbAvg = 0;
      let crAvg = 0;
      pixels.forEach((p) => {
        cbAvg += p.ycbcr[1];
        crAvg += p.ycbcr[2];
      });
      cbAvg /= pixels.length;
      crAvg /= pixels.length;

      pixels.forEach((p) => {
        let [yv, cb, cr] = p.ycbcr;

        yv = Math.round(yv / stepY) * stepY;

        if (subs === "444") {
          cb = Math.round(cb / stepC) * stepC;
          cr = Math.round(cr / stepC) * stepC;
        } else if (subs === "422") {
          if ((p.x - bx) % 2 === 0) {
            cb = Math.round(cb / stepC) * stepC;
            cr = Math.round(cr / stepC) * stepC;
          } else {
            cb = cbAvg;
            cr = crAvg;
          }
        } else {
          cb = cbAvg;
          cr = crAvg;
        }

        const [rr, gg, bb] = yCbCrToRgb(yv, cb, cr);
        out.data[p.i] = rr;
        out.data[p.i + 1] = gg;
        out.data[p.i + 2] = bb;
        out.data[p.i + 3] = 255;

        const dr = src.data[p.i] - rr;
        const dg = src.data[p.i + 1] - gg;
        const db = src.data[p.i + 2] - bb;
        const pe = (dr * dr + dg * dg + db * db) / 3;
        mse += pe;

        const heat = Math.min(255, Math.sqrt(pe) * 7);
        err.data[p.i] = heat;
        err.data[p.i + 1] = 20;
        err.data[p.i + 2] = 255 - heat;
        err.data[p.i + 3] = 255;
      });
    }
  }

  mse /= (W * H);
  const psnr = 10 * Math.log10((255 * 255) / Math.max(mse, 1e-8));

  compressedCtx.putImageData(out, 0, 0);
  heatmapCtx.putImageData(err, 0, 0);

  const rawBytes = W * H * 3;
  const qualityFactor = q / 100;
  const subsFactor = subs === "444" ? 1 : subs === "422" ? 0.78 : 0.62;
  const estBytes = Math.round(rawBytes * (0.25 + (1 - qualityFactor) * 0.55) * subsFactor);
  const ratio = rawBytes / Math.max(1, estBytes);

  metricsEl.innerHTML = [
    `<strong>MSE:</strong> ${mse.toFixed(2)}`,
    `<strong>PSNR:</strong> ${psnr.toFixed(2)} dB`,
    `<strong>Raw Size:</strong> ${(rawBytes / 1024).toFixed(1)} KB`,
    `<strong>Estimated Compressed:</strong> ${(estBytes / 1024).toFixed(1)} KB`,
    `<strong>Compression Ratio:</strong> ${ratio.toFixed(2)}x`,
    `<strong>Pipeline:</strong> YCbCr + quantization + ${subs} subsampling`
  ].join("<br>");
}

regenerateBtn.addEventListener("click", () => {
  generateSource();
  compressImage();
});

compressBtn.addEventListener("click", compressImage);
qualityInput.addEventListener("input", updateLabels);
blockSizeInput.addEventListener("input", updateLabels);
window.addEventListener("resize", compressImage);

updateLabels();
generateSource();
compressImage();
