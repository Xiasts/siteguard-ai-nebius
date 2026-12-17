import { DEMO_SCENARIOS } from '../data/demoScenarios';
import { matchStandardForBox, retrieveRelevantStandards } from '../data/safetyStandards';
import {
  AiConfig,
  BoundingBox,
  InspectionRecord,
  InspectionResult,
  ModelUsage,
  PixelQualityMetrics,
  RectificationNotice,
  RetrievedStandard,
  RiskLevel,
  SafetyStandardChunk,
} from '../types';

export const DEFAULT_AI_CONFIG: AiConfig = {
  provider: 'bigmodel',
  baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
  apiKey: '',
  visionModel: 'glm-4.6v',
  textModel: 'glm-4.5-air',
};

/**
 * Nebius Token Factory (https://tokenfactory.nebius.com) — optional provider.
 * OpenAI-compatible API: POST https://api.tokenfactory.nebius.com/v1/chat/completions
 * with `Authorization: Bearer <key>`. The key is supplied by the user in the
 * model-settings dialog and stored only in the browser's localStorage;
 * no key is bundled with this app. Requests go through the same-origin
 * /api/nebius/* proxy (see netlify.toml / vercel.json / vite.config.ts)
 * to avoid browser CORS restrictions.
 */
export const NEBIUS_TOKEN_FACTORY = {
  provider: 'nebius' as const,
  baseUrl: 'https://api.tokenfactory.nebius.com/v1',
  // Multimodal model for photo inspection. Selected at build/deploy time via
  // the NEBIUS_MODEL_ID environment variable (injected by vite.config.ts;
  // VITE_NEBIUS_MODEL_ID also accepted), defaulting to Kimi-K2.6.
  // User-editable in settings.
  visionModel:
    (typeof __NEBIUS_MODEL_ID__ !== 'undefined' && __NEBIUS_MODEL_ID__.trim()) ||
    'moonshotai/Kimi-K2.6',
  // Text model for standards Q&A / rectification notices; user-editable.
  textModel: 'Qwen/Qwen3-235B-A22B-Instruct-2507',
};

function normalizeBaseUrl(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

function isBigModelEndpoint(baseUrl: string): boolean {
  const normalized = normalizeBaseUrl(baseUrl);
  return (
    normalized === 'https://open.bigmodel.cn' ||
    normalized.startsWith('https://open.bigmodel.cn/')
  );
}

function supportsGlmThinking(model: string): boolean {
  return /^glm-(?:4\.[5-9]|5)/.test(model.trim().toLowerCase());
}

function isNebiusEndpoint(baseUrl: string): boolean {
  const normalized = normalizeBaseUrl(baseUrl);
  return (
    normalized === 'https://api.tokenfactory.nebius.com' ||
    normalized.startsWith('https://api.tokenfactory.nebius.com/')
  );
}

function resolveChatEndpoint(baseUrl: string): string {
  const normalized = normalizeBaseUrl(baseUrl);
  if (typeof window !== 'undefined' && isBigModelEndpoint(normalized)) {
    const path = normalized.slice('https://open.bigmodel.cn'.length).replace(/^\/+/, '');
    return path ? `/api/bigmodel/${path}/chat/completions` : '/api/bigmodel/chat/completions';
  }
  if (typeof window !== 'undefined' && isNebiusEndpoint(normalized)) {
    // Nebius Token Factory via same-origin proxy:
    // /api/nebius/v1/chat/completions -> https://api.tokenfactory.nebius.com/v1/chat/completions
    const path = normalized
      .slice('https://api.tokenfactory.nebius.com'.length)
      .replace(/^\/+/, '');
    return path ? `/api/nebius/${path}/chat/completions` : '/api/nebius/v1/chat/completions';
  }
  return `${normalized}/chat/completions`;
}

interface ChatCompletionUsage {
  prompt_tokens?: number;
  completion_tokens?: number;
  total_tokens?: number;
}

/** Extract real token usage + timing evidence from a chat-completions response. */
function toModelUsage(
  json: { model?: unknown; usage?: ChatCompletionUsage },
  requestedModel: string,
  latencyMs: number,
  provider?: ModelUsage['provider']
): ModelUsage {
  const u = json.usage ?? {};
  const prompt = typeof u.prompt_tokens === 'number' ? u.prompt_tokens : undefined;
  const completion =
    typeof u.completion_tokens === 'number' ? u.completion_tokens : undefined;
  const total =
    typeof u.total_tokens === 'number'
      ? u.total_tokens
      : prompt !== undefined && completion !== undefined
        ? prompt + completion
        : undefined;
  return {
    model: typeof json.model === 'string' && json.model ? json.model : requestedModel,
    provider,
    promptTokens: prompt,
    completionTokens: completion,
    totalTokens: total,
    latencyMs: Math.round(latencyMs),
  };
}

function providerOf(config: AiConfig): ModelUsage['provider'] {
  if (config.provider) return config.provider;
  return isNebiusEndpoint(config.baseUrl) ? 'nebius' : 'bigmodel';
}

function extraModelParams(
  baseUrl: string,
  model: string,
  purpose: 'vision' | 'text' | 'ping' = 'text'
): Record<string, unknown> {
  if (!isBigModelEndpoint(baseUrl) || !supportsGlmThinking(model)) {
    return {};
  }
  if (purpose === 'vision') {
    // Use fast non-thinking pass + greedy decoding with Structured-CoT JSON schema (avoids 55s timeouts)
    return { thinking: { type: 'disabled' }, do_sample: false };
  }
  if (purpose === 'text') {
    return { thinking: { type: 'disabled' }, do_sample: false };
  }
  return { thinking: { type: 'disabled' } };
}

const VISION_CACHE_KEY = 'siteguard_vlm_cache_v8';
const VISION_MEMORY_CACHE = new Map<
  string,
  Omit<InspectionResult, 'id' | 'timestamp' | 'imageUrl' | 'quality'>
>();

function computeFingerprint(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch ^ ((i & 0xff) + 1);
    h2 = Math.imul(h2, 0x01000193);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

function readVisionCache(
  key: string
): Omit<InspectionResult, 'id' | 'timestamp' | 'imageUrl' | 'quality'> | null {
  const inMem = VISION_MEMORY_CACHE.get(key);
  if (inMem) return inMem;
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(VISION_CACHE_KEY);
    if (!raw) return null;
    const store = JSON.parse(raw) as Record<
      string,
      Omit<InspectionResult, 'id' | 'timestamp' | 'imageUrl' | 'quality'>
    >;
    if (store[key]) {
      VISION_MEMORY_CACHE.set(key, store[key]);
      return store[key];
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

function writeVisionCache(
  key: string,
  val: Omit<InspectionResult, 'id' | 'timestamp' | 'imageUrl' | 'quality'>
): void {
  VISION_MEMORY_CACHE.set(key, val);
  if (typeof window === 'undefined') return;
  try {
    const raw = localStorage.getItem(VISION_CACHE_KEY);
    const store: Record<
      string,
      Omit<InspectionResult, 'id' | 'timestamp' | 'imageUrl' | 'quality'>
    > = raw ? (JSON.parse(raw) as Record<string, Omit<InspectionResult, 'id' | 'timestamp' | 'imageUrl' | 'quality'>>) : {};
    store[key] = val;
    const keys = Object.keys(store);
    if (keys.length > 20) {
      keys.slice(0, keys.length - 20).forEach((k) => delete store[k]);
    }
    localStorage.setItem(VISION_CACHE_KEY, JSON.stringify(store));
  } catch {
    // ignore quota errors
  }
}

function clamp(num: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, num));
}

function safeNumber(value: unknown, fallback: number): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const cleaned = value.trim().replace(/%$/, '');
    if (cleaned !== '') {
      const parsed = Number(cleaned);
      if (Number.isFinite(parsed)) {
        return value.includes('%') && parsed > 1 && parsed <= 100 && fallback <= 1
          ? parsed / 100
          : parsed;
      }
    }
  }
  return fallback;
}

