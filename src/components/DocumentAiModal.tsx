import { useEffect, useState } from 'react';
import type { AiConfig, BoardItem, DocumentAiResult, ProjectAttachment } from '../types/board';
import {
  extractPdfPagesAsText,
  imageBlobToDataUrl,
  inspectPdfBlob,
  renderPdfPagesAsImages,
  type PdfInspection
} from '../services/pdfReader';
import { parseDocumentWithAi } from '../services/aiService';

export interface ApplyDocumentOptions {
  applyContractInfo: boolean;
  applyNodes: boolean;
  nodeStrategy: 'append' | 'replace';
  applyDeliverablesAndNotes: boolean;
}

interface DocumentAiModalProps {
  attachment: ProjectAttachment;
  fileBlob: Blob;
  board: BoardItem;
  aiConfig: AiConfig;
  onApply: (result: DocumentAiResult, options: ApplyDocumentOptions) => void;
  onOpenSettings: () => void;
  onClose: () => void;
}

export function DocumentAiModal({
  attachment,
  fileBlob,
  board,
  aiConfig,
  onApply,
  onOpenSettings,
  onClose
}: DocumentAiModalProps) {
  const isPdf =
    attachment.mimeType === 'application/pdf' || attachment.name.toLowerCase().endsWith('.pdf');

  const [inspecting, setInspecting] = useState(isPdf);
  const [inspection, setInspection] = useState<PdfInspection | null>(null);
  const [selectedPages, setSelectedPages] = useState<number[]>([]);
  const [readMode, setReadMode] = useState<'text' | 'vision'>(isPdf ? 'text' : 'vision');
  const [imagePreviewUrl, setImagePreviewUrl] = useState<string | null>(null);

  const [parsing, setParsing] = useState(false);
  const [progressText, setProgressText] = useState('');
  const [error, setError] = useState('');
  const [result, setResult] = useState<DocumentAiResult | null>(null);

  const [applyContractInfo, setApplyContractInfo] = useState(true);
  const [applyNodes, setApplyNodes] = useState(true);
  const [nodeStrategy, setNodeStrategy] = useState<'append' | 'replace'>(
    board.nodes.some((n) => n.name.trim()) ? 'append' : 'replace'
  );
  const [applyDeliverablesAndNotes, setApplyDeliverablesAndNotes] = useState(true);

  useEffect(() => {
    let cancelled = false;
    if (isPdf) {
      setInspecting(true);
      inspectPdfBlob(fileBlob)
        .then((info) => {
          if (cancelled) return;
          setInspection(info);
          setReadMode(info.isScanned ? 'vision' : 'text');
          const defaultCount = Math.min(info.pageCount, info.isScanned ? 5 : 10);
          setSelectedPages(Array.from({ length: defaultCount }, (_, i) => i + 1));
        })
        .catch((err) => {
          if (cancelled) return;
          setError(err instanceof Error ? err.message : 'PDF 读取失败');
        })
        .finally(() => {
          if (!cancelled) setInspecting(false);
        });
    } else {
      const url = URL.createObjectURL(fileBlob);
      setImagePreviewUrl(url);
      return () => URL.revokeObjectURL(url);
    }
    return () => {
      cancelled = true;
    };
  }, [fileBlob, isPdf]);

  const togglePage = (p: number) => {
    setSelectedPages((prev) =>
      prev.includes(p) ? prev.filter((x) => x !== p) : [...prev, p].sort((a, b) => a - b)
    );
  };

  const looksTextOnlyModel =
    readMode === 'vision' && /deepseek-chat|deepseek-reasoner/i.test(aiConfig.model);

  const handleStartParse = async () => {
    if (!aiConfig.apiKey.trim()) {
      setError('请先在「同步与设置」里填写 AI API Key');
      return;
    }
    if (isPdf && selectedPages.length === 0) {
      setError('请至少选择 1 页给 AI 阅读');
      return;
    }

    setError('');
    setParsing(true);
    try {
      if (isPdf) {
        if (readMode === 'text') {
          setProgressText(`正在提取第 ${selectedPages.join('、')} 页文字…`);
          const text = await extractPdfPagesAsText(fileBlob, selectedPages);
          setProgressText('AI 正在梳理合同条款与进度节点…');
          const parsed = await parseDocumentWithAi(
            aiConfig,
            { mode: 'text', fileName: attachment.name, text },
            board
          );
          setResult(parsed);
        } else {
          setProgressText(`正在将所选 ${selectedPages.length} 页扫描件渲染为高清图…`);
          const images = await renderPdfPagesAsImages(fileBlob, selectedPages);
          setProgressText('AI 视觉模型正在识图并总结条款与节点…');
          const parsed = await parseDocumentWithAi(
            aiConfig,
            { mode: 'vision', fileName: attachment.name, images },
            board
          );
          setResult(parsed);
        }
      } else {
        setProgressText('正在读取图片并交给 AI 识别…');
        const dataUrl = await imageBlobToDataUrl(fileBlob);
        const parsed = await parseDocumentWithAi(
          aiConfig,
          { mode: 'vision', fileName: attachment.name, images: [{ pageNumber: 1, dataUrl }] },
          board
        );
        setResult(parsed);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'AI 识别失败');
    } finally {
      setParsing(false);
      setProgressText('');
    }
  };

  const handleConfirmApply = () => {
    if (!result) return;
    onApply(result, {
      applyContractInfo,
      applyNodes,
      nodeStrategy,
      applyDeliverablesAndNotes
    });
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card modal-wide" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <span>AI 读文件 · {attachment.name}</span>
          <button type="button" className="icon-btn" onClick={onClose}>
            ×
          </button>
        </div>

        <div className="modal-body">
          {!result ? (
            <>
              {inspecting ? (
                <div className="settings-desc" style={{ padding: '24px 0', textAlign: 'center' }}>
                  正在本地解析 PDF 页面结构（原件仅留在本机）…
                </div>
              ) : isPdf && inspection ? (
                <>
                  <div className="doc-detect-bar">
                    <div>
                      <strong>共 {inspection.pageCount} 页</strong> · 自动识别为
                      <strong>
                        {inspection.isScanned ? ' 扫描版 PDF（需视觉看图）' : ' 文字版 PDF'}
                      </strong>
                    </div>
                    <div className="status-picks">
                      <button
                        type="button"
                        className={`status-pick ${readMode === 'text' ? 'active' : ''}`}
                        onClick={() => setReadMode('text')}
                      >
                        抽文字模式
                      </button>
                      <button
                        type="button"
                        className={`status-pick ${readMode === 'vision' ? 'active' : ''}`}
                        onClick={() => setReadMode('vision')}
                      >
                        看图模式(扫描件)
                      </button>
                    </div>
                  </div>

                  <div className="settings-row" style={{ justifyContent: 'space-between' }}>
                    <span className="settings-desc">
                      勾选需要 AI 读的页码（已选 {selectedPages.length} 页，只勾关键页更省费、更保密）：
                    </span>
                    <div className="settings-row">
                      <button
                        type="button"
                        className="btn-ghost"
                        onClick={() =>
                          setSelectedPages(
                            Array.from({ length: Math.min(5, inspection.pageCount) }, (_, i) => i + 1)
                          )
                        }
                      >
                        前 5 页
                      </button>
                      <button
                        type="button"
                        className="btn-ghost"
                        onClick={() =>
                          setSelectedPages(
                            Array.from({ length: inspection.pageCount }, (_, i) => i + 1)
                          )
                        }
                      >
                        全选
                      </button>
                      <button type="button" className="btn-ghost" onClick={() => setSelectedPages([])}>
                        清空
                      </button>
                    </div>
                  </div>

                  <div className="pdf-page-grid">
                    {inspection.pages.map((p) => {
                      const active = selectedPages.includes(p.pageNumber);
                      return (
                        <button
                          key={p.pageNumber}
                          type="button"
                          className={`pdf-page-tile ${active ? 'selected' : ''}`}
                          onClick={() => togglePage(p.pageNumber)}
                        >
                          {p.thumbnailUrl ? (
                            <img src={p.thumbnailUrl} alt={`第 ${p.pageNumber} 页`} />
                          ) : (
                            <div className="pdf-page-num-only">P{p.pageNumber}</div>
                          )}
                          <span className="pdf-page-label">
                            {active ? '✓ ' : ''}第 {p.pageNumber} 页
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </>
              ) : (
                imagePreviewUrl && (
                  <div style={{ textAlign: 'center' }}>
                    <img
                      src={imagePreviewUrl}
                      alt={attachment.name}
                      style={{ maxHeight: 240, maxWidth: '100%', borderRadius: 8, border: '1px solid var(--border-soft)' }}
                    />
                  </div>
                )
              )}

              {looksTextOnlyModel && (
                <div className="settings-guide" style={{ borderColor: '#e6d5b8' }}>
                  提示：当前配置的模型 <strong>{aiConfig.model}</strong> 为纯文本模型，无法直接识别扫描件图片。建议点右侧按钮切换到支持看图的模型（如通义千问 <code>qwen-vl-max</code>、<code>gemini-2.5-flash</code> 或 <code>gpt-4o-mini</code>）。
                  <div style={{ marginTop: 6 }}>
                    <button type="button" className="btn-ghost" onClick={onOpenSettings}>
                      打开 AI 模型设置
                    </button>
                  </div>
                </div>
              )}

              {error && <div className="ai-error">{error}</div>}
              {progressText && <div className="settings-desc">{progressText}</div>}

              <div className="settings-row" style={{ justifyContent: 'flex-end', marginTop: 4 }}>
                <button type="button" className="btn-ghost" onClick={onClose}>
                  取消
                </button>
                <button
                  type="button"
                  className="btn-solid"
                  disabled={inspecting || parsing}
                  onClick={handleStartParse}
                >
                  {parsing ? 'AI 阅读解析中…' : '开始 AI 阅读并总结'}
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="settings-desc">
                AI 已读取完毕，请确认要写入到本项目详情的内容（写入后可随时手改或用「+ 子项」细分）：
              </div>

              {/* 1. 合同核心信息栏预览 */}
              <div className="ai-result-card">
                <label className="ai-result-check">
                  <input
                    type="checkbox"
                    checked={applyContractInfo}
                    onChange={(e) => setApplyContractInfo(e.target.checked)}
                  />
                  <strong>写入「合同与资料核心信息栏」（同步到手机随时查看）</strong>
                </label>
                <div className="contract-kv-preview">
                  {result.contractInfo.counterparty && (
                    <div><span>合作方：</span>{result.contractInfo.counterparty}</div>
                  )}
                  {result.contractInfo.summary && (
                    <div><span>标的概述：</span>{result.contractInfo.summary}</div>
                  )}
                  {result.contractInfo.keyDates && (
                    <div><span>关键时间：</span>{result.contractInfo.keyDates}</div>
                  )}
                  {result.contractInfo.paymentTerms && (
                    <div><span>付款条件：</span>{result.contractInfo.paymentTerms}</div>
                  )}
                  {result.contractInfo.deliverablesSummary && (
                    <div><span>交付验收：</span>{result.contractInfo.deliverablesSummary}</div>
                  )}
                  {result.contractInfo.risksAndNotes && (
                    <div><span>风险约束：</span>{result.contractInfo.risksAndNotes}</div>
                  )}
                </div>
              </div>

              {/* 2. 阶段节点草稿预览 */}
              {result.suggestedNodes && result.suggestedNodes.length > 0 && (
                <div className="ai-result-card">
                  <div className="settings-row" style={{ justifyContent: 'space-between' }}>
                    <label className="ai-result-check">
                      <input
                        type="checkbox"
                        checked={applyNodes}
                        onChange={(e) => setApplyNodes(e.target.checked)}
                      />
                      <strong>导入 {result.suggestedNodes.length} 个阶段进度节点</strong>
                    </label>
                    {applyNodes && (
                      <div className="status-picks">
                        <button
                          type="button"
                          className={`status-pick ${nodeStrategy === 'append' ? 'active' : ''}`}
                          onClick={() => setNodeStrategy('append')}
                        >
                          追加到末尾
                        </button>
                        <button
                          type="button"
                          className={`status-pick ${nodeStrategy === 'replace' ? 'active' : ''}`}
                          onClick={() => setNodeStrategy('replace')}
                        >
                          替换现有节点
                        </button>
                      </div>
                    )}
                  </div>
                  <div className="ai-node-preview-list">
                    {result.suggestedNodes.map((n, i) => (
                      <div key={i} className="ai-node-preview-item">
                        <div>
                          <strong>
                            {i + 1}. {n.name}
                          </strong>
                          {n.dueDate ? ` · ${n.dueDate}` : ''}
                          {n.followup ? ` · 跟进：${n.followup}` : ''}
                        </div>
                        {n.subNodes && n.subNodes.length > 0 && (
                          <div className="ai-sub-preview">
                            小交付：{n.subNodes.map((s) => s.name).join(' / ')}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* 3. 交付内容与注意事项 */}
              <label className="ai-result-check" style={{ padding: '4px 2px' }}>
                <input
                  type="checkbox"
                  checked={applyDeliverablesAndNotes}
                  onChange={(e) => setApplyDeliverablesAndNotes(e.target.checked)}
                />
                <span>同时补充「交付内容」「注意事项」及缺失的总 DDL</span>
              </label>

              <div className="settings-row" style={{ justifyContent: 'flex-end', marginTop: 6 }}>
                <button type="button" className="btn-ghost" onClick={() => setResult(null)}>
                  返回重新选页
                </button>
                <button type="button" className="btn-solid" onClick={handleConfirmApply}>
                  确认写入项目详情
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
