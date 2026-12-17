import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Camera, Flag, Loader2, RefreshCw, RotateCw, Upload, X } from 'lucide-react';
import { DEMO_SCENARIOS } from '../data/demoScenarios';
import { matchStandardForBox } from '../data/safetyStandards';
import {
  AiConfig,
  BoundingBox,
  FeedbackEntry,
  InspectionResult,
  MisjudgmentReason,
  PixelQualityMetrics,
} from '../types';
import { prepareUploadedImage, runVisionInspection } from '../utils/aiClient';
import { applyFalsePositiveFilter } from '../utils/feedbackFilter';
import { analyzeImageQuality, analyzeImageSourceQuality } from '../utils/pixelQuality';
import { getRiskTokens, shortLabel } from '../utils/riskStyles';

interface VisualInspectionPageProps {
  aiConfig: AiConfig;
  latestResult: InspectionResult | null;
  onResultChange: (result: InspectionResult | null) => void;
  onSaveToLedger: (result: InspectionResult, navigateToCompliance: boolean) => void | Promise<void>;
  onOpenConfig: () => void;
  savedIds: Set<string>;
  feedbackEntries: FeedbackEntry[];
  onAddFeedback: (
    payload: Omit<FeedbackEntry, 'id' | 'createdAt' | 'imageThumbUrl'> & { imageUrl: string }
  ) => void | Promise<void>;
  onRemoveFeedback: (feedbackId: string) => void;
  onOpenFeedbackLedger: () => void;
}

const AUTO_CAPTURE_INTERVAL_SEC = 12;

const BOX_FEEDBACK_REASONS: Array<{ value: MisjudgmentReason; label: string }> = [
  { value: 'false_positive', label: '无此隐患(误报)' },
  { value: 'wrong_box', label: '框位偏差' },
  { value: 'wrong_severity', label: '定级不准' },
  { value: 'other', label: '其他误判' },
];

const REASON_LABELS: Record<MisjudgmentReason, string> = {
  false_positive: '无此隐患(误报)',
  wrong_box: '框位偏差',
  wrong_severity: '定级不准',
  quality_overblock: '质检误拦',
  other: '其他误判',
};

type OverlayMode = 'boxes' | 'heat' | 'clean';

const OVERLAY_OPTIONS: Array<[OverlayMode, string]> = [
  ['boxes', '标注'],
  ['heat', '暗区'],
  ['clean', '原图'],
];

const pad2 = (n: number) => String(n).padStart(2, '0');

interface LabelPlacement {
  style: Record<string, string>;
}

interface LabelRect {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

function rectOverlapArea(a: LabelRect, b: LabelRect): number {
  const ox = Math.max(0, Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1));
  const oy = Math.max(0, Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1));
  return ox * oy;
}

/**
 * Computes collision-free 2D tag positions for bounding boxes so crowded mobile viewports
 * (e.g. adjacent worker vests) do not overlap labels.
 */
function computeLabelPlacements(boxes: BoundingBox[]): LabelPlacement[] {
  const placed: LabelRect[] = [];
  const lh = 10.5;

  return boxes.map((box) => {
    const lw = Math.min(34, Math.max(18, shortLabel(box.label).length * 3.6 + 8));
    const candidates: Array<{ style: Record<string, string>; rect: LabelRect; valid: boolean }> = [
      {
        style: { top: '-19px', left: '0' },
        rect: { x1: box.x, y1: box.y - lh, x2: box.x + lw, y2: box.y },
        valid: box.y >= 13 && box.x + lw <= 99,
      },
      {
        style: { top: '-19px', right: '0' },
        rect: { x1: box.x + box.w - lw, y1: box.y - lh, x2: box.x + box.w, y2: box.y },
        valid: box.y >= 13 && box.x + box.w - lw >= 1,
      },
      {
        style: { bottom: '2px', left: '0' },
        rect: { x1: box.x, y1: box.y + box.h - lh, x2: box.x + lw, y2: box.y + box.h },
        valid: box.x + lw <= 99,
      },
      {
        style: { bottom: '2px', right: '0' },
        rect: { x1: box.x + box.w - lw, y1: box.y + box.h - lh, x2: box.x + box.w, y2: box.y + box.h },
        valid: box.x + box.w - lw >= 1,
      },
      {
        style: { top: '2px', left: '0' },
        rect: { x1: box.x, y1: box.y, x2: box.x + lw, y2: box.y + lh },
        valid: box.x + lw <= 99,
      },
      {
        style: { top: '2px', right: '0' },
        rect: { x1: box.x + box.w - lw, y1: box.y, x2: box.x + box.w, y2: box.y + lh },
        valid: box.x + box.w - lw >= 1,
      },
      {
        style: { bottom: '-19px', left: '0' },
        rect: { x1: box.x, y1: box.y + box.h, x2: box.x + lw, y2: box.y + box.h + lh },
        valid: box.y + box.h <= 87 && box.x + lw <= 99,
      },
      {
        style: { bottom: '-19px', right: '0' },
        rect: { x1: box.x + box.w - lw, y1: box.y + box.h, x2: box.x + box.w, y2: box.y + box.h + lh },
        valid: box.y + box.h <= 87 && box.x + box.w - lw >= 1,
      },
    ];

    const validCandidates = candidates.filter((c) => c.valid);
    const pool = validCandidates.length > 0 ? validCandidates : [candidates[4]];

    let best = pool[0];
    let bestOverlap = Infinity;
    for (const cand of pool) {
      const overlap = placed.reduce((sum, prev) => sum + rectOverlapArea(cand.rect, prev), 0);
      if (overlap === 0) {
        best = cand;
        bestOverlap = 0;
        break;
      }
      if (overlap < bestOverlap) {
        bestOverlap = overlap;
        best = cand;
      }
    }

    placed.push(best.rect);
    return { style: best.style };
  });
}

