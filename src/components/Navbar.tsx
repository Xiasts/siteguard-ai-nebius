import { BookOpen, Settings2 } from 'lucide-react';
import { AiConfig } from '../types';

export type ActiveTab = 'inspect' | 'compliance';

interface NavbarProps {
  activeTab: ActiveTab;
  onChangeTab: (tab: ActiveTab) => void;
  recordCount: number;
  aiConfig: AiConfig;
  onOpenConfig: () => void;
  onOpenReportModal: () => void;
}

export function Navbar({
  activeTab,
  onChangeTab,
  recordCount,
  aiConfig,
  onOpenConfig,
  onOpenReportModal,
}: NavbarProps) {
  const isOnline = Boolean(aiConfig.apiKey.trim());

  const tabClass = (tab: ActiveTab) =>
    `relative flex h-full items-center gap-1.5 px-2 text-[14px] transition-colors cursor-pointer focus-visible:outline-offset-[-2px] sm:px-3 ${
      activeTab === tab ? 'font-semibold text-ink' : 'text-ink-2 hover:text-ink'
    }`;

  return (
    <header className="no-print sticky top-0 z-40 border-b border-line bg-white">
      <div className="mx-auto flex h-14 max-w-[1280px] items-center gap-3 px-4 sm:gap-6 sm:px-6">
        <div className="flex shrink-0 items-center gap-2">
          <span
            aria-hidden="true"
            className="flex h-7 w-7 items-center justify-center rounded-[4px] bg-accent text-[14px] font-bold text-ink"
          >
            筑
          </span>
          <span className="hidden text-[15px] font-semibold text-ink sm:inline">筑盾智巡</span>
        </div>

        <nav aria-label="主功能导航" className="flex h-full items-stretch">
          <button type="button" onClick={() => onChangeTab('inspect')} className={tabClass('inspect')}>
            影像巡检
            {activeTab === 'inspect' && (
              <span className="absolute inset-x-2 bottom-0 h-[3px] bg-accent sm:inset-x-3" />
            )}
          </button>
          <button
            type="button"
            onClick={() => onChangeTab('compliance')}
            className={tabClass('compliance')}
          >
            规范与整改
            <span className="num text-[12px] font-normal text-ink-3">{recordCount}</span>
            {activeTab === 'compliance' && (
              <span className="absolute inset-x-2 bottom-0 h-[3px] bg-accent sm:inset-x-3" />
            )}
          </button>
        </nav>

        <div className="ml-auto flex items-center gap-1">
          {isOnline && (
            <span className="mr-2 hidden items-center gap-1.5 text-[12px] text-ink-3 md:flex">
              <span className="h-1.5 w-1.5 rounded-full bg-safe" />
              {aiConfig.visionModel}
            </span>
          )}
          <button
            type="button"
            aria-label="技术说明"
            onClick={onOpenReportModal}
            className="btn btn-text"
          >
            <BookOpen className="h-4 w-4 sm:hidden" />
            <span className="hidden sm:inline">技术说明</span>
          </button>
          <button
            type="button"
            aria-label="模型设置"
            onClick={onOpenConfig}
            className="btn btn-outline !h-8 !px-2.5 sm:!px-3"
          >
            <Settings2 className="h-4 w-4" />
            <span className="hidden sm:inline">模型设置</span>
          </button>
        </div>
      </div>
    </header>
  );
}
