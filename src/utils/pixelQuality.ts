import { PixelQualityMetrics } from '../types';

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('无法读取图像像素，请确认图片格式有效'));
    img.src = src;
  });
}

/**
 * Shared HTML5 Canvas pixel quality gate for static images and live video frames:
 * computes luminance distribution (ignoring fully transparent pixels),
 * dark/overexposed ratios, Laplacian sharpness variance, and a 12x8 darkness heat grid.
 */
export function analyzeImageSourceQuality(
  source: CanvasImageSource,
  origW: number,
  origH: number,
  reusableCanvas?: HTMLCanvasElement
): PixelQualityMetrics {
  const start = performance.now();
  const safeW = Math.max(1, origW || 1280);
  const safeH = Math.max(1, origH || 720);

  const targetW = 360;
  const targetH = Math.max(48, Math.round((safeH / safeW) * targetW));

  const canvas = reusableCanvas || document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    throw new Error('浏览器不支持 Canvas 2D 像素质量门控');
  }

  ctx.drawImage(source, 0, 0, targetW, targetH);
  const { data } = ctx.getImageData(0, 0, targetW, targetH);
  const pixelCount = targetW * targetH;
  const gray = new Float32Array(pixelCount);

  let lumaSum = 0;
  let validCount = 0;
  let darkCount = 0;
  let brightCount = 0;

  for (let i = 0; i < pixelCount; i++) {
    const p = i * 4;
    const alpha = data[p + 3];
    const luma = 0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2];
    gray[i] = luma;
    if (alpha < 16) continue;
    validCount++;
    lumaSum += luma;
    if (luma < 28) darkCount++;
    if (luma > 251) brightCount++;
  }

  const denom = Math.max(1, validCount);
  const meanLuminance = lumaSum / denom;
  const darkRatio = darkCount / denom;
  const overexposedRatio = brightCount / denom;

  // Laplacian variance sharpness proxy on interior pixels
  let lapSum = 0;
  let lapSqSum = 0;
  let lapCount = 0;
  for (let y = 1; y < targetH - 1; y++) {
    for (let x = 1; x < targetW - 1; x++) {
      const idx = y * targetW + x;
      if (data[idx * 4 + 3] < 16) continue;
      const lap =
        gray[idx - targetW] +
        gray[idx + targetW] +
        gray[idx - 1] +
        gray[idx + 1] -
        4 * gray[idx];
      lapSum += lap;
      lapSqSum += lap * lap;
      lapCount++;
    }
  }
  const lapMean = lapSum / Math.max(1, lapCount);
  const sharpnessVariance = Math.max(0, lapSqSum / Math.max(1, lapCount) - lapMean * lapMean);

  // Build 12x8 dark-pixel risk heatmap grid aligned with darkRatio threshold (< 28)
  const cols = 12;
  const rows = 8;
  const heatGrid: number[][] = [];
  for (let r = 0; r < rows; r++) {
    const rowArr: number[] = [];
    const yStart = Math.floor((r / rows) * targetH);
    const yEnd = Math.floor(((r + 1) / rows) * targetH);
    for (let c = 0; c < cols; c++) {
      const xStart = Math.floor((c / cols) * targetW);
      const xEnd = Math.floor(((c + 1) / cols) * targetW);
      let cellDark = 0;
      let cellTotal = 0;
      for (let y = yStart; y < yEnd; y++) {
        for (let x = xStart; x < xEnd; x++) {
          const idx = y * targetW + x;
          if (data[idx * 4 + 3] < 16) continue;
          if (gray[idx] < 28) cellDark++;
          cellTotal++;
        }
      }
      rowArr.push(Number((cellDark / Math.max(1, cellTotal)).toFixed(2)));
    }
    heatGrid.push(rowArr);
  }

  // Quality confidence gate: each severe defect can independently push confidence below 0.50
  let qualityConfidence = 0.94;
  const reasons: string[] = [];

  if (Math.min(safeW, safeH) < 360) {
    qualityConfidence *= 0.48;
    reasons.push(`分辨率过低（${safeW}×${safeH}）`);
  }
  if (meanLuminance < 52 || darkRatio > 0.56) {
    qualityConfidence *= 0.45;
    reasons.push(`环境照度不足（均值 ${meanLuminance.toFixed(1)}，暗区 ${(darkRatio * 100).toFixed(1)}%）`);
  }
  if (sharpnessVariance < 75) {
    qualityConfidence *= 0.48;
    reasons.push(`画面锐度不足/运动模糊（拉普拉斯方差 ${sharpnessVariance.toFixed(0)}）`);
  }
  if (overexposedRatio > 0.42) {
    qualityConfidence *= 0.5;
    reasons.push(`局部强逆光过曝（${(overexposedRatio * 100).toFixed(1)}%）`);
  }

  qualityConfidence = Number(Math.max(0.15, Math.min(0.98, qualityConfidence)).toFixed(2));
  const isEvidenceInsufficient = qualityConfidence < 0.5;
  const processingMs = Math.max(1, Math.round(performance.now() - start));

  return {
    width: safeW,
    height: safeH,
    meanLuminance: Number(meanLuminance.toFixed(1)),
    darkRatio: Number(darkRatio.toFixed(3)),
    overexposedRatio: Number(overexposedRatio.toFixed(3)),
    sharpnessVariance: Number(sharpnessVariance.toFixed(0)),
    processingMs,
    qualityConfidence,
    isEvidenceInsufficient,
    insufficientReason: isEvidenceInsufficient
      ? reasons.join('；') || '图像采集质量未达到安全自动识别可信门槛'
      : null,
    heatGrid,
  };
}

export async function analyzeImageQuality(src: string): Promise<PixelQualityMetrics> {
  const img = await loadImageElement(src);
  const origW = img.naturalWidth || img.width || 1280;
  const origH = img.naturalHeight || img.height || 720;
  return analyzeImageSourceQuality(img, origW, origH);
}
