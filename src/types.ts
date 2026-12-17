export type RiskLevel = 'safe' | 'warn' | 'danger' | 'unknown';

export type EngineMode = 'vision-llm' | 'local-demo' | 'quality-gate' | 'unconfigured';

export interface BoundingBox {
  id: string;
  label: string;
  category: 'ppe' | 'edge' | 'electric' | 'material' | 'quality';
  severity: RiskLevel;
  confidence: number; // 0 - 1
  /** Normalized 0-100 coordinates relative to image dimensions */
  x: number;
  y: number;
  w: number;
  h: number;
  standardCode?: string;
  description: string;
}

export interface PixelQualityMetrics {
  width: number;
  height: number;
  meanLuminance: number; // 0-255
  darkRatio: number; // 0-1, pixels < 28 luma
  overexposedRatio: number; // 0-1, pixels > 251 luma
  sharpnessVariance: number; // Laplacian variance on 360px sample
  processingMs: number;
  qualityConfidence: number; // 0-1
  isEvidenceInsufficient: boolean;
  insufficientReason: string | null;
  /** 12x8 grid of low-luminance/blur heat intensity (0-1) for visual overlay */
  heatGrid: number[][];
}

export interface ModelUsage {
  /** Actual model id reported by the provider response (falls back to requested). */
  model: string;
  provider?: AiProvider;
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
  /** Wall-clock latency of the model call(s), milliseconds. */
  latencyMs: number;
  /** True when served from the consistency cache (no new token consumption). */
  cached?: boolean;
}

export interface InspectionResult {
  id: string;
  demoId?: string | null;
  timestamp: string;
  imageName: string;
  imageUrl: string;
  siteZone: string;
  inspectorName: string;
  score: number; // 0-100
  riskLevel: RiskLevel;
  verdictTitle: string;
  summary: string;
  confidence: number; // 0-1
  engineMode: EngineMode;
  modelLabel: string;
  /** Real model-call usage/timing evidence; absent for demo/quality-gate. */
  usage?: ModelUsage;
  quality: PixelQualityMetrics;
  boxes: BoundingBox[];
  evidenceChain: string[];
  recommendations: string[];
}

export interface DemoScenario {
  id: string;
  shortLabel: string;
  title: string;
  subtitle: string;
  imageUrl: string;
  siteZone: string;
  expectedLevel: RiskLevel;
  baseScore: number;
  verdictTitle: string;
  summary: string;
  boxes: BoundingBox[];
  recommendations: string[];
}

export type AiProvider = 'bigmodel' | 'nebius' | 'custom';

export interface AiConfig {
  /** Model provider; defaults to Zhipu BigModel. 'nebius' = Nebius Token Factory. */
  provider?: AiProvider;
  baseUrl: string;
  apiKey: string;
  visionModel: string;
  textModel: string;
}

export interface SafetyStandardChunk {
  id: string;
  code: string;
  standardName: string;
  clause: string;
  category: 'ppe' | 'edge' | 'electric' | 'fire' | 'scaffold' | 'material';
  title: string;
  content: string;
  rectificationGuide: string;
  keywords: string[];
}

export interface RetrievedStandard {
  chunk: SafetyStandardChunk;
  score: number;
  matchedTerms: string[];
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
  retrieved?: RetrievedStandard[];
  engineUsed?: 'text-llm' | 'local-rag';
  usage?: ModelUsage;
}

export interface RectificationNotice {
  noticeNo: string;
  issuedAt: string;
  siteZone: string;
  responsibleTeam: string;
  deadline: string;
  riskLevel: RiskLevel;
  hazardSummary: string;
  violatedStandards: string[];
  actions: string[];
  acceptanceCriteria: string;
  engineUsed: 'text-llm' | 'local-rag';
  usage?: ModelUsage;
}

export interface InspectionRecord {
  id: string;
  createdAt: string;
  siteZone: string;
  inspectorName: string;
  imageName: string;
  imageUrl: string;
  score: number;
  riskLevel: RiskLevel;
  verdictTitle: string;
  summary: string;
  engineMode: EngineMode;
  boxes: BoundingBox[];
  recommendations: string[];
  notice?: RectificationNotice;
}

export type MisjudgmentReason =
  | 'false_positive'
  | 'wrong_box'
  | 'wrong_severity'
  | 'quality_overblock'
  | 'other';

export interface FeedbackEntry {
  id: string;
  createdAt: string;
  resultId: string;
  feedbackType: 'box-misjudgment' | 'quality-gate-appeal';
  reason: MisjudgmentReason;
  note: string;
  siteZone: string;
  inspectorName: string;
  imageName: string;
  imageThumbUrl: string;
  modelLabel: string;
  originalScore: number;
  originalRiskLevel: RiskLevel;
  targetBox?: BoundingBox;
  qualityMetrics?: {
    width: number;
    height: number;
    meanLuminance: number;
    darkRatio: number;
    overexposedRatio: number;
    sharpnessVariance: number;
    insufficientReason: string | null;
  };
  rawBoxesCount: number;
}
