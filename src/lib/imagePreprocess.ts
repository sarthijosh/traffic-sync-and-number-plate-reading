import type { PreprocessMode } from '@/src/types/anpr';

export interface CropRegion {
  ymin: number;
  xmin: number;
  ymax: number;
  xmax: number;
}

/**
 * Crops a normalized [0..1000] bounding box from a source canvas with optional padding.
 */
export function cropNormalizedRegion(
  source: HTMLCanvasElement,
  region: CropRegion,
  paddingRatio = 0.08,
  maxWidth = 480,
): string {
  const w = source.width;
  const h = source.height;
  if (!w || !h) return '';

  const x1 = (region.xmin / 1000) * w;
  const y1 = (region.ymin / 1000) * h;
  const x2 = (region.xmax / 1000) * w;
  const y2 = (region.ymax / 1000) * h;
  const boxW = Math.max(4, x2 - x1);
  const boxH = Math.max(4, y2 - y1);

  const padX = boxW * paddingRatio;
  const padY = boxH * paddingRatio;

  const sx = Math.max(0, Math.floor(x1 - padX));
  const sy = Math.max(0, Math.floor(y1 - padY));
  const sw = Math.min(w - sx, Math.ceil(boxW + padX * 2));
  const sh = Math.min(h - sy, Math.ceil(boxH + padY * 2));

  if (sw < 4 || sh < 4) return '';

  const scale = sw > maxWidth ? maxWidth / sw : Math.min(2, 220 / Math.max(sw, 1));
  const out = document.createElement('canvas');
  out.width = Math.max(16, Math.round(sw * (sw < 160 ? Math.max(1, scale) : Math.min(1, maxWidth / sw))));
  out.height = Math.max(12, Math.round(sh * (out.width / sw)));

  const ctx = out.getContext('2d');
  if (!ctx) return '';
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, sx, sy, sw, sh, 0, 0, out.width, out.height);

  return out.toDataURL('image/jpeg', 0.88);
}

/**
 * Applies computer-vision preprocessing kernels on an ImageData buffer for visual plate inspection.
 */
