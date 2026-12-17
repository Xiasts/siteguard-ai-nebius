import { useCallback, useEffect, useMemo, useState } from 'react';
import { INITIAL_LEDGER_RECORDS } from './data/demoScenarios';
import { AiConfig, FeedbackEntry, InspectionRecord, InspectionResult, RectificationNotice } from './types';
import { createThumbnailDataUrl, DEFAULT_AI_CONFIG } from './utils/aiClient';
import { AiConfigModal } from './components/AiConfigModal';
import { ComplianceCenterPage } from './components/ComplianceCenterPage';
import { CourseReportModal } from './components/CourseReportModal';
import { ActiveTab, Navbar } from './components/Navbar';
import { VisualInspectionPage } from './components/VisualInspectionPage';

const STORAGE_KEYS = {
  aiConfig: 'siteguard_ai_config_v2',
  ledger: 'siteguard_ledger_v2',
  feedback: 'siteguard_feedback_v1',
};

function loadInitialConfig(): AiConfig {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.aiConfig);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<AiConfig>;
      if (!parsed.apiKey?.trim()) {
        return {
          ...DEFAULT_AI_CONFIG,
          baseUrl: parsed.baseUrl || DEFAULT_AI_CONFIG.baseUrl,
        };
      }
      return { ...DEFAULT_AI_CONFIG, ...parsed };
    }
  } catch {
    // ignore storage errors
  }
  return DEFAULT_AI_CONFIG;
}

function loadInitialLedger(): InspectionRecord[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.ledger);
    if (raw) {
      const parsed = JSON.parse(raw) as InspectionRecord[];
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch {
    // ignore storage errors
  }
  return INITIAL_LEDGER_RECORDS;
}

function loadInitialFeedback(): FeedbackEntry[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.feedback);
    if (raw) {
      const parsed = JSON.parse(raw) as FeedbackEntry[];
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // ignore storage errors
  }
  return [];
}