function readMessageContent(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === 'string') return part;
        if (part && typeof part === 'object' && 'text' in part) {
          return String((part as { text?: unknown }).text || '');
        }
        return '';
      })
      .join('\n');
  }
  return '';
}

function cleanModelJsonCandidate(raw: string): string {
  return raw
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/<\|begin_of_box\|>|<\|end_of_box\|>/g, '')
    .trim();
}

function parseJsonWithRecovery(candidate: string): Record<string, unknown> {
  try {
    return JSON.parse(candidate) as Record<string, unknown>;
  } catch {
    const cleaned = candidate.replace(/,\s*([}\]])/g, '$1');
    return JSON.parse(cleaned) as Record<string, unknown>;
  }
}

function extractJsonObject(raw: string): Record<string, unknown> {
  const sanitized = cleanModelJsonCandidate(raw);
  const fencedMatches = Array.from(sanitized.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi));
  for (const m of fencedMatches) {
    try {
      return parseJsonWithRecovery(m[1].trim());
    } catch {
      // try next block
    }
  }
  const start = sanitized.indexOf('{');
  const end = sanitized.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) {
    throw new Error('模型返回内容未包含有效的 JSON 结构');
  }
  return parseJsonWithRecovery(sanitized.slice(start, end + 1));
}

/**
 * Downscales & JPEG-compresses an image via Canvas so VLM payloads stay lightweight
 * and never trigger 413 payload limits, returning the exact dimensions sent to the model.
 */
async function compressImage(
  src: string,
  maxEdge: number,
  quality: number
): Promise<{ dataUrl: string; width: number; height: number }> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.crossOrigin = 'anonymous';
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('图片读取失败'));
    el.src = src;
  });

  const w = img.naturalWidth || img.width || 1280;
  const h = img.naturalHeight || img.height || 720;
  if (src.startsWith('data:image/jpeg') && Math.max(w, h) <= maxEdge && src.length <= 900_000) {
    return { dataUrl: src, width: w, height: h };
  }

  // Built-in /demos/*.jpg assets are already optimized 1024x572 JPEGs (~50-147KB);
  // keep original bytes for VLM calls instead of re-encoding through Canvas.
  if (src.startsWith('/demos/') && maxEdge >= 1024 && typeof fetch !== 'undefined') {
    try {
      const resp = await fetch(src);
      if (resp.ok) {
        const blob = await resp.blob();
        const rawDataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result));
          reader.onerror = () => reject(new Error('demo read failed'));
          reader.readAsDataURL(blob);
        });
        if (rawDataUrl.length <= 900_000) {
          return { dataUrl: rawDataUrl, width: w, height: h };
        }
      }
    } catch {
      // fall back to Canvas below
    }
  }

  const scale = Math.min(1, maxEdge / Math.max(w, h));
  const outW = Math.max(1, Math.round(w * scale));
  const outH = Math.max(1, Math.round(h * scale));

  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d');
  if (!ctx) return { dataUrl: src, width: w, height: h };
  ctx.drawImage(img, 0, 0, outW, outH);
  return {
    dataUrl: canvas.toDataURL('image/jpeg', quality),
    width: outW,
    height: outH,
  };
}

/**
 * Normalizes a local File (including huge 48MP mobile photos / EXIF-rotated JPEGs)
 * onto an upright <=1280px Canvas so mobile memory stays bounded and orientation is baked in.
 */
export async function prepareUploadedImage(file: File): Promise<string> {
  const blobUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () =>
        reject(new Error('无法解码该照片（若为手机 HEIC 原图，请在相册中设为“最兼容”或在微信截屏后上传）'));
      el.src = blobUrl;
    });

    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;
    if (!w || !h) {
      throw new Error('照片尺寸无效，请换一张清晰现场照片');
    }

    const scale = Math.min(1, 1280 / Math.max(w, h));
    const outW = Math.max(1, Math.round(w * scale));
    const outH = Math.max(1, Math.round(h * scale));

    const canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('浏览器不支持 Canvas 图像处理');
    }
    ctx.drawImage(img, 0, 0, outW, outH);

    if (file.type === 'image/png' && scale === 1 && file.size < 600 * 1024) {
      return canvas.toDataURL('image/png');
    }
    return canvas.toDataURL('image/jpeg', 0.86);
  } finally {
    URL.revokeObjectURL(blobUrl);
  }
}

/**
 * Creates a lightweight thumbnail data URL for localStorage ledger persistence
 * so large user-uploaded photos never hit 5MB storage quota errors.
 */
export async function createThumbnailDataUrl(src: string): Promise<string> {
  if (src.startsWith('/demos/')) return src;
  try {
    const res = await compressImage(src, 480, 0.72);
    return res.dataUrl;
  } catch {
    return src;
  }
}

function buildEvidenceChain(
  quality: PixelQualityMetrics,
  boxes: BoundingBox[],
  engineLabel: string
): string[] {
  const chain: string[] = [
    `采集分辨率 ${quality.width}×${quality.height}，前端 Canvas 像素质检耗时 ${quality.processingMs} ms。`,
    `图像平均亮度 ${quality.meanLuminance}/255，暗区像素占比 ${(quality.darkRatio * 100).toFixed(1)}%，过曝占比 ${(quality.overexposedRatio * 100).toFixed(1)}%。`,
    `拉普拉斯锐度方差 ${quality.sharpnessVariance}，图像质量门控置信度 ${(quality.qualityConfidence * 100).toFixed(0)}%。`,
    `执行引擎：${engineLabel}，共输出 ${boxes.length} 个视觉特征标注区域。`,
  ];

  boxes.forEach((box, idx) => {
    chain.push(
      `[区域 #${idx + 1}] ${box.label}（置信度 ${(box.confidence * 100).toFixed(0)}%${
        box.standardCode ? `，对应 ${box.standardCode}` : ''
      }）：${box.description}`
    );
  });

  return chain;
}

/**
 * Runs Vision AI inspection (OpenAI-compatible VLM when apiKey is set;
 * otherwise runs pixel quality gate + calibrated demo / honest local notice).
 */
