import { RiskLevel } from '../types';

export interface RiskVisualTokens {
  label: string;
  /** Text color for verdicts on white */
  textHex: string;
  /** Small status square color */
  dotHex: string;
  /** Box stroke drawn on top of photos (needs to stay bright on dark images) */
  strokeHex: string;
  fillRgba: string;
  /** Background for the label tag drawn on photos */
  tagHex: string;
}

const RISK_STYLE_MAP: Record<RiskLevel, RiskVisualTokens> = {
  safe: {
    label: '合规',
    textHex: '#2e7d32',
    dotHex: '#2e7d32',
    strokeHex: '#43a047',
    fillRgba: 'rgba(67, 160, 71, 0.12)',
    tagHex: '#2e7d32',
  },
  warn: {
    label: '需整改',
    textHex: '#9a5b00',
    dotHex: '#e0a100',
    strokeHex: '#f5b800',
    fillRgba: 'rgba(245, 184, 0, 0.14)',
    tagHex: '#8a5a00',
  },
  danger: {
    label: '高风险',
    textHex: '#c62828',
    dotHex: '#c62828',
    strokeHex: '#e53935',
    fillRgba: 'rgba(229, 57, 53, 0.14)',
    tagHex: '#c62828',
  },
  unknown: {
    label: '无法判定',
    textHex: '#5f5e5a',
    dotHex: '#9e9d98',
    strokeHex: '#bdbcb7',
    fillRgba: 'rgba(158, 157, 152, 0.18)',
    tagHex: '#4f4e4a',
  },
};

export function getRiskTokens(level: RiskLevel): RiskVisualTokens {
  return RISK_STYLE_MAP[level] || RISK_STYLE_MAP.unknown;
}

/** "高风险 · 未佩戴安全帽" -> "未佩戴安全帽" (severity is already shown by color) */
export function shortLabel(label: string): string {
  const parts = label.split('·');
  return parts.length > 1 ? parts.slice(1).join('·').trim() : label.trim();
}

export function getCategoryLabel(category: string): string {
  switch (category) {
    case 'ppe':
      return '个人防护';
    case 'edge':
      return '临边高处';
    case 'electric':
      return '临时用电';
    case 'material':
      return '文明施工';
    case 'quality':
      return '影像质量';
    default:
      return '其他';
  }
}
