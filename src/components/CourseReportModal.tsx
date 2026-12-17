import { useState } from 'react';
import { X } from 'lucide-react';

interface CourseReportModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const REPORT_DRAFT_MARKDOWN = `## 1. 选题背景
传统工地安全巡查依赖人工逐区检查和纸质台账，夜间及盲区易漏检，高处临边防护监管滞后，整改过程中检索国标条文繁琐。本组围绕“AI + 土木工程安全管理”场景，设计并实现了《筑盾智巡 —— 工地安全 AI 巡查助手》。

## 2. 使用的两种 AI 工具
- AI 工具一（第 1 页 · 影像 AI 巡检）：多模态视觉大模型（支持 GLM-4.6V / Qwen-VL 等）。照片先经过前端像素质检门控：计算平均亮度、暗区占比与拉普拉斯锐度方差，过暗、过曝或运动模糊的照片直接判定为“证据不足”，防止模型产生安全幻觉；通过质检的影像由视觉大模型输出隐患坐标框、类别、置信度及关联国标编号。
- AI 工具二（第 2 页 · 规范问答与整改中心）：大语言模型 + 本地国标知识库检索（RAG）。知识库收录《JGJ 59-2011》《JGJ 80-2016》《JGJ/T 46-2024》（替代 JGJ 46-2005）《GB 50720-2011》《JGJ 130-2011》核心条文切片。提问时先通过双向同义词扩展与二元词检索召回 Top-3 规范原文，再驱动大模型生成依规解答或《安全隐患整改通知单》。

## 3. 关键参数
- 质检降采样宽度 360 px（透明像素不参与统计）；暗像素阈值 < 28/255，过曝像素 > 251/255
- 平均亮度 < 52 或暗区 > 56%、拉普拉斯锐度方差 < 75、过曝 > 42%、短边 < 360 px，任一项均独立将质量置信度降至 0.50 以下
- 质量置信度 < 0.50 时强制输出“证据不足 · 无法判定”
- 综合风险分级：合规安全 / 需整改 / 高风险不安全 / 证据不足`;

const PARAMS: Array<[string, string, string]> = [
  ['锐度', '拉普拉斯方差 < 75', '拦下失焦、手抖的照片'],
  ['照度', '平均亮度 < 52 或暗区 > 56%', '拦下夜间欠曝照片'],
  ['过曝', '过曝像素 > 42%', '拦下强逆光过曝照片'],
  ['放行', '质量置信度 ≥ 0.50', '低于此值不给安全结论'],
  ['检索', 'Top-3 条文', '回答必须引用命中的条文'],
];

export function CourseReportModal({ isOpen, onClose }: CourseReportModalProps) {
  const [copied, setCopied] = useState(false);

  if (!isOpen) return null;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(REPORT_DRAFT_MARKDOWN);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // clipboard may be blocked; text is still selectable below
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="course-spec-title"
    >
      <div className="flex max-h-[88vh] w-full max-w-2xl flex-col rounded-md border border-line bg-white">
        <div className="flex items-start justify-between px-6 pt-5">
          <div>
            <h2 id="course-spec-title" className="text-[17px] font-semibold text-ink">
              技术说明
            </h2>
            <p className="mt-1 text-[13px] text-ink-2">
              系统双 AI 架构、质检门限参数与课程报告参考素材。
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭"
            className="btn btn-text !h-8 !w-8 !p-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="overflow-y-auto px-6 pb-6 pt-4">
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
            <div>
              <h3 className="text-[14px] font-semibold text-ink">AI 工具一：多模态视觉大模型</h3>
              <p className="mt-1.5 text-[13px] leading-6 text-ink-2">
                先计算照度、暗区占比与锐度方差拦截低质量废片；通过质检后由视觉模型定位隐患并输出置信度。
              </p>
            </div>
            <div>
              <h3 className="text-[14px] font-semibold text-ink">AI 工具二：国标知识库 RAG + 大模型</h3>
              <p className="mt-1.5 text-[13px] leading-6 text-ink-2">
                收录 14 条核心安全标准切片，先检索召回 Top-3 规范原文，再依据条款回答问题并生成整改通知单。
              </p>
            </div>
          </div>

          <h3 className="mt-6 text-[14px] font-semibold text-ink">判定阈值</h3>
          <table className="mt-2 w-full border-collapse text-[13px]">
            <tbody>
              {PARAMS.map(([k, v, d]) => (
                <tr key={k} className="border-b border-line last:border-b-0">
                  <th className="w-16 py-2 pr-3 text-left font-medium text-ink">{k}</th>
                  <td className="num py-2 pr-3 text-ink">{v}</td>
                  <td className="py-2 text-ink-3">{d}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <div className="mt-6 flex items-center justify-between">
            <h3 className="text-[14px] font-semibold text-ink">报告草稿</h3>
            <button type="button" onClick={handleCopy} className="btn btn-outline !h-8">
              {copied ? '已复制' : '复制'}
            </button>
          </div>
          <pre className="mt-2 max-h-56 overflow-y-auto whitespace-pre-wrap rounded-[4px] bg-subtle p-4 font-sans text-[12px] leading-6 text-ink-2">
            {REPORT_DRAFT_MARKDOWN}
          </pre>
        </div>
      </div>
    </div>
  );
}