export async function runVisionInspection(params: {
  imageUrl: string;
  imageName: string;
  siteZone: string;
  inspectorName: string;
  quality: PixelQualityMetrics;
  demoId?: string | null;
  config: AiConfig;
  bypassCache?: boolean;
}): Promise<InspectionResult> {
  const { imageUrl, imageName, siteZone, inspectorName, quality, demoId, config, bypassCache } =
    params;
  const id = `insp-${Date.now().toString(36)}`;
  const timestamp = new Date().toLocaleTimeString('zh-CN', {
    hour: '2-digit',
    minute: '2-digit',
  });

  // 1. Strict Quality Gate override when pixel quality fails threshold (< 0.50)
  if (quality.isEvidenceInsufficient) {
    const matchedDemo = demoId ? DEMO_SCENARIOS.find((d) => d.id === demoId) : undefined;
    const boxes: BoundingBox[] = matchedDemo ? matchedDemo.boxes : [];

    return {
      id,
      demoId: demoId ?? null,
      timestamp,
      imageName,
      imageUrl,
      siteZone,
      inspectorName,
      score: Math.round(quality.qualityConfidence * 65),
      riskLevel: 'unknown',
      verdictTitle: '证据不足 · 无法判定',
      summary: `前置像素质检门控触发（${quality.insufficientReason}）。为遵循工程审慎原则、避免模型在暗光模糊场景产生安全幻觉，系统拒绝给出“安全”结论，请补光复拍。`,
      confidence: quality.qualityConfidence,
      engineMode: 'quality-gate',
      modelLabel: '像素质量门控引擎（防幻觉拦截）',
      quality,
      boxes,
      evidenceChain: buildEvidenceChain(quality, boxes, '前端 Canvas 像素质检门控'),
      recommendations: matchedDemo
        ? matchedDemo.recommendations
        : [
            '在拍摄区域开启补充照明，避免强逆光直射镜头，保持手持稳定后重新拍摄上传。',
            '若现场确为地下室或夜间通道，请对照《JGJ/T 46-2024》检查临时安全照明设置。',
          ],
    };
  }

  // 2. Live Vision LLM Mode when user configured an API key
  if (config.apiKey.trim()) {
    let compressed = await compressImage(imageUrl, 1280, 0.82);
    if (compressed.dataUrl.length > 900_000) {
      compressed = await compressImage(imageUrl, 1024, 0.72);
    }
    const { dataUrl, width: sentW, height: sentH } = compressed;

    const endpoint = resolveChatEndpoint(config.baseUrl);
    const visionModel = config.visionModel.trim() || DEFAULT_AI_CONFIG.visionModel;
    const cacheKey = `vlm:v8:${computeFingerprint(dataUrl)}:${normalizeBaseUrl(config.baseUrl)}:${visionModel}:${siteZone.trim()}`;

    if (!bypassCache) {
      const cached = readVisionCache(cacheKey);
      if (cached) {
        return {
          ...cached,
          id,
          demoId: demoId ?? null,
          timestamp,
          imageName,
          imageUrl,
          siteZone,
          inspectorName,
          quality,
          usage: cached.usage
            ? { ...cached.usage, latencyMs: 0, cached: true }
            : undefined,
          evidenceChain: buildEvidenceChain(
            quality,
            cached.boxes,
            `云端视觉大模型 (${visionModel}) · 一致性缓存`
          ),
        };
      }
    }

    const systemPrompt = `你是一名严谨的中国建筑施工安全AI巡检专家，熟悉《JGJ 59-2011》《JGJ 80-2016》《JGJ/T 46-2024》。
请严格基于图片**真实可见内容**先逐项填写 sceneCheck，再严格依据 sceneCheck 输出对应检测框 boxes，禁止遗漏明显目标，也禁止臆造不存在的隐患。

【核查判定标准】
1. 作业环境判断（isElevatedEdge）：
   - 仅当画面明确处于高处楼层临边（楼板边缘外侧直接凌空，下方可见远处城市建筑/街道/明显高空落差）时填 true；
   - 若处于地面施工场地/碎石地面/地下室顶板平整区域（周边无高空凌空边缘），填 false，此时**禁止**输出“临边防护栏杆缺失”或“临边未系安全带”。
2. 逐一清点前景清晰作业人员（workerCount 与 workersSummary，从左到右逐人列出，忽略远处背景模糊小人）：
   - 每人同时核查两项：① 头部是否戴安全帽（戴帽标 severity="safe"，未戴帽赤头**必须**标 severity="danger"，依据 JGJ 59-2011 3.13.3）；② 上身是否穿高可视荧光反光背心（穿着标 severity="safe"，普通T恤/卫衣/深色工装未穿反光背心标 severity="warn"）。
   - **【强制完整画框】即使画面中存在高风险或需整改隐患，也必须在 boxes 中同时画出每一名清晰前景人员的「头部安全帽框（含已合规佩戴的白色/黄色安全帽）」与「上身反光背心框（含已合规穿着的反光背心）」！即有 N 名清晰工人时，boxes 中至少包含 2N 个安全帽/反光背心框，绝不因已标违规框而省略合规框。每个框的 label 必须严格对应框内真实部位与颜色：头部框只能用“合规 · 黄色安全帽 / 合规 · 白色安全帽 / 高风险 · 未佩戴安全帽”，上身躯干框只能用“合规 · 反光背心 / 需整改 · 未穿反光背心”，严禁把反光背心框误标为安全帽，也严禁把黄色安全帽误标为白色安全帽。**
3. 高处临边逐段核查（仅当 isElevatedEdge=true 时核查，务必盯紧工人双脚与身后）：
   - 先填写 edgeSegmentCheck：依次描述楼板左段、**工人双脚紧贴的楼板边及正身后中段**、楼板右段各自有无栏杆。
   - 再填写 isWorkerStandingAtUnprotectedDrop：仔细看工人双脚前方/脚边是否为光秃秃的混凝土楼板边，且工人小腿/腰部与背景城市街道之间没有任何横向护栏或安全网阻挡？若是（哪怕左右两侧远处有护栏），填 true；若整条可见临边均有连续护栏封闭（工人站在护栏内侧安全楼面上），填 false。
   - 只要 isWorkerStandingAtUnprotectedDrop=true 或任意一段边缘护栏中断敞开，hasOpenGuardrailGap **必须填 true**，且必须在 boxes 中：
     a) 框出**没有护栏的敞开缺口区域**（注意：框在工人身旁/身后无栏杆的缺口处，不要误标左侧已有栏杆为合规而忽略缺口！），标 severity="danger"（高风险 · 临边防护栏杆缺失，JGJ 80-2016 4.1.1 / 4.3.1）；
     b) 对站在该无护栏缺口边且未系安全带的工人，增加 1 个全身/腰部框标 severity="danger"（高风险 · 临边作业未系安全带，JGJ 80-2016 3.0.5，注意仍需保留该工人的合规安全帽框与合规反光背心框）。
   - 只有整条可见楼板边缘从左到右全部连续被护栏封闭无缺口时，hasOpenGuardrailGap 才填 false，框出护栏标 severity="safe"。
4. 地面临时用电、杂物堆放与材料区分（hasFloorCable 与 hasGroundDebris）：
   - **hasFloorCable**：仅当作业地面出现明显盘绕弯曲、未经架空或穿管保护的橙色/黑色软电线电缆时填 true，合并为 1 个紧凑框标 severity="warn"（需整改 · 临时电缆拖地杂乱，JGJ/T 46-2024 6.2.3），勿对同一团电缆重复画框；地面直条成捆的灰色/深色金属钢筋不是电缆！
   - **hasGroundDebris**：若人员行走作业通道地面大面积散落碎石瓦砾、零散废木方、杂乱钢筋头/建筑垃圾影响通行安全（区别于平整混凝土楼面上仅在侧边整齐成垛码放的钢筋网片与模板），则 hasGroundDebris **必须填 true**，且在 boxes 中**必须合并框出**地面下半部分杂乱区域标为 category="material"、severity="warn"（需整改 · 地面散落建筑垃圾）；若地面整体平整干净且材料仅靠边整齐码放，则 hasGroundDebris 填 false，不标杂物违章。
5. 评分与等级硬约束：
   - 存在任意 danger 框 -> riskLevel="danger"，score 在 20~46，verdictTitle 必须含“高风险”；
   - 无 danger 但有 warn 框 -> riskLevel="warn"，score 在 55~78，verdictTitle 必须为“需整改 · 存在安全隐患”；
   - 全部为 safe 框 -> riskLevel="safe"，score 在 88~96，verdictTitle 为“基本安全 · 现场规范”。

只输出纯 JSON 对象（box_2d 必须为一维整数数组 [xmin, ymin, xmax, ymax]，0~1000 归一化，按独立目标拆出 4~7 个紧凑框，严禁只输出 1 个整图大框）：
{
  "sceneCheck": {
    "isElevatedEdge": true或false,
    "workerCount": 前景清晰工人数整数,
    "workersSummary": ["从左到右逐人写出：安全帽颜色或未戴安全帽、是否穿反光背心"],
    "edgeSegmentCheck": "若isElevatedEdge=true，写明边缘左段、工人双脚紧贴及正身后中段、右段各自有无护栏；否则写非高空临边",
    "isWorkerStandingAtUnprotectedDrop": true或false,
    "hasOpenGuardrailGap": true或false,
    "hasFloorCable": true或false,
    "hasGroundDebris": true或false
  },
  "score": 0到100整数,
  "riskLevel": "safe" | "warn" | "danger" | "unknown",
  "verdictTitle": "简洁结论标题",
  "summary": "100字以内客观描述",
  "boxes": [
    {
      "label": "如：合规 · 黄色安全帽 / 合规 · 白色安全帽 / 合规 · 反光背心 / 合规 · 临边防护栏杆 / 高风险 · 未佩戴安全帽 / 需整改 · 未穿反光背心 / 高风险 · 临边防护栏杆缺失 / 需整改 · 临时电缆拖地杂乱 / 需整改 · 地面散落建筑垃圾",
      "category": "ppe" | "edge" | "electric" | "material" | "quality",
      "severity": "safe" | "warn" | "danger" | "unknown",
      "confidence": 0.0到1.0,
      "box_2d": [xmin, ymin, xmax, ymax],
      "standardCode": "如 JGJ 59-2011 3.13.3 / JGJ 80-2016 4.1.1",
      "description": "一句具体视觉依据"
    }
  ],
  "recommendations": ["建议1", "建议2"]
}`;

    const baseUserText = `巡查部位：${siteZone}。请先填写 sceneCheck，再完整输出所有检测框（每名清晰工人的安全帽框与反光背心框均须输出，含合规绿色框；高处临边缺口、未系安全带、拖地电缆或地面散落杂物单独输出），严格返回纯 JSON。`;

    const primaryExtra = extraModelParams(config.baseUrl, visionModel, 'vision');
    const canDisableThinking = isBigModelEndpoint(config.baseUrl) && supportsGlmThinking(visionModel);

    const scoreCandidateCompleteness = (
      obj: Record<string, unknown>
    ): {
      score: number;
      hasDanger: boolean;
      workerCount: number;
      boxesLen: number;
      helmetCount: number;
      vestCount: number;
      missingHelmetOrVest: boolean;
      missingDebris: boolean;
    } => {
      const sc = (
        obj.sceneCheck && typeof obj.sceneCheck === 'object' ? obj.sceneCheck : {}
      ) as Record<string, unknown>;
      const rawBoxList = Array.isArray(obj.boxes) ? obj.boxes : [];
      const workerCount = Math.max(0, Math.round(safeNumber(sc.workerCount, 0)));
      const hasGroundDebris = sc.hasGroundDebris === true;
      let helmetCount = 0;
      let vestCount = 0;
      let hazardCount = 0;
      let hasDanger = false;
      let hasDebrisBox = false;
      for (const b of rawBoxList) {
        const item = (b || {}) as Record<string, unknown>;
        const lbl = String(item.label || '');
        const sev = String(item.severity || '');
        const cat = String(item.category || '');
        if (/背心|反光衣|警示服/.test(lbl)) {
          vestCount++;
        } else if (/安全帽|头盔|赤头/.test(lbl)) {
          helmetCount++;
        }
        if (cat === 'material' || /垃圾|杂物|木方|散落/.test(lbl)) {
          hasDebrisBox = true;
        }
        if (sev === 'danger' || /未戴安全帽|未佩戴安全帽|临边.*缺失|未系安全带/.test(lbl)) {
          hasDanger = true;
          hazardCount++;
        } else if (sev === 'warn') {
          hazardCount++;
        }
      }
      const missingHelmetOrVest =
        workerCount >= 1 && (helmetCount < workerCount || vestCount < workerCount);
      const missingDebris = hasGroundDebris && !hasDebrisBox;
      const ppeCoveredScore =
        Math.min(helmetCount, workerCount) * 25 + Math.min(vestCount, workerCount) * 25;
      const score =
        (hasDanger ? 1000 : 0) +
        hazardCount * 50 +
        (hasDebrisBox ? 30 : 0) +
        ppeCoveredScore +
        Math.min(rawBoxList.length, 8) * 5;
      return {
        score,
        hasDanger,
        workerCount,
        boxesLen: rawBoxList.length,
        helmetCount,
        vestCount,
        missingHelmetOrVest,
        missingDebris,
      };
    };

    let lastError: unknown;
    let bestParsed: Record<string, unknown> | null = null;
    let bestCompleteness = -1;
    let bestHasDanger = false;
    let forceStripVendorParams = false;
    let retryReminder = '';
    // Real token-consumption evidence accumulated across attempts.
    let visionUsage: ModelUsage | undefined;
    const visionStartedAt = performance.now();

    for (let attempt = 0; attempt < 2; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), attempt === 0 ? 45000 : 40000);
      try {
        const extra =
          attempt === 0
            ? primaryExtra
            : forceStripVendorParams
              ? {}
              : canDisableThinking
                ? { thinking: { type: 'disabled' } }
                : {};
        const requestMessages = [
          { role: 'system', content: systemPrompt },
          {
            role: 'user',
            content: [
              { type: 'text', text: `${baseUserText}${retryReminder}` },
              { type: 'image_url', image_url: { url: dataUrl } },
            ],
          },
        ];
        const requestPayload = JSON.stringify({
          model: visionModel,
          ...(extra.do_sample === false ? {} : { temperature: 0 }),
          max_tokens: 2400,
          ...extra,
          messages: requestMessages,
        });

        const response = await fetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${config.apiKey.trim()}`,
          },
          signal: controller.signal,
          body: requestPayload,
        });

        if (!response.ok) {
          const errText = await response.text();
          const err = new Error(`视觉大模型请求失败 (${response.status}): ${errText.slice(0, 180)}`);
          if (response.status === 401 || response.status === 403 || response.status === 404) {
            throw err;
          }
          if (response.status === 400 && attempt === 0 && Object.keys(extra).length > 0) {
            forceStripVendorParams = true;
            lastError = err;
            continue;
          }
          if (response.status >= 400 && response.status < 500 && response.status !== 429) {
            throw err;
          }
          lastError = err;
          continue;
        }

        const json = (await response.json()) as {
          model?: unknown;
          usage?: ChatCompletionUsage;
          choices?: Array<{ finish_reason?: string; message?: { content?: unknown } }>;
        };
        const attemptUsage = toModelUsage(
          json,
          visionModel,
          performance.now() - visionStartedAt,
          providerOf(config)
        );
        visionUsage = visionUsage
          ? {
              ...attemptUsage,
              promptTokens:
                (visionUsage.promptTokens ?? 0) + (attemptUsage.promptTokens ?? 0),
              completionTokens:
                (visionUsage.completionTokens ?? 0) + (attemptUsage.completionTokens ?? 0),
              totalTokens:
                (visionUsage.totalTokens ?? 0) + (attemptUsage.totalTokens ?? 0),
            }
          : attemptUsage;
        const choice = json.choices?.[0];
        const rawContent = readMessageContent(choice?.message?.content);
        if (!rawContent.trim() || choice?.finish_reason === 'length') {
          lastError = new Error('视觉大模型思考或输出被截断，未返回完整结构化结果');
          continue;
        }
        const candidateParsed = extractJsonObject(rawContent);
        const metrics = scoreCandidateCompleteness(candidateParsed);

        if (!bestParsed || ((!bestHasDanger || metrics.hasDanger) && metrics.score > bestCompleteness)) {
          bestParsed = candidateParsed;
          bestCompleteness = metrics.score;
          bestHasDanger = metrics.hasDanger;
        }

        if (
          attempt === 0 &&
          ((metrics.workerCount >= 1 &&
            (metrics.boxesLen <= 1 || metrics.missingHelmetOrVest)) ||
            metrics.missingDebris)
        ) {
          const missingNotes: string[] = [];
          if (metrics.workerCount >= 1 && (metrics.boxesLen <= 1 || metrics.missingHelmetOrVest)) {
            missingNotes.push(
              `严格区分头部安全帽框（标“合规 · 黄色/白色安全帽”或“高风险 · 未佩戴安全帽”）与上身躯干反光背心框（标“合规 · 反光背心”或“需整改 · 未穿反光背心”），确保全部 ${metrics.workerCount} 名清晰工人各有 1 个安全帽框与 1 个反光背心框，严禁把背心框标成安全帽`
            );
          }
          if (metrics.missingDebris) {
            missingNotes.push('补充框出地面散落建筑垃圾（category="material", severity="warn"）');
          }
          retryReminder = `\n补充要求：刚才部分检测框缺失或标签有误，请务必${missingNotes.join('，并')}。`;
          lastError = new Error('检测框输出不完整，自动重试补全');
          continue;
        }
        break;
      } catch (err) {
        lastError = err;
        if (err instanceof Error && /\((401|403|404)\)/.test(err.message)) {
          throw err;
        }
      } finally {
        clearTimeout(timer);
      }
    }

    const parsed = bestParsed;
    if (!parsed) {
      throw lastError instanceof Error ? lastError : new Error('视觉大模型分析超时或返回异常');
    }

    const extractFourCoords = (raw: unknown): [number, number, number, number] | null => {
      if (Array.isArray(raw)) {
        if (raw.length === 4 && !Array.isArray(raw[0])) {
          const nums = raw.map((v) => safeNumber(v, NaN));
          if (nums.every(Number.isFinite)) {
            return [nums[0], nums[1], nums[2], nums[3]];
          }
        }
        if (raw.length >= 1 && Array.isArray(raw[0])) {
          return extractFourCoords(raw[0]);
        }
      } else if (typeof raw === 'string') {
        const matches = raw.match(/[-+]?\d*\.?\d+/g);
        if (matches && matches.length >= 4) {
          const nums = matches.slice(0, 4).map(Number);
          if (nums.every(Number.isFinite)) {
            return [nums[0], nums[1], nums[2], nums[3]];
          }
        }
      }
      return null;
    };

    const sceneCheck = (
      parsed.sceneCheck && typeof parsed.sceneCheck === 'object' ? parsed.sceneCheck : {}
    ) as Record<string, unknown>;

    const rawBoxes = Array.isArray(parsed.boxes) ? parsed.boxes : [];
    const extractedCoords = rawBoxes.map((b) => {
      const item = (b || {}) as Record<string, unknown>;
      return extractFourCoords(item.box_2d ?? item.bbox_2d);
    });
    const flatCoords = extractedCoords.flatMap((c) => (c ? c : []));
    const globalMaxCoord = flatCoords.length > 0 ? Math.max(...flatCoords) : 1000;
    const isNormalizedUnit = globalMaxCoord <= 1.05;
    const isRawPixelCoords = globalMaxCoord > 1010;
    const scaleX = isNormalizedUnit ? 100 : isRawPixelCoords ? 100 / Math.max(1, sentW) : 0.1;
    const scaleY = isNormalizedUnit ? 100 : isRawPixelCoords ? 100 / Math.max(1, sentH) : 0.1;

    const mappedBoxes: BoundingBox[] = rawBoxes.map((b, i) => {
      const item = (b || {}) as Record<string, unknown>;
      let sev = (['safe', 'warn', 'danger', 'unknown'].includes(String(item.severity))
        ? String(item.severity)
        : 'warn') as RiskLevel;
      const cat = (['ppe', 'edge', 'electric', 'material', 'quality'].includes(
        String(item.category)
      )
        ? String(item.category)
        : 'ppe') as BoundingBox['category'];
      let label = String(item.label || `检测目标 #${i + 1}`);
      let standardCode = item.standardCode ? String(item.standardCode) : undefined;
      const desc = String(item.description || '视觉大模型识别出的现场安全特征');

      if (
        /安全帽|头盔/.test(label) &&
        !/背心/.test(label) &&
        /反光背心|反光衣|荧光.*背心|高可视.*背心|警示服/.test(desc) &&
        !/安全帽|头盔/.test(desc)
      ) {
        label = sev === 'safe' ? '合规 · 反光背心' : '需整改 · 未穿反光背心';
        if (standardCode?.includes('3.13.3')) {
          standardCode = '现场 PPE 管理规范';
        }
      } else if (
        label.includes('白色安全帽') &&
        /黄色安全帽|黄帽|黄色头盔/.test(desc) &&
        !/白帽|白色安全帽/.test(desc)
      ) {
        label = label.replace('白色安全帽', '黄色安全帽');
      }

      // Enforce mandatory danger floor for severe safety violations
      if (/未戴安全帽|未佩戴安全帽|无安全帽|赤头/.test(label)) {
        sev = 'danger';
        if (!label.startsWith('高风险')) {
          const cleanName = label.includes('·')
            ? label.split('·').slice(1).join('·').trim()
            : label;
          label = `高风险 · ${cleanName}`;
        }
        if (!standardCode) {
          standardCode = 'JGJ 59-2011 3.13.3';
        }
      } else if (/临边.*缺失|护栏缺失|无护栏|未系安全带/.test(label)) {
        sev = 'danger';
      }

      let bx = 10;
      let by = 10;
      let bw = 20;
      let bh = 20;

      const boxCoords = extractedCoords[i];
      if (boxCoords) {
        const [x1, y1, x2, y2] = boxCoords;
        bx = clamp(Math.min(x1, x2) * scaleX, 0, 96);
        by = clamp(Math.min(y1, y2) * scaleY, 0, 96);
        bw = clamp(Math.abs(x2 - x1) * scaleX, 3, 100 - bx);
        bh = clamp(Math.abs(y2 - y1) * scaleY, 3, 100 - by);
      } else {
        const rx = safeNumber(item.x, 10);
        const ry = safeNumber(item.y, 10);
        const rw = safeNumber(item.w, 20);
        const rh = safeNumber(item.h, 20);
        const scale = Math.max(rx, ry, rw, rh) > 100 ? 0.1 : 1;
        bx = clamp(rx * scale, 0, 96);
        by = clamp(ry * scale, 0, 96);
        bw = clamp(rw * scale, 3, 100 - bx);
        bh = clamp(rh * scale, 3, 100 - by);
      }

      return {
        id: `vlm-${i + 1}`,
        label,
        category: cat,
        severity: sev,
        confidence: clamp(safeNumber(item.confidence, 0.85), 0.1, 0.99),
        x: Number(bx.toFixed(1)),
        y: Number(by.toFixed(1)),
        w: Number(bw.toFixed(1)),
        h: Number(bh.toFixed(1)),
        standardCode,
        description: desc,
      };
    });

    // Guard against VLM labeling torso vest boxes below helmet boxes as "安全帽"
    const correctedBoxes: BoundingBox[] = mappedBoxes.map((box) => {
      if (
        box.category === 'ppe' &&
        box.severity === 'safe' &&
        /安全帽|头盔/.test(box.label) &&
        !/背心/.test(box.label)
      ) {
        const boxCenterX = box.x + box.w / 2;
        const hasUpperHelmet = mappedBoxes.some((upper) => {
          if (upper.id === box.id || upper.category !== 'ppe') return false;
          if (!/安全帽|头盔|赤头/.test(upper.label) || /背心/.test(upper.label)) return false;
          const upperCenterX = upper.x + upper.w / 2;
          return (
            Math.abs(boxCenterX - upperCenterX) <= Math.max(upper.w, box.w) * 0.65 &&
            box.y >= upper.y + upper.h * 0.45 &&
            box.h > upper.h * 1.15
          );
        });
        if (hasUpperHelmet) {
          return {
            ...box,
            label: '合规 · 反光背心',
            standardCode: '现场 PPE 管理规范',
            description: /安全帽|头盔/.test(box.description)
              ? '作业人员上身穿着高可视反光背心（位于头部安全帽下方躯干区域）。'
              : box.description,
          };
        }
      }
      return box;
    });

    // Drop hallucinated elevated-edge boxes when sceneCheck confirms ground-level site
    const groundFilteredBoxes =
      sceneCheck.isElevatedEdge === false
        ? correctedBoxes.filter(
            (b) => b.category !== 'edge' && !/临边.*缺失|护栏缺失|未系安全带/.test(b.label)
          )
        : correctedBoxes;
    const edgeCheckedBoxes = groundFilteredBoxes.length > 0 ? groundFilteredBoxes : correctedBoxes;

    // Drop accidental full-frame wrapper boxes when specific object boxes were already detected
    const specificBoxes =
      edgeCheckedBoxes.length >= 2
        ? edgeCheckedBoxes.filter((b) => !((b.w > 88 && b.h > 88) || (b.w > 92 && b.h > 72)))
        : edgeCheckedBoxes;
    const unmergedBoxes = specificBoxes.length > 0 ? specificBoxes : edgeCheckedBoxes;

    // Deduplicate overlapping boxes of the same category & severity (e.g., duplicate floor cable boxes)
    const dedupedBoxes: BoundingBox[] = [];
    for (const candidate of unmergedBoxes) {
      const areaCand = candidate.w * candidate.h;
      const dupIdx = dedupedBoxes.findIndex((existing) => {
        if (existing.category !== candidate.category || existing.severity !== candidate.severity) {
          return false;
        }
        const ix = Math.max(
          0,
          Math.min(existing.x + existing.w, candidate.x + candidate.w) -
            Math.max(existing.x, candidate.x)
        );
        const iy = Math.max(
          0,
          Math.min(existing.y + existing.h, candidate.y + candidate.h) -
            Math.max(existing.y, candidate.y)
        );
        const interArea = ix * iy;
        const areaExist = existing.w * existing.h;
        const unionArea = areaExist + areaCand - interArea;
        const iou = unionArea > 0 ? interArea / unionArea : 0;
        const containment = Math.min(areaExist, areaCand) > 0 ? interArea / Math.min(areaExist, areaCand) : 0;
        return iou > 0.45 || containment > 0.75;
      });
      if (dupIdx === -1) {
        dedupedBoxes.push(candidate);
      } else {
        const existing = dedupedBoxes[dupIdx];
        const preferLargerArea = existing.category !== 'ppe';
        const areaExist = existing.w * existing.h;
        const shouldReplace =
          candidate.confidence > existing.confidence + 0.02 ||
          (Math.abs(candidate.confidence - existing.confidence) <= 0.02 &&
            (preferLargerArea ? areaCand > areaExist : areaCand < areaExist));
        if (shouldReplace) {
          dedupedBoxes[dupIdx] = candidate;
        }
      }
    }

    // Deterministic box ordering so indices (01, 02, ...) stay identical across runs
    const sevOrder: Record<RiskLevel, number> = { danger: 0, warn: 1, unknown: 2, safe: 3 };
    const boxes = dedupedBoxes
      .slice()
      .sort((a, b) => {
        const sd = sevOrder[a.severity] - sevOrder[b.severity];
        if (sd !== 0) return sd;
        if (Math.abs(a.x - b.x) > 0.5) return a.x - b.x;
        return a.y - b.y;
      })
      .map((b, idx) => ({ ...b, id: `vlm-${idx + 1}` }));

    const dangerCount = boxes.filter((b) => b.severity === 'danger').length;
    const warnCount = boxes.filter((b) => b.severity === 'warn').length;

    let riskLevel = (['safe', 'warn', 'danger', 'unknown'].includes(String(parsed.riskLevel))
      ? String(parsed.riskLevel)
      : 'warn') as RiskLevel;
    let score = clamp(Math.round(safeNumber(parsed.score, 70)), 0, 100);
    let verdictTitle = String(parsed.verdictTitle || 'AI 视觉分析完成');

    // Deterministic score & severity consistency guard so severe violations cannot score 85+
    if (dangerCount > 0) {
      riskLevel = 'danger';
      score = Math.min(score, Math.max(20, 48 - (dangerCount - 1) * 10 - warnCount * 4));
      if (/安全|规范/.test(verdictTitle) && !verdictTitle.includes('不安全')) {
        verdictTitle = '高风险 · 存在严重安全隐患';
      } else if (!verdictTitle.includes('高风险') && !verdictTitle.includes('不安全')) {
        verdictTitle = `高风险 · ${verdictTitle}`;
      }
    } else if (warnCount > 0) {
      if (riskLevel === 'safe') riskLevel = 'warn';
      score = Math.min(score, Math.max(52, 79 - warnCount * 8));
      if (/安全|规范/.test(verdictTitle) && !/不安全|隐患|整改/.test(verdictTitle)) {
        verdictTitle = '需整改 · 存在安全隐患';
      }
    } else if (boxes.length > 0 && boxes.every((b) => b.severity === 'safe')) {
      riskLevel = 'safe';
      score = clamp(score, 85, 98);
    } else if (riskLevel === 'safe') {
      score = clamp(score, 85, 98);
    }

    const rawRecs = Array.isArray(parsed.recommendations)
      ? parsed.recommendations.map(String).map((s) => s.trim()).filter(Boolean)
      : [];
    const recs =
      rawRecs.length > 0
        ? rawRecs
        : riskLevel === 'safe'
          ? ['现场安全防护措施落实到位，维持常态化班前检查与巡查记录即可。']
          : ['请结合现场安全员复核结果落实现场整改。'];
    const modelName = config.visionModel.trim() || DEFAULT_AI_CONFIG.visionModel;

    const resultPayload: InspectionResult = {
      id,
      demoId: demoId ?? null,
      timestamp,
      imageName,
      imageUrl,
      siteZone,
      inspectorName,
      score,
      riskLevel,
      verdictTitle,
      summary: String(parsed.summary || '已完成多模态视觉大模型隐患分析。'),
      confidence: clamp(
        Number(((quality.qualityConfidence + 0.92) / 2).toFixed(2)),
        0.5,
        0.97
      ),
      engineMode: 'vision-llm',
      modelLabel: `云端视觉大模型 · ${modelName}`,
      usage: visionUsage
        ? { ...visionUsage, latencyMs: Math.round(performance.now() - visionStartedAt) }
        : undefined,
      quality,
      boxes,
      evidenceChain: buildEvidenceChain(quality, boxes, `云端视觉大模型 (${modelName})`),
      recommendations: recs,
    };

    const { id: _id, timestamp: _ts, imageUrl: _url, quality: _q, ...cacheable } = resultPayload;
    writeVisionCache(cacheKey, cacheable);
    return resultPayload;
  }

  // 3. Offline Demo Fallback Mode
  const matchedDemo = demoId ? DEMO_SCENARIOS.find((d) => d.id === demoId) : undefined;
  if (matchedDemo) {
    return {
      id,
      demoId: matchedDemo.id,
      timestamp,
      imageName,
      imageUrl,
      siteZone,
      inspectorName,
      score: matchedDemo.baseScore,
      riskLevel: matchedDemo.expectedLevel,
      verdictTitle: matchedDemo.verdictTitle,
      summary: matchedDemo.summary,
      confidence: quality.qualityConfidence,
      engineMode: 'local-demo',
      modelLabel: '内置实景样例 · 标定识别',
      quality,
      boxes: matchedDemo.boxes,
      evidenceChain: buildEvidenceChain(
        quality,
        matchedDemo.boxes,
        '内置实景样例标定引擎'
      ),
      recommendations: matchedDemo.recommendations,
    };
  }

  return {
    id,
    demoId: null,
    timestamp,
    imageName,
    imageUrl,
    siteZone,
    inspectorName,
    score: Math.round(quality.qualityConfidence * 100),
    riskLevel: 'unknown',
    verdictTitle: '质检通过 · 当前设备未配置模型 Key',
    summary:
      '自传现场照已通过前端像素清晰度与照度门控。因 API Key 仅保存在对应浏览器的本地存储，当前设备尚未配置视觉大模型密钥，故暂未执行隐患目标框识别；点此配置后将自动开始识别。',
    confidence: Number((quality.qualityConfidence * 0.7).toFixed(2)),
    engineMode: 'unconfigured',
    modelLabel: '仅完成前端像素质检（当前设备未配置视觉模型 Key）',
    quality,
    boxes: [],
    evidenceChain: buildEvidenceChain(quality, [], '本地像素质检门控（等待配置视觉大模型 Key）'),
    recommendations: [
      '点击下方「填入 API Key 立即识别」，配置视觉大模型密钥后即可自动对当前照片执行隐患框选识别。',
      '提示：API Key 仅保存在当前浏览器本地，切换手机或新浏览器测试时需配置一次。',
    ],
  };
}

