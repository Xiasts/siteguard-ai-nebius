import { matchStandardForBox } from '../data/safetyStandards';
import { BoundingBox, EngineMode, RiskLevel } from '../types';
import { shortLabel } from './riskStyles';

export interface FilterableInspection {
  score: number;
  riskLevel: RiskLevel;
  verdictTitle: string;
  summary: string;
  engineMode: EngineMode;
  boxes: BoundingBox[];
  recommendations: string[];
}

/**
 * Applies user-dismissed false-positive feedback consistently to boxes, score,
 * risk level, verdict title, summary, and recommendations so downstream
 * rectification notices and exports never mention dismissed hazards.
 */
export function applyFalsePositiveFilter<T extends FilterableInspection>(
  item: T,
  dismissedIds: Set<string>
): T {
  const removedCount = item.boxes.filter((b) => dismissedIds.has(b.id)).length;
  if (removedCount === 0) return item;

  const effectiveBoxes = item.boxes.filter((b) => !dismissedIds.has(b.id));
  const hazardBoxes = effectiveBoxes.filter(
    (b) => b.severity === 'danger' || b.severity === 'warn'
  );

  let score = item.score;
  let riskLevel: RiskLevel = item.riskLevel;
  let verdictTitle = item.verdictTitle;

  if (item.engineMode !== 'quality-gate' && item.engineMode !== 'unconfigured') {
    const dangerCount = effectiveBoxes.filter((b) => b.severity === 'danger').length;
    const warnCount = effectiveBoxes.filter((b) => b.severity === 'warn').length;
    if (dangerCount === 0 && warnCount === 0) {
      score = Math.max(item.score, 92);
      riskLevel = 'safe';
      verdictTitle = '基本安全 · 现场规范（复核后）';
    } else if (dangerCount === 0) {
      score = Math.max(item.score, Math.min(82, 85 - warnCount * 8));
      riskLevel = 'warn';
      verdictTitle = '存在一般隐患 · 需整改（复核后）';
    } else {
      score = Math.min(55, Math.max(25, 58 - dangerCount * 14 - warnCount * 6));
      riskLevel = 'danger';
      verdictTitle = '高风险 · 存在严重安全隐患';
    }
  }

  const summary =
    hazardBoxes.length === 0
      ? `已人工剔除 ${removedCount} 项误报，复核确认当前画面未发现待整改安全隐患。`
      : `已人工剔除 ${removedCount} 项误报，复核确认剩余 ${hazardBoxes.length} 项待整改隐患：${hazardBoxes
          .map((b) => `${shortLabel(b.label)}（${b.description}）`)
          .join('；')}。`;

  const recommendations: string[] = [];
  const seenRecs = new Set<string>();
  for (const box of hazardBoxes) {
    const std = matchStandardForBox(box);
    const guide =
      std?.rectificationGuide || `针对「${shortLabel(box.label)}」立即组织整改并拍照复查。`;
    if (!seenRecs.has(guide)) {
      seenRecs.add(guide);
      recommendations.push(guide);
    }
  }
  if (recommendations.length === 0) {
    recommendations.push('现场经人工复核未见违章隐患，可维持常态化班前安全交底。');
  }

  return {
    ...item,
    boxes: effectiveBoxes,
    score,
    riskLevel,
    verdictTitle,
    summary,
    recommendations,
  };
}
