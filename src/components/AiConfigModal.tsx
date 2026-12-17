import { useState } from 'react';
import { Loader2, X } from 'lucide-react';
import { AiConfig } from '../types';
import { DEFAULT_AI_CONFIG, NEBIUS_TOKEN_FACTORY, testAiConnection } from '../utils/aiClient';

interface AiConfigModalProps {
  isOpen: boolean;
  config: AiConfig;
  onSave: (next: AiConfig) => void;
  onClose: () => void;
}

const PRESETS = [
  {
    name: 'Nebius Token Factory',
    hint: 'Kimi-K2.6 / Qwen3-235B',
    provider: NEBIUS_TOKEN_FACTORY.provider,
    baseUrl: NEBIUS_TOKEN_FACTORY.baseUrl,
    visionModel: NEBIUS_TOKEN_FACTORY.visionModel,
    textModel: NEBIUS_TOKEN_FACTORY.textModel,
  },
  {
    name: '智谱 BigModel',
    provider: 'bigmodel' as const,
    hint: 'glm-4.6v / glm-4.5-air',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    visionModel: 'glm-4.6v',
    textModel: 'glm-4.5-air',
  },
  {
    name: '阿里云百炼',
    provider: 'custom' as const,
    hint: 'qwen-vl-plus / qwen-plus',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    visionModel: 'qwen-vl-plus',
    textModel: 'qwen-plus',
  },
  {
    name: 'OpenAI 兼容',
    provider: 'custom' as const,
    hint: 'gpt-4o-mini',
    baseUrl: 'https://api.openai.com/v1',
    visionModel: 'gpt-4o-mini',
    textModel: 'gpt-4o-mini',
  },
];

export function AiConfigModal({ isOpen, config, onSave, onClose }: AiConfigModalProps) {
  const [draft, setDraft] = useState<AiConfig>(config);
  const [testing, setTesting] = useState(false);
  const [testFeedback, setTestFeedback] = useState<{ ok: boolean; message: string } | null>(null);

  if (!isOpen) return null;

  const handleTest = async () => {
    setTesting(true);
    setTestFeedback(null);
    setTestFeedback(await testAiConnection(draft));
    setTesting(false);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSave(draft);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ai-config-title"
    >
      <div className="w-full max-w-lg rounded-md border border-line bg-white">
        <div className="flex items-start justify-between px-6 pt-5">
          <div>
            <h2 id="ai-config-title" className="text-[17px] font-semibold text-ink">
              模型配置
            </h2>
            <p className="mt-1 text-[13px] leading-5 text-ink-2">
              配置 OpenAI 兼容接口与密钥后，将调用视觉及文本大模型执行实时分析与规范问答。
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

        <form onSubmit={handleSubmit} className="px-6 pb-5 pt-4">
          <fieldset>
            <legend className="mb-2 text-[12px] text-ink-3">服务商</legend>
            <div className="divide-y divide-line rounded-[4px] border border-line">
              {PRESETS.map((preset) => {
                const active = draft.baseUrl === preset.baseUrl;
                return (
                  <label
                    key={preset.name}
                    className={`flex cursor-pointer items-center gap-3 px-3 py-2.5 text-[14px] ${
                      active ? 'bg-subtle' : 'hover:bg-subtle/60'
                    }`}
                  >
                    <input
                      type="radio"
                      name="preset"
                      checked={active}
                      onChange={() => {
                        setDraft((p) => ({
                          ...p,
                          provider: preset.provider,
                          baseUrl: preset.baseUrl,
                          visionModel: preset.visionModel,
                          textModel: preset.textModel,
                        }));
                        setTestFeedback(null);
                      }}
                      className="accent-ink"
                    />
                    <span className="font-medium text-ink">{preset.name}</span>
                    <span className="ml-auto text-[12px] text-ink-3">{preset.hint}</span>
                  </label>
                );
              })}
            </div>
          </fieldset>

          <div className="mt-4 space-y-3">
            <label className="block">
              <span className="mb-1 block text-[12px] text-ink-3">接口地址</span>
              <input
                type="url"
                required
                value={draft.baseUrl}
                onChange={(e) => setDraft((p) => ({ ...p, baseUrl: e.target.value }))}
                placeholder={DEFAULT_AI_CONFIG.baseUrl}
                className="field w-full"
              />
            </label>

            <label className="block">
              <span className="mb-1 block text-[12px] text-ink-3">API Key（仅保存在当前浏览器）</span>
              <input
                type="password"
                value={draft.apiKey}
                onChange={(e) => setDraft((p) => ({ ...p, apiKey: e.target.value }))}
                placeholder="输入服务商 API Key"
                className="field w-full"
              />
            </label>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="mb-1 block text-[12px] text-ink-3">视觉模型（影像巡检）</span>
                <input
                  type="text"
                  required
                  value={draft.visionModel}
                  onChange={(e) => setDraft((p) => ({ ...p, visionModel: e.target.value }))}
                  className="field w-full"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-[12px] text-ink-3">文本模型（规范问答）</span>
                <input
                  type="text"
                  required
                  value={draft.textModel}
                  onChange={(e) => setDraft((p) => ({ ...p, textModel: e.target.value }))}
                  className="field w-full"
                />
              </label>
            </div>

            <p className="text-[12px] leading-5 text-ink-3">
              说明：智谱（/api/bigmodel）与 Nebius Token Factory（/api/nebius）均已配置同源转发以规避浏览器跨域；Nebius 密钥在 tokenfactory.nebius.com 申请，模型名可在上方自由修改。若部署至无转发能力的纯静态托管，可改用支持跨域的兼容网关。
            </p>
          </div>

          {testFeedback && (
            <p
              className={`mt-3 text-[13px] leading-5 ${
                testFeedback.ok ? 'text-safe' : 'text-danger'
              }`}
            >
              {testFeedback.message}
            </p>
          )}

          <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-4">
            <button
              type="button"
              onClick={handleTest}
              disabled={testing || !draft.apiKey.trim()}
              className="btn btn-text"
            >
              {testing && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              测试连接
            </button>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  const cleared = { ...draft, apiKey: '' };
                  onSave(cleared);
                  onClose();
                }}
                className="btn btn-outline"
              >
                清空密钥
              </button>
              <button type="submit" className="btn btn-primary">
                保存
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