/**
 * Runs AI Tool #2: Compliance RAG Q&A (retrieves JGJ standards locally, then calls LLM or formats grounded answer).
 */
export async function runRagComplianceAnswer(params: {
  question: string;
  config: AiConfig;
}) : Promise<{
  answer: string;
  retrieved: RetrievedStandard[];
  engineUsed: 'text-llm' | 'local-rag';
  fallbackReason?: string;
  usage?: ModelUsage;
}> {
  const { question, config } = params;
  const retrieved = retrieveRelevantStandards(question, 3);
  const contextText = retrieved
    .map(
      (r, idx) =>
        `[参考条款 ${idx + 1}] ${r.chunk.standardName} ${r.chunk.clause} (${r.chunk.code})\n规定内容：${r.chunk.content}\n处置建议：${r.chunk.rectificationGuide}`
    )
    .join('\n\n');

  let fallbackReason: string | undefined;

  if (config.apiKey.trim()) {
    const endpoint = resolveChatEndpoint(config.baseUrl);
    const textModel = config.textModel.trim() || DEFAULT_AI_CONFIG.textModel;
    const textExtra = extraModelParams(config.baseUrl, textModel, 'text');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 30000);
    const startedAt = performance.now();
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${config.apiKey.trim()}`,
        },
        signal: controller.signal,
        body: JSON.stringify({
          model: textModel,
          ...(textExtra.do_sample === false ? {} : { temperature: 0.25 }),
          max_tokens: 1500,
          ...textExtra,
          messages: [
            {
              role: 'system',
              content:
                '你是建筑工地安全合规问答助手。请严格依据提供的【检索到的国标规范条款】回答用户问题，明确写出条文编号，给出“依据条款 + 现场判定标准 + 整改措施”三段式简洁回答；不得编造未提供的条款编号。',
            },
            {
              role: 'user',
              content: `用户问题：${question}\n\n【检索到的国标规范条款】：\n${contextText}`,
            },
          ],
        }),
      });

      if (response.ok) {
        const json = (await response.json()) as {
          model?: unknown;
          usage?: ChatCompletionUsage;
          choices?: Array<{ message?: { content?: unknown } }>;
        };
        const content = readMessageContent(json.choices?.[0]?.message?.content).trim();
        if (content) {
          return {
            answer: content,
            retrieved,
            engineUsed: 'text-llm',
            usage: toModelUsage(json, textModel, performance.now() - startedAt, providerOf(config)),
          };
        }
        fallbackReason = '在线文本模型返回空内容，已自动切换本地国标 RAG 条文回答';
      } else {
        fallbackReason = `在线文本接口返回 HTTP ${response.status}，已自动回退本地国标 RAG 检索`;
      }
    } catch (err) {
      fallbackReason = `在线请求受限（${err instanceof Error ? err.message : '网络或 CORS 限制'}），已回退本地国标 RAG 检索`;
    } finally {
      clearTimeout(timer);
    }
  }

  const top = retrieved[0]?.chunk;
  const secondary = retrieved.slice(1);
  const answerLines: string[] = [];

  if (fallbackReason) {
    answerLines.push(`[降级提示] ${fallbackReason}`);
    answerLines.push('');
  }

  if (top) {
    answerLines.push(`【核心规范依据】${top.standardName} · ${top.clause}`);
    answerLines.push(`${top.content}`);
    answerLines.push('');
    answerLines.push(`【现场整改与处置建议】`);
    answerLines.push(`• ${top.rectificationGuide}`);
  }
  if (secondary.length > 0) {
    answerLines.push('');
    answerLines.push(`【关联参考条文】`);
    secondary.forEach((s) => {
      answerLines.push(`• ${s.chunk.code}（${s.chunk.title}）：${s.chunk.rectificationGuide}`);
    });
  }

  return {
    answer: answerLines.join('\n'),
    retrieved,
    engineUsed: 'local-rag',
    fallbackReason,
  };
}

/**
 * Generates a structured Safety Rectification Notice for a selected inspection record.
 */
export async function runRectificationDraft(params: {
  record: InspectionRecord;
  responsibleTeam: string;
  deadline: string;
  config: AiConfig;
}): Promise<RectificationNotice & { fallbackReason?: string }> {
  const { record, responsibleTeam, deadline, config } = params;

  const hazardBoxes = record.boxes.filter((b) => b.severity === 'danger' || b.severity === 'warn');

  const noticeNo = `ZG-${new Date().getFullYear()}${String(new Date().getMonth() + 1).padStart(
    2,
    '0'
  )}-${record.id.slice(-4).toUpperCase()}`;
  const issuedAt = new Date().toLocaleDateString('zh-CN');

  if (hazardBoxes.length === 0 && record.engineMode !== 'quality-gate') {
    return {
      noticeNo,
      issuedAt,
      siteZone: record.siteZone,
      responsibleTeam,
      deadline,
      riskLevel: record.riskLevel,
      hazardSummary: `「${record.siteZone}」经现场复核确认无待整改安全隐患。`,
      violatedStandards: ['无违反规范条款（经复核已剔除误报/现场合规）'],
      actions: ['维持现场安全防护与班前安全交底，无需下达停工整改。'],
      acceptanceCriteria: '经现场巡查复核安全可控，维持常态化每日巡检记录即可。',
      engineUsed: 'local-rag',
    };
  }

  const matchedChunkMap = new Map<string, SafetyStandardChunk>();
  for (const box of hazardBoxes) {
    const chunk = matchStandardForBox(box);
    if (chunk && !matchedChunkMap.has(chunk.id)) {
      matchedChunkMap.set(chunk.id, chunk);
    }
  }
  const fallbackRetrieved =
    matchedChunkMap.size === 0
      ? retrieveRelevantStandards(
          hazardBoxes.map((b) => `${b.label} ${b.description}`).join(' '),
          3
        )
      : [];
  const matchedChunks =
    matchedChunkMap.size > 0
      ? Array.from(matchedChunkMap.values())
      : fallbackRetrieved.map((r) => r.chunk);

  const stdCodes = Array.from(
    new Set([
      ...matchedChunks.map((c) => `${c.standardName} ${c.clause}`),
      ...hazardBoxes.map((b) => b.standardCode).filter((x): x is string => Boolean(x)),
    ])
  ).slice(0, 5);

  let fallbackReason: string | undefined;

  if (config.apiKey.trim()) {
    const endpoint = resolveChatEndpoint(config.baseUrl);
    const textModel = config.textModel.trim() || DEFAULT_AI_CONFIG.textModel;
    const textExtra = extraModelParams(config.baseUrl, textModel, 'text');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 30000);
    const startedAt = performance.now();
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${config.apiKey.trim()}`,
        },
        signal: controller.signal,
        body: JSON.stringify({
          model: textModel,
          ...(textExtra.do_sample === false ? {} : { temperature: 0.25 }),
          max_tokens: 1500,
          ...textExtra,
          messages: [
            {
              role: 'system',
              content: `请严格仅依据下方“已复核确认的隐患明细”起草正式《施工安全隐患整改通知单》纯 JSON，严禁补充、推测或引入明细以外的任何其他隐患或规范条款：
{
  "hazardSummary": "客观精准的隐患事实描述（仅覆盖给定隐患明细，60-120字）",
  "violatedStandards": ["仅列举与给定隐患对应的规范编号与条款说明"],
  "actions": ["针对给定隐患的具体可执行整改措施1", "措施2"],
  "acceptanceCriteria": "复查验收销项标准"
}`,
            },
            {
              role: 'user',
              content: `巡查部位：${record.siteZone}\n责任班组：${responsibleTeam}\n整改期限：${deadline}\n安全评分：${record.score}/100（${record.verdictTitle}）\n已复核确认的隐患明细：\n${hazardBoxes
                .map((b, i) => `${i + 1}. ${b.label}：${b.description}`)
                .join('\n')}\n对应规范与整改指引：\n${matchedChunks
                .map((c) => `${c.code} ${c.clause}｜${c.content}｜整改建议：${c.rectificationGuide}`)
                .join('\n')}`,
            },
          ],
        }),
      });

      if (response.ok) {
        const json = (await response.json()) as {
          model?: unknown;
          usage?: ChatCompletionUsage;
          choices?: Array<{ message?: { content?: unknown } }>;
        };
        const raw = readMessageContent(json.choices?.[0]?.message?.content);
        const parsed = extractJsonObject(raw);
        return {
          noticeNo,
          issuedAt,
          siteZone: record.siteZone,
          responsibleTeam,
          deadline,
          riskLevel: record.riskLevel,
          hazardSummary: String(parsed.hazardSummary || record.summary),
          violatedStandards:
            Array.isArray(parsed.violatedStandards) && parsed.violatedStandards.length > 0
              ? parsed.violatedStandards.map(String)
              : stdCodes,
          actions:
            Array.isArray(parsed.actions) && parsed.actions.length > 0
              ? parsed.actions.map(String)
              : matchedChunks.map((c) => c.rectificationGuide),
          acceptanceCriteria: String(
            parsed.acceptanceCriteria ||
              '整改完成后由责任班组上传对比照片，安全员现场复核符合上述规范要求后签字销项。'
          ),
          engineUsed: 'text-llm',
          usage: toModelUsage(json, textModel, performance.now() - startedAt, providerOf(config)),
        };
      }
      fallbackReason = `在线起草接口返回 HTTP ${response.status}，已使用本地 RAG 结构化起草`;
    } catch (err) {
      fallbackReason = `在线起草请求异常（${err instanceof Error ? err.message : '网络或 CORS 限制'}），已回退本地 RAG 结构化起草`;
    } finally {
      clearTimeout(timer);
    }
  }

  const hazardDetails = hazardBoxes.map((b) => `${b.label}（${b.description}）`).join('；');

  return {
    noticeNo,
    issuedAt,
    siteZone: record.siteZone,
    responsibleTeam,
    deadline,
    riskLevel: record.riskLevel,
    hazardSummary: hazardDetails
      ? `经 AI 视觉巡检与复核确认，在「${record.siteZone}」发现：${hazardDetails}`
      : `「${record.siteZone}」当前巡检结论为「${record.verdictTitle}」，${record.summary}`,
    violatedStandards:
      stdCodes.length > 0 ? stdCodes : ['《建筑施工安全检查标准》JGJ 59-2011 相关条款'],
    actions:
      matchedChunks.length > 0
        ? matchedChunks.map((c) => c.rectificationGuide)
        : record.recommendations,
    acceptanceCriteria:
      '请责任班组按期完成隐患闭环整改，留存整改前后同角度对比照片提交项目安全部复查，复核合格后方可销项恢复作业。',
    engineUsed: 'local-rag',
    fallbackReason,
  };
}

