import { useEffect, useMemo, useState } from 'react';
import { Download, Loader2, RotateCcw, Trash2 } from 'lucide-react';
import {
  AiConfig,
  ChatMessage,
  FeedbackEntry,
  InspectionRecord,
  MisjudgmentReason,
  RectificationNotice,
} from '../types';
import { runRagComplianceAnswer, runRectificationDraft } from '../utils/aiClient';
import { applyFalsePositiveFilter } from '../utils/feedbackFilter';
import { getCategoryLabel, getRiskTokens, shortLabel } from '../utils/riskStyles';

interface ComplianceCenterPageProps {
  aiConfig: AiConfig;
  records: InspectionRecord[];
  selectedRecordId: string;
  onSelectRecord: (id: string) => void;
  onSaveNotice: (recordId: string, notice: RectificationNotice) => void;
  onResetLedger: () => void;
  feedbackEntries: FeedbackEntry[];
  onRemoveFeedback: (feedbackId: string) => void;
  onClearFeedback: () => void;
  focusFeedbackSection: boolean;
  onClearFocusFeedback: () => void;
}

const FEEDBACK_REASON_LABELS: Record<MisjudgmentReason, string> = {
  false_positive: '无此隐患(误报)',
  wrong_box: '框位偏差',
  wrong_severity: '定级不准',
  quality_overblock: '质检误拦',
  other: '其他误判',
};

const PRESET_QUESTIONS = [
  '未戴安全帽如何处理与整改？',
  '临边防护栏杆高度及挡脚板标准？',
  '施工现场电缆拖地违反哪条规范？',
  '暗光或模糊照片为何拦截拒判？',
];

const nowTime = () =>
  new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });

export function ComplianceCenterPage({
  aiConfig,
  records,
  selectedRecordId,
  onSelectRecord,
  onSaveNotice,
  onResetLedger,
  feedbackEntries,
  onRemoveFeedback,
  onClearFeedback,
  focusFeedbackSection,
  onClearFocusFeedback,
}: ComplianceCenterPageProps) {
  const dismissedIdsByResult = useMemo(() => {
    const map = new Map<string, Set<string>>();
    for (const item of feedbackEntries) {
      if (
        item.feedbackType === 'box-misjudgment' &&
        item.reason === 'false_positive' &&
        item.targetBox?.id
      ) {
        let set = map.get(item.resultId);
        if (!set) {
          set = new Set<string>();
          map.set(item.resultId, set);
        }
        set.add(item.targetBox.id);
      }
    }
    return map;
  }, [feedbackEntries]);

  const effectiveRecords = useMemo(
    () =>
      records.map((rec) => {
        const dismissedIds = dismissedIdsByResult.get(rec.id);
        return dismissedIds?.size ? applyFalsePositiveFilter(rec, dismissedIds) : rec;
      }),
    [dismissedIdsByResult, records]
  );

  const selectedRecord = useMemo(
    () => effectiveRecords.find((r) => r.id === selectedRecordId) || effectiveRecords[0],
    [effectiveRecords, selectedRecordId]
  );

  const [responsibleTeam, setResponsibleTeam] = useState('主体结构施工一班');
  const [deadline, setDeadline] = useState('当日 18:00 前整改完毕并拍照复查');
  const [drafting, setDrafting] = useState(false);
  const [noticeHint, setNoticeHint] = useState<string | null>(null);
  const [copiedNotice, setCopiedNotice] = useState(false);

  const [questionInput, setQuestionInput] = useState('');
  const [asking, setAsking] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);

  useEffect(() => {
    if (!focusFeedbackSection) return;
    const el = document.getElementById('feedback-ledger');
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    onClearFocusFeedback();
  }, [focusFeedbackSection, onClearFocusFeedback]);

  const feedbackStats = useMemo(() => {
    let boxCount = 0;
    let appealCount = 0;
    for (const item of feedbackEntries) {
      if (item.feedbackType === 'quality-gate-appeal') appealCount++;
      else boxCount++;
    }
    return { total: feedbackEntries.length, boxCount, appealCount };
  }, [feedbackEntries]);

  const handleExportFeedbackJsonl = () => {
    if (feedbackEntries.length === 0) return;
    const lines = feedbackEntries.map((item) =>
      JSON.stringify({
        id: item.id,
        createdAt: item.createdAt,
        feedbackType: item.feedbackType,
        reason: item.reason,
        note: item.note,
        siteZone: item.siteZone,
        inspectorName: item.inspectorName,
        imageName: item.imageName,
        modelLabel: item.modelLabel,
        originalScore: item.originalScore,
        originalRiskLevel: item.originalRiskLevel,
        targetBox: item.targetBox,
        qualityMetrics: item.qualityMetrics,
        rawBoxesCount: item.rawBoxesCount,
      })
    );
    const blob = new Blob([lines.join('\n') + '\n'], {
      type: 'application/x-ndjson;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'siteguard-feedback-dataset.jsonl';
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleExportFeedbackJson = () => {
    if (feedbackEntries.length === 0) return;
    const blob = new Blob([JSON.stringify(feedbackEntries, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'siteguard-feedback-full.json';
    link.click();
    URL.revokeObjectURL(url);
  };

  const stats = useMemo(() => {
    const total = effectiveRecords.length;
    const avg = total ? Math.round(effectiveRecords.reduce((s, r) => s + r.score, 0) / total) : 0;
    const pending = effectiveRecords.filter(
      (r) => r.riskLevel === 'danger' || r.riskLevel === 'warn'
    ).length;
    const counts: Record<string, number> = { ppe: 0, edge: 0, electric: 0, material: 0, quality: 0 };
    effectiveRecords.forEach((r) =>
      r.boxes.forEach((b) => {
        if (b.severity !== 'safe') counts[b.category] = (counts[b.category] || 0) + 1;
      })
    );
    const categories = Object.entries(counts).map(([key, count]) => ({
      key,
      label: getCategoryLabel(key),
      count,
    }));
    const max = Math.max(1, ...categories.map((c) => c.count));
    return { total, avg, pending, categories, max };
  }, [effectiveRecords]);

  const latestRetrieved = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      const m = messages[i];
      if (m.role === 'assistant' && m.retrieved?.length) return m.retrieved;
    }
    return [];
  }, [messages]);

  const handleDraftNotice = async () => {
    if (!selectedRecord) return;
    setDrafting(true);
    setNoticeHint(null);
    try {
      const { fallbackReason, ...notice } = await runRectificationDraft({
        record: selectedRecord,
        responsibleTeam,
        deadline,
        config: aiConfig,
      });
      if (fallbackReason) setNoticeHint(fallbackReason);
      onSaveNotice(selectedRecord.id, notice);
    } finally {
      setDrafting(false);
    }
  };

  const handleCopyNotice = async () => {
    const n = selectedRecord?.notice;
    if (!n) return;
    try {
      const text = [
        `安全隐患整改通知单`,
        `编号：${n.noticeNo}　签发日期：${n.issuedAt}`,
        `检查部位：${n.siteZone}`,
        `责任班组：${n.responsibleTeam}`,
        `整改时限：${n.deadline}`,
        ``,
        `一、隐患情况`,
        n.hazardSummary,
        ``,
        `二、违反的规范条文`,
        ...n.violatedStandards.map((s, i) => `${i + 1}. ${s}`),
        ``,
        `三、整改要求`,
        ...n.actions.map((a, i) => `${i + 1}. ${a}`),
        ``,
        `四、复查销项`,
        n.acceptanceCriteria,
      ].join('\n');
      await navigator.clipboard.writeText(text);
      setCopiedNotice(true);
      setTimeout(() => setCopiedNotice(false), 2000);
    } catch {
      setNoticeHint('浏览器不允许写入剪贴板，可以改用“打印 / 存为 PDF”');
    }
  };

  const handleAsk = async (preset?: string) => {
    const question = (preset ?? questionInput).trim();
    if (!question || asking) return;
    setMessages((prev) => [
      ...prev,
      { id: `u-${Date.now()}`, role: 'user', content: question, timestamp: nowTime() },
    ]);
    if (!preset) setQuestionInput('');
    setAsking(true);
    try {
      const res = await runRagComplianceAnswer({ question, config: aiConfig });
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          content: res.answer,
          timestamp: nowTime(),
          retrieved: res.retrieved,
          engineUsed: res.engineUsed,
        },
      ]);
    } finally {
      setAsking(false);
    }
  };

  const notice = selectedRecord?.notice;
  const noticeRisk = notice ? getRiskTokens(notice.riskLevel) : null;

  return (
    <div className="mx-auto max-w-[1280px] px-4 pb-16 pt-8 sm:px-6">
      <header className="no-print mb-6 flex flex-wrap items-end justify-between gap-4">
        <div className="max-w-2xl">
          <h1 className="text-[26px] font-semibold tracking-tight text-ink">安全规范问答与整改中心</h1>
          <p className="mt-1.5 text-[14px] leading-6 text-ink-2">
            承接巡检台归档记录，依据《JGJ 59-2011》《JGJ 80-2016》《JGJ/T 46-2024》起草整改通知单，并支持国标条文检索问答。
          </p>
        </div>
        <button type="button" onClick={onResetLedger} className="btn btn-text">
          <RotateCcw className="h-3.5 w-3.5" />
          重置台账
        </button>
      </header>

      <section className="print-block grid grid-cols-1 gap-8 lg:grid-cols-[340px_minmax(0,1fr)] lg:gap-10">
        {/* ---------- Ledger ---------- */}
        <div className="no-print min-w-0">
          <div className="flex items-baseline justify-between">
            <h2 className="text-[15px] font-semibold text-ink">巡检台账</h2>
            <span className="num text-[12px] text-ink-3">
              {stats.total} 条 · 待整改 {stats.pending} · 均分 {stats.avg}
            </span>
          </div>
          <ul className="mt-3 divide-y divide-line border-y border-line">
            {effectiveRecords.map((rec) => {
              const t = getRiskTokens(rec.riskLevel);
              const active = rec.id === selectedRecord?.id;
              return (
                <li key={rec.id}>
                  <button
                    type="button"
                    onClick={() => onSelectRecord(rec.id)}
                    aria-current={active ? 'true' : undefined}
                    className={`flex w-full items-center gap-3 px-2 py-3 text-left transition-colors cursor-pointer ${
                      active ? 'bg-subtle' : 'hover:bg-subtle/60'
                    }`}
                  >
                    <img
                      src={rec.imageUrl}
                      alt=""
                      className="h-11 w-16 shrink-0 rounded-[3px] object-cover"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[13px] font-medium text-ink">{rec.siteZone}</div>
                      <div className="mt-0.5 truncate text-[12px]">
                        <span style={{ color: t.textHex }}>{rec.verdictTitle}</span>
                        {rec.notice && <span className="text-ink-3"> · 已出通知单</span>}
                      </div>
                      <div className="mt-0.5 truncate text-[12px] text-ink-3">
                        {rec.createdAt} · {rec.inspectorName}
                      </div>
                    </div>
                    <span className="num shrink-0 text-[18px] font-semibold text-ink">{rec.score}</span>
                  </button>
                </li>
              );
            })}
          </ul>

          <h3 className="mt-6 text-[13px] font-semibold text-ink">问题类别</h3>
          <div className="mt-2.5 space-y-2">
            {stats.categories.map((c) => (
              <div key={c.key} className="grid grid-cols-[64px_minmax(0,1fr)_20px] items-center gap-2 text-[12px]">
                <span className="text-ink-2">{c.label}</span>
                <div className="h-1.5 rounded-full bg-line">
                  <div
                    className="h-1.5 rounded-full bg-ink"
                    style={{ width: `${(c.count / stats.max) * 100}%` }}
                  />
                </div>
                <span className="num text-right text-ink">{c.count}</span>
              </div>
            ))}
          </div>
        </div>

        {/* ---------- Notice ---------- */}
        <div className="print-only-full min-w-0">
          <div className="no-print flex flex-wrap items-end gap-3">
            <label className="block min-w-[150px] flex-1">
              <span className="mb-1 block text-[12px] text-ink-3">责任班组</span>
              <input
                type="text"
                value={responsibleTeam}
                onChange={(e) => setResponsibleTeam(e.target.value)}
                className="field w-full"
              />
            </label>
            <label className="block min-w-[200px] flex-[1.5]">
              <span className="mb-1 block text-[12px] text-ink-3">整改时限</span>
              <input
                type="text"
                value={deadline}
                onChange={(e) => setDeadline(e.target.value)}
                className="field w-full"
              />
            </label>
            <button
              type="button"
              disabled={drafting || !selectedRecord}
              onClick={() => void handleDraftNotice()}
              className="btn btn-primary"
            >
              {drafting && <Loader2 className="h-4 w-4 animate-spin" />}
              {notice ? '重新生成' : '生成整改通知单'}
            </button>
          </div>
          {noticeHint && <p className="no-print mt-2 text-[12px] text-warn">{noticeHint}</p>}

          <div className="mt-4">
            {notice && noticeRisk ? (
              <>
                <article className="rounded-md border border-line bg-white px-6 py-8 sm:px-12 sm:py-10">
                  <h3 className="text-center text-[20px] font-semibold tracking-[0.25em] text-ink">
                    安全隐患整改通知单
                  </h3>
                  <div className="num mt-2 flex flex-wrap justify-center gap-x-5 gap-y-1 text-[12px] text-ink-3">
                    <span>编号 {notice.noticeNo}</span>
                    <span>签发 {notice.issuedAt}</span>
                    <span>{notice.engineUsed === 'text-llm' ? '大模型智能起草' : '依据国标规范生成'}</span>
                  </div>

                  <table className="mt-7 w-full border-collapse text-[13px]">
                    <tbody>
                      {[
                        ['检查部位', notice.siteZone, undefined],
                        ['责任班组', notice.responsibleTeam, undefined],
                        ['风险等级', noticeRisk.label, noticeRisk.textHex],
                        ['整改时限', notice.deadline, '#c62828'],
                      ].map(([k, v, color]) => (
                        <tr key={k}>
                          <th className="w-24 border border-line bg-subtle px-3 py-2 text-left font-medium text-ink-2">
                            {k}
                          </th>
                          <td
                            className="border border-line px-3 py-2 text-ink"
                            style={color ? { color, fontWeight: 600 } : undefined}
                          >
                            {v}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>

                  <div className="mt-7 space-y-6 text-[14px] leading-7 text-ink-2">
                    <section>
                      <h4 className="font-semibold text-ink">一、隐患情况</h4>
                      <p className="mt-1">{notice.hazardSummary}</p>
                    </section>
                    <section>
                      <h4 className="font-semibold text-ink">二、违反的规范条文</h4>
                      <ol className="mt-1 list-decimal pl-5 marker:text-ink-3">
                        {notice.violatedStandards.map((s, i) => (
                          <li key={i}>{s}</li>
                        ))}
                      </ol>
                    </section>
                    <section>
                      <h4 className="font-semibold text-ink">三、整改要求</h4>
                      <ol className="mt-1 list-decimal pl-5 marker:text-ink-3">
                        {notice.actions.map((a, i) => (
                          <li key={i}>{a}</li>
                        ))}
                      </ol>
                    </section>
                    <section>
                      <h4 className="font-semibold text-ink">四、复查销项</h4>
                      <p className="mt-1">{notice.acceptanceCriteria}</p>
                    </section>
                  </div>

                  <div className="mt-10 grid grid-cols-2 gap-8 text-[13px] text-ink-2">
                    <div className="flex items-end gap-2">
                      签发人
                      <span className="mb-1 flex-1 border-b border-line-strong" />
                    </div>
                    <div className="flex items-end gap-2">
                      接收人
                      <span className="mb-1 flex-1 border-b border-line-strong" />
                    </div>
                  </div>
                </article>
                <div className="no-print mt-3 flex flex-wrap gap-2">
                  <button type="button" onClick={() => window.print()} className="btn btn-outline">
                    打印 / 存为 PDF
                  </button>
                  <button type="button" onClick={() => void handleCopyNotice()} className="btn btn-text">
                    {copiedNotice ? '已复制' : '复制文本'}
                  </button>
                </div>
              </>
            ) : (
              <div className="flex min-h-[340px] flex-col items-center justify-center rounded-md border border-dashed border-line-strong px-6 text-center">
                <p className="text-[15px] font-medium text-ink">待生成整改通知单</p>
                <p className="mt-1.5 max-w-sm text-[13px] leading-6 text-ink-3">
                  点击上方「生成整改通知单」，自动结合「{selectedRecord?.siteZone}」隐患明细与国标条文生成标准化文书。
                </p>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* ---------- Q&A ---------- */}
      <section className="no-print mt-14 border-t border-line pt-8">
        <h2 className="text-[20px] font-semibold text-ink">安全规范知识库问答</h2>
        <p className="mt-1 text-[13px] leading-6 text-ink-2">
          基于施工安全国标知识库（RAG）检索召回原条款，再结合
          {aiConfig.apiKey.trim() ? ` ${aiConfig.textModel} ` : '规范条文'}
          生成依规处置解答，右侧同步展示命中条文及匹配度。
        </p>

        <div className="mt-6 grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_360px] lg:gap-10">
          <div className="min-w-0">
            <div className="max-h-[520px] space-y-6 overflow-y-auto pr-1">
              {messages.length === 0 && !asking && (
                <p className="text-[14px] text-ink-3">
                  请输入施工安全规范问题，或点击下方常见咨询问题快速检索。
                </p>
              )}
              {messages.map((m) =>
                m.role === 'user' ? (
                  <div key={m.id}>
                    <div className="num text-[12px] text-ink-3">问 · {m.timestamp}</div>
                    <p className="mt-1 text-[15px] font-medium text-ink">{m.content}</p>
                  </div>
                ) : (
                  <div key={m.id} className="border-l-2 border-line pl-4">
                    <div className="num text-[12px] text-ink-3">
                      答 · {m.engineUsed === 'text-llm' ? aiConfig.textModel : '国标条文检索'} · {m.timestamp}
                    </div>
                    <div className="mt-1 whitespace-pre-wrap text-[14px] leading-7 text-ink-2">
                      {m.content}
                    </div>
                  </div>
                )
              )}
              {asking && (
                <p className="flex items-center gap-2 text-[13px] text-ink-3">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  正在检索条文…
                </p>
              )}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleAsk();
              }}
              className="mt-5 flex gap-2"
            >
              <input
                type="text"
                value={questionInput}
                onChange={(e) => setQuestionInput(e.target.value)}
                placeholder="输入问题，例如：脚手架扫地杆怎么设置？"
                className="field !h-10 flex-1"
              />
              <button
                type="submit"
                disabled={asking || !questionInput.trim()}
                className="btn btn-primary !h-10"
              >
                提问
              </button>
            </form>
            <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-[13px]">
              <span className="text-ink-3">常见咨询：</span>
              {PRESET_QUESTIONS.map((q) => (
                <button
                  key={q}
                  type="button"
                  disabled={asking}
                  onClick={() => void handleAsk(q)}
                  className="text-ink-2 underline decoration-line-strong underline-offset-4 hover:text-ink hover:decoration-ink cursor-pointer disabled:opacity-50"
                >
                  {q}
                </button>
              ))}
            </div>
          </div>

          <aside className="min-w-0">
            <h3 className="text-[14px] font-semibold text-ink">检索到的条文</h3>
            {latestRetrieved.length === 0 ? (
              <p className="mt-2 text-[13px] text-ink-3">发起提问后，右侧将展示检索命中的国家标准原条款。</p>
            ) : (
              <ol className="mt-3 space-y-3">
                {latestRetrieved.map((hit) => (
                  <li key={hit.chunk.id} className="rounded-md border border-line bg-white p-3.5">
                    <div className="flex items-baseline justify-between gap-2 text-[12px]">
                      <span className="font-semibold text-ink">{hit.chunk.code}</span>
                      <span className="num shrink-0 text-ink-3">相关度 {Math.round(hit.score * 100)}%</span>
                    </div>
                    <div className="mt-1 text-[13px] font-medium text-ink">{hit.chunk.title}</div>
                    <p className="mt-1 line-clamp-4 text-[12px] leading-5 text-ink-2">{hit.chunk.content}</p>
                    <p className="mt-1.5 text-[12px] text-ink-3">{hit.chunk.standardName}</p>
                  </li>
                ))}
              </ol>
            )}
          </aside>
        </div>
      </section>

      {/* ---------- Feedback Dataset Ledger ---------- */}
      <section id="feedback-ledger" className="no-print mt-14 border-t border-line pt-8">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="text-[20px] font-semibold text-ink">误报反馈与纠偏样本库</h2>
            <p className="mt-1 text-[13px] leading-6 text-ink-2">
              安全员在巡检页标记的误判框与质检误拦记录沉淀于此，可直接导出标准化 JSONL / JSON 样本集用于提示词负样本规则沉淀或微调评测。
            </p>
            <p className="num mt-1 text-[12px] text-ink-3">
              共 {feedbackStats.total} 条 · 检测框误判 {feedbackStats.boxCount} · 质检误拦{' '}
              {feedbackStats.appealCount}
            </p>
          </div>
          {feedbackEntries.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleExportFeedbackJsonl}
                className="btn btn-outline !h-9 text-[13px]"
              >
                <Download className="h-3.5 w-3.5" />
                导出 JSONL 样本集
              </button>
              <button
                type="button"
                onClick={handleExportFeedbackJson}
                className="btn btn-outline !h-9 text-[13px]"
              >
                <Download className="h-3.5 w-3.5" />
                导出完整 JSON
              </button>
              <button
                type="button"
                onClick={onClearFeedback}
                className="btn btn-text !h-9 text-[13px]"
              >
                <Trash2 className="h-3.5 w-3.5" />
                清空记录
              </button>
            </div>
          )}
        </div>

        {feedbackEntries.length === 0 ? (
          <div className="mt-5 rounded-md border border-dashed border-line-strong px-6 py-10 text-center">
            <p className="text-[14px] font-medium text-ink">暂无误报反馈样本</p>
            <p className="mt-1 text-[13px] text-ink-3">
              在「影像巡检」右侧隐患列表点击「标记误判」，或在暗光误拦时点击「标记质检误拦」，即可记录到本机纠偏样本库。
            </p>
          </div>
        ) : (
          <ul className="mt-5 divide-y divide-line border-y border-line">
            {feedbackEntries.map((item) => (
              <li key={item.id} className="flex flex-wrap items-start gap-4 py-3.5 sm:flex-nowrap">
                {item.imageThumbUrl && (
                  <img
                    src={item.imageThumbUrl}
                    alt={item.imageName}
                    className="h-14 w-20 shrink-0 rounded-[3px] border border-line object-cover"
                  />
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2 text-[12px]">
                    <span className="rounded-[2px] bg-subtle px-1.5 py-0.5 font-medium text-ink">
                      {FEEDBACK_REASON_LABELS[item.reason]}
                    </span>
                    <span className="font-medium text-ink">
                      {item.feedbackType === 'quality-gate-appeal'
                        ? '前置质检门控误拦申诉'
                        : shortLabel(item.targetBox?.label || '检测框误判')}
                    </span>
                    <span className="num text-ink-3">
                      原评分 {item.originalScore} · {item.modelLabel}
                    </span>
                  </div>
                  <p className="mt-1 text-[12px] text-ink-2">
                    部位：{item.siteZone} · 巡查人：{item.inspectorName} · 文件：{item.imageName}
                  </p>
                  {item.qualityMetrics && item.feedbackType === 'quality-gate-appeal' && (
                    <p className="num mt-1 text-[12px] text-ink-3">
                      质检读数：亮度 {item.qualityMetrics.meanLuminance} · 暗区{' '}
                      {(item.qualityMetrics.darkRatio * 100).toFixed(1)}% · 锐度{' '}
                      {item.qualityMetrics.sharpnessVariance}
                      {item.qualityMetrics.insufficientReason
                        ? `（${item.qualityMetrics.insufficientReason}）`
                        : ''}
                    </p>
                  )}
                  {item.note && (
                    <p className="mt-1 text-[12px] text-ink">安全员备注：{item.note}</p>
                  )}
                  <p className="num mt-1 text-[11px] text-ink-3">{item.createdAt}</p>
                </div>
                <button
                  type="button"
                  onClick={() => onRemoveFeedback(item.id)}
                  className="btn btn-text shrink-0 text-[12px]"
                >
                  删除
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