export function applyPreprocessMode(
  img: ImageData,
  mode: PreprocessMode,
): ImageData {
  const { width, height, data } = img;
  const out = new Uint8ClampedArray(data);

  if (mode === 'original') {
    return new ImageData(out, width, height);
  }

  // Convert to grayscale luminance buffer
  const gray = new Float32Array(width * height);
  for (let i = 0; i < width * height; i++) {
    const p = i * 4;
    gray[i] = 0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2];
  }

  if (mode === 'grayscale') {
    // Grayscale with percentile contrast stretch (CLAHE-inspired linear stretch)
    let min = 255;
    let max = 0;
    for (let i = 0; i < gray.length; i++) {
      if (gray[i] < min) min = gray[i];
      if (gray[i] > max) max = gray[i];
    }
    const range = Math.max(1, max - min);
    for (let i = 0; i < gray.length; i++) {
      const v = Math.max(0, Math.min(255, ((gray[i] - min) / range) * 255));
      const p = i * 4;
      out[p] = v;
      out[p + 1] = v;
      out[p + 2] = v;
      out[p + 3] = 255;
    }
    return new ImageData(out, width, height);
  }

  if (mode === 'denoise') {
    // 3x3 Gaussian-like smoothing on grayscale to reduce CCTV sensor grain
    for (let y = 1; y < height - 1; y++) {
      for (let x = 1; x < width - 1; x++) {
        const idx = y * width + x;
        const val =
          (gray[idx - width - 1] + 2 * gray[idx - width] + gray[idx - width + 1] +
            2 * gray[idx - 1] + 4 * gray[idx] + 2 * gray[idx + 1] +
            gray[idx + width - 1] + 2 * gray[idx + width] + gray[idx + width + 1]) / 16;
        const p = idx * 4;
        out[p] = val;
        out[p + 1] = val;
        out[p + 2] = val;
        out[p + 3] = 255;
      }
    }
    return new ImageData(out, width, height);
  }

  if (mode === 'adaptive') {
    // Integral image for fast mean adaptive thresholding
    const integral = new Float64Array((width + 1) * (height + 1));
    for (let y = 1; y <= height; y++) {
      let rowSum = 0;
      for (let x = 1; x <= width; x++) {
        rowSum += gray[(y - 1) * width + (x - 1)];
        integral[y * (width + 1) + x] = integral[(y - 1) * (width + 1) + x] + rowSum;
      }
    }
    const radius = Math.max(5, Math.floor(Math.min(width, height) / 8));
    const C = 8;
    for (let y = 0; y < height; y++) {
      const y1 = Math.max(0, y - radius);
      const y2 = Math.min(height, y + radius + 1);
      for (let x = 0; x < width; x++) {
        const x1 = Math.max(0, x - radius);
        const x2 = Math.min(width, x + radius + 1);
        const area = Math.max(1, (x2 - x1) * (y2 - y1));
        const sum =
          integral[y2 * (width + 1) + x2] -
          integral[y1 * (width + 1) + x2] -
          integral[y2 * (width + 1) + x1] +
          integral[y1 * (width + 1) + x1];
        const mean = sum / area;
        const bin = gray[y * width + x] < mean - C ? 0 : 255;
        const p = (y * width + x) * 4;
        out[p] = bin;
        out[p + 1] = bin;
        out[p + 2] = bin;
        out[p + 3] = 255;
      }
    }
    return new ImageData(out, width, height);
  }

  // Sharpened unsharp-mask kernel on grayscale
  const kernel = [0, -1, 0, -1, 5, -1, 0, -1, 0];
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const idx = y * width + x;
      const val =
        gray[idx - width - 1] * kernel[0] +
        gray[idx - width] * kernel[1] +
        gray[idx - width + 1] * kernel[2] +
        gray[idx - 1] * kernel[3] +
        gray[idx] * kernel[4] +
        gray[idx + 1] * kernel[5] +
        gray[idx + width - 1] * kernel[6] +
        gray[idx + width] * kernel[7] +
        gray[idx + width + 1] * kernel[8];
      const clamped = Math.max(0, Math.min(255, val));
      const p = idx * 4;
      out[p] = clamped;
      out[p + 1] = clamped;
      out[p + 2] = clamped;
      out[p + 3] = 255;
    }
  }
  return new ImageData(out, width, height);
}

/**
 * Automatically applies subtle contrast stretch and mild luminance lift when a crop
 * is dark or low-contrast (common in night/dusk CCTV footage) before OCR encoding.
 * Returns true if enhancement was applied.
 */
export function enhanceCropForOcr(canvas: HTMLCanvasElement): boolean {
  const ctx = canvas.getContext('2d');
  if (!ctx || canvas.width < 16 || canvas.height < 16) return false;

  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const d = img.data;
  const pixelCount = canvas.width * canvas.height;

  // Sample average luminance & dynamic range
  let sumLum = 0;
  let minLum = 255;
  let maxLum = 0;
  for (let i = 0; i < pixelCount; i += 2) {
    const p = i * 4;
    const lum = 0.299 * d[p] + 0.587 * d[p + 1] + 0.114 * d[p + 2];
    sumLum += lum;
    if (lum < minLum) minLum = lum;
    if (lum > maxLum) maxLum = lum;
  }
  const avgLum = sumLum / Math.max(1, Math.ceil(pixelCount / 2));
  const range = maxLum - minLum;

  // Skip already crisp daylight crops to preserve original color cues (EV green, yellow, white)
  if (avgLum >= 92 && range >= 135) return false;

  const gamma = avgLum < 80 ? 0.72 : 0.88;
  const invRange = range > 20 ? 255 / range : 1;

  for (let i = 0; i < d.length; i += 4) {
    for (let c = 0; c < 3; c++) {
      const stretched = Math.max(0, Math.min(255, (d[i + c] - minLum) * invRange));
      const lifted = Math.pow(stretched / 255, gamma) * 255;
      d[i + c] = Math.max(0, Math.min(255, Math.round(lifted)));
    }
  }

  ctx.putImageData(img, 0, 0);
  return true;
}