export async function testAiConnection(config: AiConfig): Promise<{ ok: boolean; message: string }> {
  if (!config.apiKey.trim()) {
    return { ok: false, message: '请先填写 API Key' };
  }
  const endpoint = resolveChatEndpoint(config.baseUrl);
  const textModel = config.textModel.trim() || DEFAULT_AI_CONFIG.textModel;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  const startedAt = performance.now();
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.apiKey.trim()}`,
      },
      signal: controller.signal,
      body: JSON.stringify({
        model: textModel,
        max_tokens: 64,
        ...extraModelParams(config.baseUrl, textModel, 'ping'),
        messages: [{ role: 'user', content: '回复 OK' }],
      }),
    });
    if (!res.ok) {
      const text = await res.text();
      return { ok: false, message: `连接失败 (${res.status}): ${text.slice(0, 120)}` };
    }
    const json = (await res.json().catch(() => ({}))) as {
      model?: unknown;
      usage?: ChatCompletionUsage;
    };
    const usage = toModelUsage(json, textModel, performance.now() - startedAt, providerOf(config));
    return {
      ok: true,
      message: `文本模型 (${usage.model}) 连通正常 · 耗时 ${usage.latencyMs} ms${
        usage.totalTokens !== undefined ? ` · 用量 ${usage.totalTokens} tokens` : ''
      }；视觉模型 (${config.visionModel}) 将在图片巡检提交时实测验证。`,
    };
  } catch (err) {
    return {
      ok: false,
      message: `请求异常（部分平台浏览器直连存在 CORS 限制）：${err instanceof Error ? err.message : '网络错误'}`,
    };
  } finally {
    clearTimeout(timer);
  }
}