export function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('inspect');
  const [aiConfig, setAiConfig] = useState<AiConfig>(loadInitialConfig);
  const [records, setRecords] = useState<InspectionRecord[]>(loadInitialLedger);
  const [feedbackEntries, setFeedbackEntries] = useState<FeedbackEntry[]>(loadInitialFeedback);
  const [focusFeedbackSection, setFocusFeedbackSection] = useState(false);
  const [selectedRecordId, setSelectedRecordId] = useState<string>('');
  const [latestResult, setLatestResult] = useState<InspectionResult | null>(null);
  const [configOpen, setConfigOpen] = useState(false);
  const [reportModalOpen, setReportModalOpen] = useState(false);

  const activeRecordId = selectedRecordId || records[0]?.id || '';

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.aiConfig, JSON.stringify(aiConfig));
    } catch {
      // ignore quota errors
    }
  }, [aiConfig]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.ledger, JSON.stringify(records.slice(0, 12)));
    } catch {
      // ignore quota errors
    }
  }, [records]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.feedback, JSON.stringify(feedbackEntries.slice(0, 50)));
    } catch {
      try {
        localStorage.setItem(STORAGE_KEYS.feedback, JSON.stringify(feedbackEntries.slice(0, 20)));
      } catch {
        // ignore quota errors
      }
    }
  }, [feedbackEntries]);

  const savedIds = useMemo(() => new Set(records.map((r) => r.id)), [records]);

  const handleSaveToLedger = useCallback(
    async (result: InspectionResult, navigateToCompliance: boolean) => {
      const thumbUrl = await createThumbnailDataUrl(result.imageUrl);
      setRecords((prev) => {
        const existingIdx = prev.findIndex((r) => r.id === result.id);
        const existing = existingIdx >= 0 ? prev[existingIdx] : undefined;
        const isChanged =
          existing &&
          (existing.score !== result.score ||
            existing.riskLevel !== result.riskLevel ||
            existing.summary !== result.summary ||
            existing.boxes.map((b) => b.id).join(',') !== result.boxes.map((b) => b.id).join(','));
        const nextRecord: InspectionRecord = {
          id: result.id,
          createdAt: result.timestamp,
          siteZone: result.siteZone,
          inspectorName: result.inspectorName,
          imageName: result.imageName,
          imageUrl: thumbUrl,
          score: result.score,
          riskLevel: result.riskLevel,
          verdictTitle: result.verdictTitle,
          summary: result.summary,
          engineMode: result.engineMode,
          boxes: result.boxes,
          recommendations: result.recommendations,
          notice: existing && !isChanged ? existing.notice : undefined,
        };
        if (existingIdx >= 0) {
          const updated = [...prev];
          updated[existingIdx] = nextRecord;
          return updated;
        }
        return [nextRecord, ...prev];
      });
      setSelectedRecordId(result.id);
      if (navigateToCompliance) {
        setActiveTab('compliance');
      }
    },
    []
  );

  const handleSaveNotice = useCallback((recordId: string, notice: RectificationNotice) => {
    setRecords((prev) =>
      prev.map((rec) => (rec.id === recordId ? { ...rec, notice } : rec))
    );
  }, []);

  const handleResetLedger = useCallback(() => {
    setRecords(INITIAL_LEDGER_RECORDS);
    setSelectedRecordId(INITIAL_LEDGER_RECORDS[0].id);
  }, []);

  const handleAddFeedback = useCallback(
    async (
      payload: Omit<FeedbackEntry, 'id' | 'createdAt' | 'imageThumbUrl'> & { imageUrl: string }
    ) => {
      const { imageUrl, ...rest } = payload;
      const thumbUrl = await createThumbnailDataUrl(imageUrl);
      const entry: FeedbackEntry = {
        ...rest,
        id: `fb-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        createdAt: new Date().toLocaleString('zh-CN', {
          month: '2-digit',
          day: '2-digit',
          hour: '2-digit',
          minute: '2-digit',
        }),
        imageThumbUrl: thumbUrl,
      };
      setFeedbackEntries((prev) => {
        const deduped = prev.filter((item) => {
          if (item.resultId !== entry.resultId) return true;
          if (entry.feedbackType === 'quality-gate-appeal') {
            return item.feedbackType !== 'quality-gate-appeal';
          }
          return item.targetBox?.id !== entry.targetBox?.id;
        });
        return [entry, ...deduped].slice(0, 50);
      });
      if (entry.feedbackType === 'box-misjudgment' && entry.reason === 'false_positive') {
        setRecords((prev) =>
          prev.map((rec) => (rec.id === entry.resultId ? { ...rec, notice: undefined } : rec))
        );
      }
    },
    []
  );

  const handleRemoveFeedback = useCallback(
    (feedbackId: string) => {
      const removed = feedbackEntries.find((item) => item.id === feedbackId);
      setFeedbackEntries((prev) => prev.filter((item) => item.id !== feedbackId));
      if (removed?.feedbackType === 'box-misjudgment' && removed.reason === 'false_positive') {
        setRecords((prev) =>
          prev.map((rec) => (rec.id === removed.resultId ? { ...rec, notice: undefined } : rec))
        );
      }
    },
    [feedbackEntries]
  );

  const handleClearFeedback = useCallback(() => {
    setFeedbackEntries([]);
  }, []);

  const handleOpenFeedbackLedger = useCallback(() => {
    setActiveTab('compliance');
    setFocusFeedbackSection(true);
  }, []);

  return (
    <div className="flex min-h-screen flex-col bg-page text-ink">
      <Navbar
        activeTab={activeTab}
        onChangeTab={setActiveTab}
        recordCount={records.length}
        aiConfig={aiConfig}
        onOpenConfig={() => setConfigOpen(true)}
        onOpenReportModal={() => setReportModalOpen(true)}
      />

      <main className="flex-1">
        {activeTab === 'inspect' ? (
          <VisualInspectionPage
            aiConfig={aiConfig}
            latestResult={latestResult}
            onResultChange={setLatestResult}
            onSaveToLedger={handleSaveToLedger}
            onOpenConfig={() => setConfigOpen(true)}
            savedIds={savedIds}
            feedbackEntries={feedbackEntries}
            onAddFeedback={handleAddFeedback}
            onRemoveFeedback={handleRemoveFeedback}
            onOpenFeedbackLedger={handleOpenFeedbackLedger}
          />
        ) : (
          <ComplianceCenterPage
            aiConfig={aiConfig}
            records={records}
            selectedRecordId={activeRecordId}
            onSelectRecord={setSelectedRecordId}
            onSaveNotice={handleSaveNotice}
            onResetLedger={handleResetLedger}
            feedbackEntries={feedbackEntries}
            onRemoveFeedback={handleRemoveFeedback}
            onClearFeedback={handleClearFeedback}
            focusFeedbackSection={focusFeedbackSection}
            onClearFocusFeedback={() => setFocusFeedbackSection(false)}
          />
        )}
      </main>

      <footer className="no-print border-t border-line">
        <div className="mx-auto max-w-[1280px] px-4 py-6 text-[12px] leading-5 text-ink-3 sm:px-6">
          筑盾智巡 · 工地安全 AI 巡查助手 — 辅助现场安全巡查初筛与国标规范检索，高危作业仍须安全员现场复核签认。
        </div>
      </footer>

      {configOpen && (
        <AiConfigModal
          isOpen={configOpen}
          config={aiConfig}
          onSave={setAiConfig}
          onClose={() => setConfigOpen(false)}
        />
      )}

      {reportModalOpen && (
        <CourseReportModal
          isOpen={reportModalOpen}
          onClose={() => setReportModalOpen(false)}
        />
      )}
    </div>
  );
}

export default App;