export function VisualInspectionPage({
  aiConfig,
  latestResult,
  onResultChange,
  onSaveToLedger,
  onOpenConfig,
  savedIds,
  feedbackEntries,
  onAddFeedback,
  onRemoveFeedback,
  onOpenFeedbackLedger,
}: VisualInspectionPageProps) {
  const [activeDemoId, setActiveDemoId] = useState<string | null>(() => {
    if (latestResult) {
      return (
        latestResult.demoId ??
        DEMO_SCENARIOS.find((d) => d.imageUrl === latestResult.imageUrl)?.id ??
        null
      );
    }
    return DEMO_SCENARIOS[1].id;
  });
  const [currentImageUrl, setCurrentImageUrl] = useState<string>(
    () => latestResult?.imageUrl || DEMO_SCENARIOS[1].imageUrl
  );
  const [currentImageName, setCurrentImageName] = useState<string>(
    () => latestResult?.imageName || 'demo-ppe-violation.jpg'
  );
  const [siteZone, setSiteZone] = useState<string>(
    () => latestResult?.siteZone || DEMO_SCENARIOS[1].siteZone
  );
  const [inspectorName, setInspectorName] = useState<string>(
    () => latestResult?.inspectorName || '陈安全'
  );
  const [overlayMode, setOverlayMode] = useState<OverlayMode>('boxes');
  const [hoveredBoxId, setHoveredBoxId] = useState<string | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedSummary, setCopiedSummary] = useState<boolean>(false);
  const [isDragging, setIsDragging] = useState<boolean>(false);

  const [cameraActive, setCameraActive] = useState<boolean>(false);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameraReady, setCameraReady] = useState<boolean>(false);
  const [liveQuality, setLiveQuality] = useState<PixelQualityMetrics | null>(null);
  const [autoCaptureEnabled, setAutoCaptureEnabled] = useState<boolean>(false);
  const [autoCountdown, setAutoCountdown] = useState<number>(AUTO_CAPTURE_INTERVAL_SEC);

  const [activeFeedbackBoxId, setActiveFeedbackBoxId] = useState<string | null>(null);
  const [feedbackReason, setFeedbackReason] = useState<MisjudgmentReason>('false_positive');
  const [feedbackNote, setFeedbackNote] = useState<string>('');
  const [appealOpen, setAppealOpen] = useState<boolean>(false);
  const [appealNote, setAppealNote] = useState<string>('');
  const [submittingFeedback, setSubmittingFeedback] = useState<boolean>(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const nativeCameraInputRef = useRef<HTMLInputElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const liveCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const cameraSessionRef = useRef(0);
  const hasAutoInitialized = useRef(false);
  const requestSeqRef = useRef(0);
  const prevConfigRef = useRef<AiConfig>(aiConfig);
  const autoRetriedUnconfiguredIdRef = useRef<string | null>(null);

  const stopCameraStream = useCallback(() => {
    cameraSessionRef.current += 1;
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraReady(false);
    setLiveQuality(null);
    setAutoCaptureEnabled(false);
    setAutoCountdown(AUTO_CAPTURE_INTERVAL_SEC);
  }, []);

  const closeCamera = useCallback(() => {
    stopCameraStream();
    setCameraActive(false);
    setCameraError(null);
  }, [stopCameraStream]);

  const startCamera = useCallback(
    async (mode: 'environment' | 'user' = facingMode) => {
      stopCameraStream();
      const sessionId = cameraSessionRef.current;
      setCameraActive(true);
      setCameraError(null);

      if (
        typeof navigator === 'undefined' ||
        !navigator.mediaDevices ||
        !navigator.mediaDevices.getUserMedia
      ) {
        setCameraError('当前浏览器不支持网页直开摄像头，请改用系统相机拍照直传');
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: mode },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        });
        if (sessionId !== cameraSessionRef.current) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        streamRef.current = stream;
        const video = videoRef.current;
        if (video) {
          video.srcObject = stream;
          await video.play().catch(() => {});
          if (video.readyState >= 1 && video.videoWidth > 0) {
            setCameraReady(true);
          }
        }
      } catch (err) {
        if (sessionId !== cameraSessionRef.current) return;
        const name = err instanceof Error ? err.name : '';
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
          setCameraError('未获得摄像头权限，请在浏览器设置允许相机权限，或直接调用系统相机拍照');
        } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
          setCameraError('未检测到可用摄像头，请改用系统相机或相册上传照片');
        } else {
          setCameraError('摄像头启动失败，可改用系统相机拍照上传');
        }
      }
    },
    [facingMode, stopCameraStream]
  );

  useEffect(() => {
    return () => {
      stopCameraStream();
    };
  }, [stopCameraStream]);

  useEffect(() => {
    if (!cameraActive || !cameraReady) return;
    const sampleLiveFrame = () => {
      const video = videoRef.current;
      if (!video || video.readyState < 2 || !video.videoWidth || !video.videoHeight) return;
      try {
        if (!liveCanvasRef.current) liveCanvasRef.current = document.createElement('canvas');
        const metrics = analyzeImageSourceQuality(
          video,
          video.videoWidth,
          video.videoHeight,
          liveCanvasRef.current
        );
        setLiveQuality(metrics);
      } catch {
        // ignore transient frame read errors
      }
    };
    sampleLiveFrame();
    const timer = window.setInterval(sampleLiveFrame, 1000);
    return () => window.clearInterval(timer);
  }, [cameraActive, cameraReady]);

  const executeInspection = useCallback(
    async (opts: {
      imageUrl: string;
      imageName: string;
      zone: string;
      inspector: string;
      demoId: string | null;
      bypassCache?: boolean;
    }) => {
      const reqId = ++requestSeqRef.current;
      setIsAnalyzing(true);
      setErrorMsg(null);
      try {
        const quality = await analyzeImageQuality(opts.imageUrl);
        if (reqId !== requestSeqRef.current) return;
        const result = await runVisionInspection({
          imageUrl: opts.imageUrl,
          imageName: opts.imageName,
          siteZone: opts.zone,
          inspectorName: opts.inspector,
          quality,
          demoId: opts.demoId,
          config: aiConfig,
          bypassCache: opts.bypassCache,
        });
        if (reqId !== requestSeqRef.current) return;
        onResultChange(result);
      } catch (err) {
        if (reqId !== requestSeqRef.current) return;
        onResultChange(null);
        setErrorMsg(err instanceof Error ? err.message : '分析失败，请重试');
      } finally {
        if (reqId === requestSeqRef.current) setIsAnalyzing(false);
      }
    },
    [aiConfig, onResultChange]
  );

  useEffect(() => {
    if (hasAutoInitialized.current || latestResult) return;
    hasAutoInitialized.current = true;
    void executeInspection({
      imageUrl: DEMO_SCENARIOS[1].imageUrl,
      imageName: 'demo-ppe-violation.jpg',
      zone: DEMO_SCENARIOS[1].siteZone,
      inspector: '陈安全',
      demoId: DEMO_SCENARIOS[1].id,
    });
  }, [executeInspection, latestResult]);

  useEffect(() => {
    const prev = prevConfigRef.current;
    prevConfigRef.current = aiConfig;
    const changed =
      prev.apiKey !== aiConfig.apiKey ||
      prev.visionModel !== aiConfig.visionModel ||
      prev.baseUrl !== aiConfig.baseUrl;
    const shouldAutoUpgradeUnconfigured =
      Boolean(aiConfig.apiKey.trim()) &&
      latestResult?.engineMode === 'unconfigured' &&
      autoRetriedUnconfiguredIdRef.current !== latestResult.id;
    if ((!changed && !shouldAutoUpgradeUnconfigured) || !aiConfig.apiKey.trim() || !currentImageUrl) {
      return;
    }
    if (shouldAutoUpgradeUnconfigured && latestResult) {
      autoRetriedUnconfiguredIdRef.current = latestResult.id;
    }
    void executeInspection({
      imageUrl: currentImageUrl,
      imageName: currentImageName,
      zone: siteZone,
      inspector: inspectorName,
      demoId: activeDemoId,
    });
  }, [
    activeDemoId,
    aiConfig,
    currentImageName,
    currentImageUrl,
    executeInspection,
    inspectorName,
    latestResult,
    siteZone,
  ]);

  const handleSelectedFile = useCallback(
    async (file: File) => {
      const looksLikeImage =
        file.type.startsWith('image/') ||
        file.type === '' ||
        /\.(jpe?g|png|webp|bmp|heic|heif)$/i.test(file.name);
      if (!looksLikeImage) {
        setErrorMsg('只支持 JPG、PNG、WEBP 等图片格式的照片');
        return;
      }
      if (file.size > 30 * 1024 * 1024) {
        setErrorMsg('照片不能超过 30 MB');
        return;
      }
      closeCamera();
      const prepId = ++requestSeqRef.current;
      setIsAnalyzing(true);
      setErrorMsg(null);
      try {
        const normalizedUrl = await prepareUploadedImage(file);
        if (prepId !== requestSeqRef.current) return;
        setActiveDemoId(null);
        setCurrentImageUrl(normalizedUrl);
        setCurrentImageName(file.name);
        setHoveredBoxId(null);
        await executeInspection({
          imageUrl: normalizedUrl,
          imageName: file.name,
          zone: siteZone,
          inspector: inspectorName,
          demoId: null,
        });
      } catch (err) {
        if (prepId !== requestSeqRef.current) return;
        setIsAnalyzing(false);
        setErrorMsg(err instanceof Error ? err.message : '照片读取失败，请更换照片重试');
      }
    },
    [closeCamera, executeInspection, inspectorName, siteZone]
  );

  const captureVideoFrame = useCallback(
    (keepCameraOpen: boolean) => {
      const video = videoRef.current;
      if (!video || video.readyState < 2 || !video.videoWidth || !video.videoHeight) {
        setErrorMsg('摄像头画面尚未就绪，请稍候再试');
        return;
      }
      const srcW = video.videoWidth;
      const srcH = video.videoHeight;
      const scale = Math.min(1, 1280 / Math.max(srcW, srcH));
      const dstW = Math.max(1, Math.round(srcW * scale));
      const dstH = Math.max(1, Math.round(srcH * scale));
      const canvas = document.createElement('canvas');
      canvas.width = dstW;
      canvas.height = dstH;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(video, 0, 0, dstW, dstH);
      const dataUrl = canvas.toDataURL('image/jpeg', 0.88);
      const now = new Date();
      const stamp = [now.getHours(), now.getMinutes(), now.getSeconds()]
        .map((v) => String(v).padStart(2, '0'))
        .join('');
      const imageName = `现场抓拍-${stamp}.jpg`;

      if (!keepCameraOpen) {
        closeCamera();
      }
      setActiveDemoId(null);
      setCurrentImageUrl(dataUrl);
      setCurrentImageName(imageName);
      setHoveredBoxId(null);
      void executeInspection({
        imageUrl: dataUrl,
        imageName,
        zone: siteZone,
        inspector: inspectorName,
        demoId: null,
      });
    },
    [closeCamera, executeInspection, inspectorName, siteZone]
  );

  useEffect(() => {
    if (!cameraActive || !cameraReady || !autoCaptureEnabled) {
      setAutoCountdown(AUTO_CAPTURE_INTERVAL_SEC);
      return;
    }
    const timer = window.setInterval(() => {
      setAutoCountdown((prev) => {
        if (prev <= 1) {
          if (!isAnalyzing && !liveQuality?.isEvidenceInsufficient) {
            captureVideoFrame(true);
          }
          return AUTO_CAPTURE_INTERVAL_SEC;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [
    autoCaptureEnabled,
    cameraActive,
    cameraReady,
    captureVideoFrame,
    isAnalyzing,
    liveQuality?.isEvidenceInsufficient,
  ]);

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of items) {
        if (item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (file) {
            handleSelectedFile(file);
            break;
          }
        }
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [handleSelectedFile]);

  const handleSelectDemo = (demoId: string) => {
    const demo = DEMO_SCENARIOS.find((d) => d.id === demoId);
    if (!demo) return;
    closeCamera();
    setActiveDemoId(demo.id);
    setCurrentImageUrl(demo.imageUrl);
    setCurrentImageName(`${demo.id}.jpg`);
    setSiteZone(demo.siteZone);
    setHoveredBoxId(null);
    void executeInspection({
      imageUrl: demo.imageUrl,
      imageName: `${demo.id}.jpg`,
      zone: demo.siteZone,
      inspector: inspectorName,
      demoId: demo.id,
    });
  };

  const matchingResult =
    latestResult && latestResult.imageUrl === currentImageUrl ? latestResult : null;

  useEffect(() => {
    setActiveFeedbackBoxId(null);
    setFeedbackNote('');
    setFeedbackReason('false_positive');
    setAppealOpen(false);
    setAppealNote('');
  }, [matchingResult?.id]);

  const { boxFeedbackMap, qualityAppealEntry, dismissedBoxIds } = useMemo(() => {
    const bMap = new Map<string, FeedbackEntry>();
    let appeal: FeedbackEntry | undefined;
    const dismissed = new Set<string>();
    if (!matchingResult) {
      return { boxFeedbackMap: bMap, qualityAppealEntry: appeal, dismissedBoxIds: dismissed };
    }
    for (const item of feedbackEntries) {
      if (item.resultId !== matchingResult.id) continue;
      if (item.feedbackType === 'quality-gate-appeal') {
        appeal = item;
      } else if (item.targetBox?.id) {
        bMap.set(item.targetBox.id, item);
        if (item.reason === 'false_positive') {
          dismissed.add(item.targetBox.id);
        }
      }
    }
    return { boxFeedbackMap: bMap, qualityAppealEntry: appeal, dismissedBoxIds: dismissed };
  }, [feedbackEntries, matchingResult]);

  const effectiveResult = useMemo<InspectionResult | null>(() => {
    if (!matchingResult) return null;
    return applyFalsePositiveFilter(
      { ...matchingResult, siteZone, inspectorName },
      dismissedBoxIds
    );
  }, [dismissedBoxIds, inspectorName, matchingResult, siteZone]);

  // v2: aggregate detected hazards by type for the report-top summary
  const hazardSummary = useMemo(() => {
    if (!effectiveResult) return [];
    const rank = { danger: 3, warn: 2, unknown: 1, safe: 0 } as const;
    const map = new Map<string, { label: string; count: number; severity: BoundingBox['severity'] }>();
    for (const box of effectiveResult.boxes) {
      const label = shortLabel(box.label);
      const cur = map.get(label);
      if (cur) {
        cur.count += 1;
        if (rank[box.severity] > rank[cur.severity]) cur.severity = box.severity;
      } else {
        map.set(label, { label, count: 1, severity: box.severity });
      }
    }
    return [...map.values()].sort(
      (a, b) => rank[b.severity] - rank[a.severity] || b.count - a.count
    );
  }, [effectiveResult]);

  const handleExportAnnotatedPng = async () => {
    const target = effectiveResult;
    if (!target) return;
    try {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error('导出图片加载失败'));
        img.src = target.imageUrl;
      });

      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth || 1280;
      canvas.height = img.naturalHeight || 720;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

      target.boxes.forEach((box, idx) => {
        const tokens = getRiskTokens(box.severity);
        const bx = (box.x / 100) * canvas.width;
        const by = (box.y / 100) * canvas.height;
        const bw = (box.w / 100) * canvas.width;
        const bh = (box.h / 100) * canvas.height;

        ctx.fillStyle = tokens.fillRgba;
        ctx.fillRect(bx, by, bw, bh);
        ctx.strokeStyle = tokens.strokeHex;
        ctx.lineWidth = Math.max(3, Math.round(canvas.width / 360));
        ctx.strokeRect(bx, by, bw, bh);

        const text = `${pad2(idx + 1)} ${shortLabel(box.label)}`;
        const fontSize = Math.max(14, Math.round(canvas.width / 70));
        ctx.font = `600 ${fontSize}px "Microsoft YaHei", sans-serif`;
        const labelW = ctx.measureText(text).width + 14;
        const labelH = fontSize + 10;
        const labelY = by > labelH ? by - labelH : by;
        ctx.fillStyle = tokens.tagHex;
        ctx.fillRect(bx, labelY, labelW, labelH);
        ctx.fillStyle = '#ffffff';
        ctx.fillText(text, bx + 7, labelY + fontSize + 1);
      });

      const link = document.createElement('a');
      link.download = `巡检标注-${target.id}.png`;
      link.href = canvas.toDataURL('image/png');
      link.click();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '标注图导出失败');
    }
  };

  const handleExportJson = () => {
    const target = effectiveResult;
    if (!target) return;
    const payload = {
      id: target.id,
      timestamp: target.timestamp,
      siteZone,
      inspectorName,
      engineMode: target.engineMode,
      modelLabel: target.modelLabel,
      score: target.score,
      riskLevel: target.riskLevel,
      verdictTitle: target.verdictTitle,
      confidence: target.confidence,
      dismissedFalsePositiveCount: dismissedBoxIds.size,
      qualityMetrics: {
        width: target.quality.width,
        height: target.quality.height,
        meanLuminance: target.quality.meanLuminance,
        darkRatio: target.quality.darkRatio,
        overexposedRatio: target.quality.overexposedRatio,
        sharpnessVariance: target.quality.sharpnessVariance,
        processingMs: target.quality.processingMs,
      },
      detections: target.boxes.map((b) => {
        const std = matchStandardForBox(b);
        return {
          ...b,
          matchedStandard: std
            ? {
                code: std.code,
                standardName: std.standardName,
                clause: std.clause,
                rectificationGuide: std.rectificationGuide,
              }
            : null,
        };
      }),
      evidenceChain: target.evidenceChain,
      recommendations: target.recommendations,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `巡检记录-${target.id}.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleCopySummary = async () => {
    const target = effectiveResult;
    if (!target) return;
    try {
      const text = [
        `筑盾智巡 · 巡检摘要`,
        `部位：${siteZone}　巡查人：${inspectorName}`,
        `结论：${target.verdictTitle}（${target.score}/100，可信度 ${Math.round(target.confidence * 100)}%）`,
        `说明：${target.summary}`,
        `发现的问题：`,
        ...target.boxes.map((b, i) => {
          const std = matchStandardForBox(b);
          const extra =
            std && (b.severity === 'danger' || b.severity === 'warn')
              ? `｜依据 ${std.code}｜整改：${std.rectificationGuide}`
              : '';
          return `${pad2(i + 1)} ${shortLabel(b.label)}：${b.description}${extra}`;
        }),
        `处置建议：`,
        ...target.recommendations.map((r, i) => `${i + 1}. ${r}`),
      ].join('\n');
      await navigator.clipboard.writeText(text);
      setCopiedSummary(true);
      setTimeout(() => setCopiedSummary(false), 2000);
    } catch {
      setErrorMsg('浏览器不允许写入剪贴板，可以改用“导出 JSON”');
    }
  };

  const handleSubmitBoxFeedback = async (box: BoundingBox) => {
    if (!matchingResult || submittingFeedback) return;
    setSubmittingFeedback(true);
    try {
      await onAddFeedback({
        resultId: matchingResult.id,
        feedbackType: 'box-misjudgment',
        reason: feedbackReason,
        note: feedbackNote.trim(),
        siteZone,
        inspectorName,
        imageName: currentImageName,
        imageUrl: matchingResult.imageUrl,
        modelLabel: matchingResult.modelLabel,
        originalScore: matchingResult.score,
        originalRiskLevel: matchingResult.riskLevel,
        targetBox: box,
        rawBoxesCount: matchingResult.boxes.length,
      });
      setActiveFeedbackBoxId(null);
      setFeedbackNote('');
    } finally {
      setSubmittingFeedback(false);
    }
  };

  const handleSubmitQualityAppeal = async () => {
    if (!matchingResult || submittingFeedback) return;
    setSubmittingFeedback(true);
    try {
      await onAddFeedback({
        resultId: matchingResult.id,
        feedbackType: 'quality-gate-appeal',
        reason: 'quality_overblock',
        note: appealNote.trim() || '现场人员确认画面可辨识，申请放宽门控样本',
        siteZone,
        inspectorName,
        imageName: currentImageName,
        imageUrl: matchingResult.imageUrl,
        modelLabel: matchingResult.modelLabel,
        originalScore: matchingResult.score,
        originalRiskLevel: matchingResult.riskLevel,
        qualityMetrics: {
          width: matchingResult.quality.width,
          height: matchingResult.quality.height,
          meanLuminance: matchingResult.quality.meanLuminance,
          darkRatio: matchingResult.quality.darkRatio,
          overexposedRatio: matchingResult.quality.overexposedRatio,
          sharpnessVariance: matchingResult.quality.sharpnessVariance,
          insufficientReason: matchingResult.quality.insufficientReason,
        },
        rawBoxesCount: matchingResult.boxes.length,
      });
      setAppealOpen(false);
      setAppealNote('');
    } finally {
      setSubmittingFeedback(false);
    }
  };

  const risk = effectiveResult ? getRiskTokens(effectiveResult.riskLevel) : null;
  const isSaved = matchingResult ? savedIds.has(matchingResult.id) : false;
  const q = matchingResult?.quality;
  const hasMatchedStandards = Boolean(
    matchingResult?.boxes.some(
      (b) => (b.severity === 'danger' || b.severity === 'warn') && matchStandardForBox(b)
    )
  );

  return (
    <div className="mx-auto max-w-[1280px] px-4 pb-16 pt-8 sm:px-6">
      <header className="mb-6 max-w-2xl">
        <h1 className="text-[26px] font-semibold tracking-tight text-ink">工地影像 AI 巡检</h1>
        <p className="mt-1.5 text-[14px] leading-6 text-ink-2">
          自动核验安全帽、反光背心、高空临边防护与临时用电隐患；遇暗光或模糊照片先由质量门控拦截，避免盲目误判。
        </p>
      </header>

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_380px] lg:gap-10">
        {/* ---------- Left: photo ---------- */}
        <section className="min-w-0">
          {!aiConfig.apiKey.trim() && (
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-[4px] border border-[#e8d9a8] bg-[#fdf6dd] px-4 py-3">
              <p className="text-[13px] leading-5 text-ink-2">
                当前为<span className="font-semibold text-ink">演示模式</span>
                ：下方是内置样例的演示结果。上传自己的工地照片分析前，请先在右上角「模型设置」填入
                API Key（仅保存在本浏览器）。
              </p>
              <button type="button" onClick={onOpenConfig} className="btn btn-primary shrink-0">
                去填 API Key
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          )}
          <div className="mb-3 grid grid-cols-1 items-end gap-3 sm:grid-cols-[minmax(0,1fr)_160px_auto]">
            <label className="block">
              <span className="mb-1 block text-[12px] text-ink-3">巡查部位</span>
              <input
                type="text"
                value={siteZone}
                onChange={(e) => setSiteZone(e.target.value)}
                className="field w-full"
                placeholder="例如：3 号楼 12 层东侧临边"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-[12px] text-ink-3">巡查人</span>
              <input
                type="text"
                value={inspectorName}
                onChange={(e) => setInspectorName(e.target.value)}
                className="field w-full"
              />
            </label>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  if (cameraActive) closeCamera();
                  else void startCamera(facingMode);
                }}
                className={`btn ${cameraActive ? 'btn-primary' : 'btn-outline'}`}
              >
                <Camera className="h-4 w-4" />
                {cameraActive ? '关闭相机' : '实时拍照'}
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="btn btn-primary !h-11 px-5 !text-[15px]"
              >
                <Upload className="h-5 w-5" />
                上传工地照片开始巡检
              </button>
            </div>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleSelectedFile(file);
                e.target.value = '';
              }}
            />
            <input
              ref={nativeCameraInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleSelectedFile(file);
                e.target.value = '';
              }}
            />
          </div>

          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              const file = e.dataTransfer.files?.[0];
              if (file) void handleSelectedFile(file);
            }}
            className="relative flex items-center justify-center overflow-hidden rounded-md bg-[#151514]"
          >
            {cameraActive ? (
              <div className="relative w-full">
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  onLoadedMetadata={() => setCameraReady(true)}
                  className="block max-h-[520px] min-h-[260px] w-full bg-[#151514] object-contain"
                />

                {liveQuality && !cameraError && (
                  <div className="pointer-events-none absolute left-3 top-3 z-20 flex flex-wrap items-center gap-2 rounded-[3px] bg-black/75 px-2.5 py-1.5 text-[11px] text-white backdrop-blur-[2px]">
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{
                        backgroundColor: liveQuality.isEvidenceInsufficient ? '#e53935' : '#2e7d32',
                      }}
                    />
                    <span>
                      {liveQuality.isEvidenceInsufficient
                        ? liveQuality.meanLuminance < 52 || liveQuality.darkRatio > 0.56
                          ? '画面偏暗请补光'
                          : '画面模糊请稳住镜头'
                        : '画面清晰 · 可抓拍'}
                    </span>
                    <span className="num text-white/75">
                      亮度 {liveQuality.meanLuminance} · 锐度 {liveQuality.sharpnessVariance}
                    </span>
                  </div>
                )}

                {cameraError && (
                  <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-black/80 px-6 text-center text-white">
                    <p className="max-w-sm text-[13px] leading-6">{cameraError}</p>
                    <div className="flex flex-wrap justify-center gap-2">
                      <button
                        type="button"
                        onClick={() => nativeCameraInputRef.current?.click()}
                        className="btn btn-primary !h-9 text-[13px]"
                      >
                        改用系统相机拍照
                      </button>
                      <button
                        type="button"
                        onClick={closeCamera}
                        className="btn btn-outline !h-9 border-white/30 bg-transparent text-[13px] text-white hover:bg-white/10"
                      >
                        退出
                      </button>
                    </div>
                  </div>
                )}

                {!cameraError && (
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 bg-[#1b1b19] px-3 py-2.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={!cameraReady || isAnalyzing}
                        onClick={() => captureVideoFrame(false)}
                        className="btn btn-primary !h-9 text-[13px]"
                      >
                        <Camera className="h-4 w-4" />
                        立即抓拍识别
                      </button>
                      <button
                        type="button"
                        disabled={!cameraReady}
                        onClick={() => setAutoCaptureEnabled((prev) => !prev)}
                        className={`btn !h-9 text-[12px] ${
                          autoCaptureEnabled
                            ? 'bg-warn text-white hover:opacity-90'
                            : 'border border-white/25 bg-transparent text-white hover:bg-white/10'
                        }`}
                      >
                        {autoCaptureEnabled
                          ? `定时抓拍中 (${autoCountdown}s)`
                          : `定时抓拍(${AUTO_CAPTURE_INTERVAL_SEC}s)`}
                      </button>
                      {autoCaptureEnabled && matchingResult && (
                        <button
                          type="button"
                          onClick={closeCamera}
                          className="btn !h-9 border border-white/25 bg-transparent text-[12px] text-white hover:bg-white/10"
                        >
                          查看刚抓拍标注
                        </button>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          const next = facingMode === 'environment' ? 'user' : 'environment';
                          setFacingMode(next);
                          void startCamera(next);
                        }}
                        className="btn !h-9 border border-white/25 bg-transparent px-2.5 text-[12px] text-white hover:bg-white/10"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        切换镜头
                      </button>
                      <button
                        type="button"
                        onClick={closeCamera}
                        className="btn !h-9 border border-white/25 bg-transparent px-2.5 text-[12px] text-white hover:bg-white/10"
                      >
                        <X className="h-3.5 w-3.5" />
                        关闭
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="relative inline-block max-w-full">
              <img
                src={currentImageUrl}
                alt={siteZone}
                className="block max-h-[520px] w-auto max-w-full"
              />

              {overlayMode === 'boxes' && matchingResult && matchingResult.boxes.length > 0 && (
                <svg
                  viewBox="0 0 100 100"
                  preserveAspectRatio="none"
                  className="pointer-events-none absolute inset-0 h-full w-full"
                >
                  {matchingResult.boxes.map((box) => {
                    const dismissed = dismissedBoxIds.has(box.id);
                    const t = getRiskTokens(box.severity);
                    const hovered = hoveredBoxId === box.id;
                    return (
                      <rect
                        key={box.id}
                        x={box.x}
                        y={box.y}
                        width={box.w}
                        height={box.h}
                        fill={
                          dismissed
                            ? 'rgba(154,154,150,0.08)'
                            : hovered
                              ? t.fillRgba.replace(/[\d.]+\)$/, '0.28)')
                              : t.fillRgba
                        }
                        stroke={dismissed ? '#9a9a96' : t.strokeHex}
                        strokeWidth={hovered ? 0.8 : 0.45}
                        strokeDasharray={
                          dismissed ? '2 1.5' : box.severity === 'unknown' ? '1.4 1' : undefined
                        }
                        vectorEffect="non-scaling-stroke"
                        style={{ strokeWidth: hovered ? 3 : 2 }}
                      />
                    );
                  })}
                </svg>
              )}

              {overlayMode === 'boxes' &&
                matchingResult &&
                matchingResult.boxes.length > 0 &&
                (() => {
                  const labelPlacements = computeLabelPlacements(matchingResult.boxes);
                  return (
                    <div className="absolute inset-0">
                      {matchingResult.boxes.map((box, idx) => {
                        const dismissed = dismissedBoxIds.has(box.id);
                        const t = getRiskTokens(box.severity);
                        const hovered = hoveredBoxId === box.id;
                        return (
                          <div
                            key={box.id}
                            onMouseEnter={() => setHoveredBoxId(box.id)}
                            onMouseLeave={() => setHoveredBoxId(null)}
                            onClick={() =>
                              setHoveredBoxId((prev) => (prev === box.id ? null : box.id))
                            }
                            style={{
                              left: `${box.x}%`,
                              top: `${box.y}%`,
                              width: `${box.w}%`,
                              height: `${box.h}%`,
                            }}
                            className="absolute cursor-pointer"
                          >
                            <div
                              style={{
                                backgroundColor: dismissed ? '#767672' : t.tagHex,
                                ...labelPlacements[idx]?.style,
                              }}
                              className={`absolute flex max-w-[126px] items-center gap-1 whitespace-nowrap rounded-[2px] px-1 py-[2px] text-[10px] leading-none text-white sm:max-w-[220px] sm:px-1.5 sm:py-[3px] sm:text-[11px] ${
                                hovered ? 'z-20 outline outline-2 outline-white' : 'z-10'
                              } ${dismissed ? 'opacity-75' : ''}`}
                              title={dismissed ? `已标误判 · ${box.label}` : box.label}
                            >
                              <span className="num font-semibold">{pad2(idx + 1)}</span>
                              <span className={`truncate ${dismissed ? 'line-through' : ''}`}>
                                {dismissed ? '已标误判' : shortLabel(box.label)}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  );
                })()}

              {matchingResult && matchingResult.engineMode === 'local-demo' && (
                <div className="pointer-events-none absolute left-3 top-3 z-20 rounded-[3px] bg-accent px-2.5 py-1.5 text-[12px] font-semibold text-ink">
                  演示结果 · 内置样例
                </div>
              )}

              {overlayMode === 'boxes' &&
                matchingResult &&
                matchingResult.boxes.length === 0 &&
                matchingResult.engineMode === 'unconfigured' && (
                  <button
                    type="button"
                    onClick={onOpenConfig}
                    className="absolute left-3 top-3 z-20 cursor-pointer rounded-[3px] bg-black/75 px-2.5 py-1.5 text-[12px] text-white backdrop-blur-[2px] hover:bg-black/90"
                  >
                    当前设备未配置模型 Key · 点击填入后立即识别
                  </button>
                )}

              {overlayMode === 'boxes' &&
                matchingResult &&
                matchingResult.boxes.length === 0 &&
                matchingResult.engineMode === 'quality-gate' && (
                  <div className="pointer-events-none absolute left-3 top-3 z-20 rounded-[3px] bg-black/75 px-2.5 py-1.5 text-[12px] text-white">
                    前置像素质检已拦截 · 请补光或清晰重拍
                  </div>
                )}

              {overlayMode === 'heat' && matchingResult && (
                <div
                  className="pointer-events-none absolute inset-0 grid"
                  style={{
                    gridTemplateColumns: 'repeat(12, minmax(0, 1fr))',
                    gridTemplateRows: 'repeat(8, minmax(0, 1fr))',
                  }}
                >
                  {matchingResult.quality.heatGrid.flatMap((row, r) =>
                    row.map((val, c) => (
                      <div
                        key={`${r}-${c}`}
                        style={{
                          backgroundColor:
                            val > 0.35 ? `rgba(229, 57, 53, ${Math.min(0.6, val * 0.7)})` : 'transparent',
                        }}
                        className="border border-white/10"
                      />
                    ))
                  )}
                </div>
              )}
              </div>
            )}

            {isDragging && (
              <div className="absolute inset-0 z-30 flex items-center justify-center border-2 border-dashed border-accent bg-black/60 text-[15px] text-white">
                松开鼠标即可上传
              </div>
            )}

            {isAnalyzing && (
              <div className="absolute inset-0 z-30 flex items-center justify-center gap-2 bg-black/55 text-[14px] text-white">
                <Loader2 className="h-4 w-4 animate-spin" />
                正在分析…
              </div>
            )}
          </div>

          <div className="mt-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <p className="num text-[12px] text-ink-3">
              {q ? (
                <>
                  {currentImageName} · {q.width}×{q.height} · 亮度 {q.meanLuminance} · 暗区{' '}
                  {(q.darkRatio * 100).toFixed(1)}% · 锐度 {q.sharpnessVariance} · {q.processingMs} ms
                </>
              ) : (
                currentImageName
              )}
            </p>
            <div className="inline-flex rounded-[4px] border border-line bg-white p-0.5">
              {OVERLAY_OPTIONS.map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setOverlayMode(mode)}
                  className={`rounded-[3px] px-2.5 py-1 text-[12px] transition-colors cursor-pointer ${
                    overlayMode === mode ? 'bg-ink text-white' : 'text-ink-2 hover:text-ink'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          <div className="mt-8">
            <h2 className="mb-3 text-[15px] font-semibold text-ink">工地实景样例</h2>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {DEMO_SCENARIOS.map((demo) => {
                const selected = activeDemoId === demo.id;
                const t = getRiskTokens(demo.expectedLevel);
                return (
                  <button
                    key={demo.id}
                    type="button"
                    onClick={() => handleSelectDemo(demo.id)}
                    className={`group text-left cursor-pointer ${selected ? '' : 'opacity-90 hover:opacity-100'}`}
                  >
                    <div
                      className={`aspect-video overflow-hidden rounded-[4px] ${
                        selected ? 'outline outline-2 outline-offset-2 outline-ink' : ''
                      }`}
                    >
                      <img src={demo.imageUrl} alt={demo.title} className="h-full w-full object-cover" />
                    </div>
                    <div className="mt-2 text-[13px] font-medium text-ink">{shortLabel(demo.shortLabel)}</div>
                    <div className="mt-0.5 flex items-center gap-1.5 text-[12px]" style={{ color: t.textHex }}>
                      <span className="h-2 w-2 rounded-[1px]" style={{ backgroundColor: t.dotHex }} />
                      {t.label}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {/* ---------- Right: verdict ---------- */}
        <aside className="min-w-0">
          {errorMsg && (
            <div className="mb-4 rounded-[4px] bg-[#fdf1f0] px-3 py-2.5 text-[13px] leading-5 text-danger">
              <p>{errorMsg}</p>
              {currentImageUrl && (
                <button
                  type="button"
                  disabled={isAnalyzing}
                  onClick={() =>
                    void executeInspection({
                      imageUrl: currentImageUrl,
                      imageName: currentImageName,
                      zone: siteZone,
                      inspector: inspectorName,
                      demoId: activeDemoId,
                      bypassCache: true,
                    })
                  }
                  className="mt-2 inline-flex cursor-pointer items-center gap-1 font-medium underline underline-offset-2 hover:opacity-80 disabled:opacity-50"
                >
                  <RotateCw className="h-3.5 w-3.5" />
                  重新识别当前照片
                </button>
              )}
            </div>
          )}

          {!matchingResult && !errorMsg && (
            <p className="text-[14px] text-ink-3">正在分析影像…</p>
          )}

          {matchingResult && effectiveResult && risk && (
            <>
              <div className="flex items-center justify-between gap-2">
                <div className="text-[12px] text-ink-3">巡检评估结论 · {matchingResult.timestamp}</div>
                {(matchingResult.engineMode === 'vision-llm' ||
                  matchingResult.engineMode === 'quality-gate') && (
                  <button
                    type="button"
                    disabled={isAnalyzing}
                    onClick={() =>
                      void executeInspection({
                        imageUrl: currentImageUrl,
                        imageName: currentImageName,
                        zone: siteZone,
                        inspector: inspectorName,
                        demoId: activeDemoId,
                        bypassCache: true,
                      })
                    }
                    className="inline-flex cursor-pointer items-center gap-1 text-[12px] text-ink-2 hover:text-ink disabled:opacity-50"
                  >
                    <RotateCw className="h-3 w-3" />
                    重新识别
                  </button>
                )}
              </div>
              <div className="mt-2 flex items-end gap-2">
                <span className="num text-[56px] font-semibold leading-[0.9] text-ink">
                  {matchingResult.engineMode === 'unconfigured' ? '--' : effectiveResult.score}
                </span>
                <span className="num pb-1 text-[14px] text-ink-3">
                  {matchingResult.engineMode === 'unconfigured' ? '待配置模型' : '/ 100'}
                </span>
              </div>
              <div className="mt-3 text-[18px] font-semibold" style={{ color: risk.textHex }}>
                {effectiveResult.verdictTitle}
              </div>
              {matchingResult.engineMode === 'local-demo' && (
                <span className="mt-2 inline-block rounded-[3px] bg-accent px-2 py-0.5 text-[12px] font-semibold text-ink">
                  演示结果
                </span>
              )}
              {hazardSummary.length > 0 && (
                <div className="mt-4 rounded-[4px] border border-line bg-subtle/60 p-3">
                  <div className="text-[13px] font-semibold text-ink">
                    隐患清单 · 共 {effectiveResult.boxes.length} 项
                  </div>
                  <ul className="mt-2 flex flex-wrap gap-1.5">
                    {hazardSummary.map((h) => {
                      const t = getRiskTokens(h.severity);
                      return (
                        <li
                          key={h.label}
                          className="inline-flex items-center gap-1.5 rounded-full border border-line bg-white px-2.5 py-1 text-[13px] text-ink"
                        >
                          <span
                            className="h-2 w-2 rounded-[1px]"
                            style={{ backgroundColor: t.dotHex }}
                          />
                          {h.label}
                          {h.count > 1 && <span className="num font-semibold">×{h.count}</span>}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}
              {dismissedBoxIds.size > 0 && (
                <p className="num mt-1 text-[12px] text-ink-3">
                  已剔除 {dismissedBoxIds.size} 项人工标记误报（原 AI 评分 {matchingResult.score}）
                </p>
              )}

              <div className="mt-4">
                <div className="flex justify-between text-[12px] text-ink-3">
                  <span>
                    {matchingResult.engineMode === 'unconfigured' ? '像素质量置信度' : '证据可信度'}
                  </span>
                  <span className="num text-ink">{Math.round(matchingResult.confidence * 100)}%</span>
                </div>
                <div className="mt-1.5 h-1 rounded-full bg-line">
                  <div
                    className="h-1 rounded-full bg-ink transition-[width] duration-200"
                    style={{ width: `${Math.round(matchingResult.confidence * 100)}%` }}
                  />
                </div>
              </div>

              <p className="mt-5 text-[14px] leading-6 text-ink-2">{effectiveResult.summary}</p>
              {matchingResult.engineMode !== 'local-demo' && (
                <p className="mt-2 text-[12px] text-ink-3">{matchingResult.modelLabel}</p>
              )}
              {/* Model / timing / token-usage evidence (Nebius Token Factory requirement) */}
              {matchingResult.usage ? (
                <p className="num mt-1 text-[12px] text-ink-3">
                  模型 {matchingResult.usage.model}
                  {matchingResult.usage.provider === 'nebius'
                    ? ' · Nebius Token Factory'
                    : ''}
                  {matchingResult.usage.cached
                    ? ' · 一致性缓存（本次无新增消耗）'
                    : ` · 耗时 ${(matchingResult.usage.latencyMs / 1000).toFixed(1)}s`}
                  {matchingResult.usage.totalTokens !== undefined &&
                    ` · 用量 ${matchingResult.usage.promptTokens ?? '-'} + ${
                      matchingResult.usage.completionTokens ?? '-'
                    } = ${matchingResult.usage.totalTokens} tokens`}
                </p>
              ) : matchingResult.engineMode === 'local-demo' ? (
                <p className="mt-1 text-[12px] text-ink-3">
                  演示模式 · 内置标定结果，无真实模型调用与 token 消耗
                </p>
              ) : null}

              {matchingResult.engineMode === 'quality-gate' && (
                <div className="mt-3 rounded-[4px] border border-line bg-subtle/60 p-3">
                  {qualityAppealEntry ? (
                    <div className="flex items-center justify-between gap-2 text-[12px]">
                      <span className="text-ink-2">
                        已提交质检误拦反馈{qualityAppealEntry.note ? `：${qualityAppealEntry.note}` : ''}
                      </span>
                      <button
                        type="button"
                        onClick={() => onRemoveFeedback(qualityAppealEntry.id)}
                        className="shrink-0 cursor-pointer text-ink underline underline-offset-2 hover:opacity-80"
                      >
                        撤销
                      </button>
                    </div>
                  ) : !appealOpen ? (
                    <button
                      type="button"
                      onClick={() => setAppealOpen(true)}
                      className="inline-flex cursor-pointer items-center gap-1.5 text-[12px] font-medium text-ink-2 hover:text-ink"
                    >
                      <Flag className="h-3.5 w-3.5" />
                      画面实际清晰？标记质检误拦
                    </button>
                  ) : (
                    <div className="space-y-2">
                      <p className="text-[12px] font-medium text-ink">标记质检误拦（将记录当前亮度/锐度读数）</p>
                      <input
                        type="text"
                        value={appealNote}
                        onChange={(e) => setAppealNote(e.target.value)}
                        placeholder="补充说明（例如：工地夜间补光后实际可看清安全帽）"
                        className="field !h-8 w-full text-[12px]"
                      />
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={submittingFeedback}
                          onClick={() => void handleSubmitQualityAppeal()}
                          className="btn btn-primary !h-7 px-2.5 text-[12px]"
                        >
                          确认提交
                        </button>
                        <button
                          type="button"
                          onClick={() => setAppealOpen(false)}
                          className="btn btn-text !h-7 px-2 text-[12px]"
                        >
                          取消
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {matchingResult.engineMode === 'unconfigured' && (
                <button
                  type="button"
                  onClick={onOpenConfig}
                  className="btn btn-primary mt-5 w-full !justify-between"
                >
                  填入 API Key 立即识别隐患
                  <ArrowRight className="h-4 w-4" />
                </button>
              )}

              <button
                type="button"
                onClick={() => void onSaveToLedger(effectiveResult, true)}
                className={`btn w-full !justify-between ${
                  matchingResult.engineMode === 'unconfigured' ? 'btn-outline mt-2.5' : 'btn-primary mt-5'
                }`}
              >
                生成整改通知单
                <ArrowRight className="h-4 w-4" />
              </button>
              <div className="-mx-2 mt-2 flex flex-wrap">
                <button
                  type="button"
                  onClick={() => void onSaveToLedger(effectiveResult, false)}
                  className="btn btn-text"
                >
                  {isSaved ? '已存入台账' : '存入台账'}
                </button>
                <button type="button" onClick={() => void handleExportAnnotatedPng()} className="btn btn-text">
                  导出标注图
                </button>
                <button type="button" onClick={handleExportJson} className="btn btn-text">
                  导出 JSON
                </button>
                <button type="button" onClick={() => void handleCopySummary()} className="btn btn-text">
                  {copiedSummary ? '已复制' : '复制摘要'}
                </button>
              </div>

              <div className="mt-6 border-t border-line pt-5">
                <div className="flex items-baseline justify-between gap-2">
                  <h2 className="text-[15px] font-semibold text-ink">
                    {effectiveResult.riskLevel === 'safe' ? '识别要素' : '发现的问题'}
                  </h2>
                  <span className="num text-[12px] font-normal text-ink-3">
                    {effectiveResult.boxes.length} 项
                    {dismissedBoxIds.size > 0 ? `（含 ${dismissedBoxIds.size} 误报）` : ''}
                  </span>
                </div>
                {hasMatchedStandards && (
                  <p className="mt-1 text-[12px] text-ink-3">
                    已自动匹配国家施工安全标准条文与现场整改要求
                  </p>
                )}
                {matchingResult.boxes.length === 0 ? (
                  <p className="mt-3 text-[13px] leading-5 text-ink-3">
                    {matchingResult.engineMode === 'unconfigured'
                      ? '当前设备尚未配置视觉模型 Key，未执行目标框识别。'
                      : matchingResult.engineMode === 'quality-gate'
                        ? '前置质检门控已拦截，未执行目标框识别；请补光清晰重拍，或切换左侧「暗区」查看异常区域。'
                        : '画面巡检通过，暂未检出违章与隐患目标。'}
                  </p>
                ) : (
                  <ol className="mt-2">
                    {matchingResult.boxes.map((box, idx) => {
                      const t = getRiskTokens(box.severity);
                      const hovered = hoveredBoxId === box.id;
                      const fb = boxFeedbackMap.get(box.id);
                      const dismissed = dismissedBoxIds.has(box.id);
                      const std = !dismissed ? matchStandardForBox(box) : null;
                      const showStandardCard =
                        !dismissed && (box.severity === 'danger' || box.severity === 'warn') && std;
                      const editingThis = activeFeedbackBoxId === box.id;

                      return (
                        <li
                          key={box.id}
                          onMouseEnter={() => setHoveredBoxId(box.id)}
                          onMouseLeave={() => setHoveredBoxId(null)}
                          onClick={() => setHoveredBoxId((prev) => (prev === box.id ? null : box.id))}
                          className={`-mx-2 flex cursor-pointer gap-3 rounded-[4px] px-2 py-3 transition-colors ${
                            hovered ? 'bg-subtle' : ''
                          } ${dismissed ? 'opacity-65' : ''}`}
                        >
                          <span className="num w-5 shrink-0 pt-px text-[12px] text-ink-3">{pad2(idx + 1)}</span>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-start justify-between gap-3">
                              <span
                                className={`flex items-center gap-2 text-[14px] font-medium text-ink ${
                                  dismissed ? 'line-through' : ''
                                }`}
                              >
                                <span
                                  className="h-2 w-2 shrink-0 rounded-[1px]"
                                  style={{ backgroundColor: dismissed ? '#9a9a96' : t.dotHex }}
                                />
                                {shortLabel(box.label)}
                              </span>
                              <span className="num shrink-0 text-[12px] text-ink-3">
                                {Math.round(box.confidence * 100)}%
                              </span>
                            </div>
                            <p className="mt-1 text-[13px] leading-5 text-ink-2">{box.description}</p>

                            {showStandardCard && std ? (
                              <div
                                onClick={(e) => e.stopPropagation()}
                                className="mt-2 space-y-1 border-l-2 border-line-strong pl-2.5 text-[12px] leading-5"
                              >
                                <p className="text-ink-2">
                                  <span className="font-medium text-ink">规范依据：</span>
                                  {std.code} · {std.clause}
                                </p>
                                <p className="text-ink-2">
                                  <span className="font-medium text-ink">整改要求：</span>
                                  {std.rectificationGuide}
                                </p>
                                <details className="pt-0.5 text-ink-3">
                                  <summary className="cursor-pointer select-none hover:text-ink">
                                    查看条文原文
                                  </summary>
                                  <div className="mt-1 space-y-0.5 text-[12px] leading-5 text-ink-2">
                                    <p className="font-medium text-ink">{std.standardName}</p>
                                    <p>{std.content}</p>
                                  </div>
                                </details>
                              </div>
                            ) : (
                              (std?.code || box.standardCode) &&
                              !dismissed && (
                                <p className="mt-1 text-[12px] text-ink-3">
                                  依据 {std?.code || box.standardCode}
                                </p>
                              )
                            )}

                            <div onClick={(e) => e.stopPropagation()} className="mt-2">
                              {fb ? (
                                <div className="flex flex-wrap items-center gap-2 text-[12px]">
                                  <span className="rounded-[2px] bg-subtle px-1.5 py-0.5 text-ink-2">
                                    已标误判 · {REASON_LABELS[fb.reason]}
                                    {fb.note ? `（${fb.note}）` : ''}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => onRemoveFeedback(fb.id)}
                                    className="cursor-pointer text-ink-3 underline underline-offset-2 hover:text-ink"
                                  >
                                    撤销
                                  </button>
                                </div>
                              ) : editingThis ? (
                                <div className="space-y-2 rounded-[4px] border border-line bg-subtle/60 p-2.5">
                                  <div className="flex flex-wrap gap-1.5">
                                    {BOX_FEEDBACK_REASONS.map((opt) => (
                                      <button
                                        key={opt.value}
                                        type="button"
                                        onClick={() => setFeedbackReason(opt.value)}
                                        className={`cursor-pointer rounded-[3px] px-2 py-0.5 text-[11px] transition-colors ${
                                          feedbackReason === opt.value
                                            ? 'bg-ink text-white'
                                            : 'border border-line bg-white text-ink-2 hover:text-ink'
                                        }`}
                                      >
                                        {opt.label}
                                      </button>
                                    ))}
                                  </div>
                                  <input
                                    type="text"
                                    value={feedbackNote}
                                    onChange={(e) => setFeedbackNote(e.target.value)}
                                    placeholder="备注（可选，例如：实为整齐堆放模板）"
                                    className="field !h-8 w-full bg-white text-[12px]"
                                  />
                                  <div className="flex items-center gap-2">
                                    <button
                                      type="button"
                                      disabled={submittingFeedback}
                                      onClick={() => void handleSubmitBoxFeedback(box)}
                                      className="btn btn-primary !h-7 px-2.5 text-[12px]"
                                    >
                                      确认标记
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setActiveFeedbackBoxId(null);
                                        setFeedbackNote('');
                                      }}
                                      className="btn btn-text !h-7 px-2 text-[12px]"
                                    >
                                      取消
                                    </button>
                                  </div>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setActiveFeedbackBoxId(box.id);
                                    setFeedbackReason('false_positive');
                                    setFeedbackNote('');
                                  }}
                                  className="inline-flex cursor-pointer items-center gap-1 text-[12px] text-ink-3 hover:text-ink"
                                >
                                  <Flag className="h-3 w-3" />
                                  标记误判
                                </button>
                              )}
                            </div>
                          </div>
                        </li>
                      );
                    })}
                  </ol>
                )}
              </div>

              {effectiveResult.recommendations.length > 0 && (
                <div className="mt-3 border-t border-line pt-5">
                  <h2 className="text-[15px] font-semibold text-ink">处置建议</h2>
                  <ol className="mt-3 list-decimal space-y-2 pl-5 text-[13px] leading-5 text-ink-2 marker:text-ink-3">
                    {effectiveResult.recommendations.map((rec, i) => (
                      <li key={i}>{rec}</li>
                    ))}
                  </ol>
                </div>
              )}

              <details className="mt-5 border-t border-line pt-4">
                <summary className="cursor-pointer text-[13px] text-ink-2 hover:text-ink">
                  证据链（{matchingResult.evidenceChain.length} 条）
                </summary>
                <ol className="mt-3 space-y-1.5 text-[12px] leading-5 text-ink-3">
                  {matchingResult.evidenceChain.map((line, i) => (
                    <li key={i} className="flex gap-2">
                      <span className="num shrink-0">{pad2(i + 1)}</span>
                      <span>{line}</span>
                    </li>
                  ))}
                </ol>
              </details>

              {feedbackEntries.length > 0 && (
                <div className="mt-5 border-t border-line pt-4">
                  <button
                    type="button"
                    onClick={onOpenFeedbackLedger}
                    className="inline-flex cursor-pointer items-center gap-1.5 text-[12px] font-medium text-ink-2 hover:text-ink"
                  >
                    本机已记录 {feedbackEntries.length} 条误判反馈 · 查看与导出样本集
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
            </>
          )}
        </aside>
      </div>
    </div>
  );
}
