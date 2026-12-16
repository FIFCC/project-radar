import { useEffect, useState } from 'react';
import type { AiConfig, BoardItem, DocumentAiResult, ProjectAttachment } from '../types/board';
import {
  extractPdfPagesAsText,
  imageBlobToDataUrl,
  inspectPdfBlob,
  renderPdfPagesAsImages,
  type PdfInspection
} from '../services/pdfReader';
import { runLocalOcrOnImages } from '../services/localOcr';
import { parseDocumentWithAi } from '../services/aiService';

export interface ApplyDocumentOptions {
  applyContractInfo: boolean;
  applyNodes: boolean;
  nodeStrategy: 'append' | 'replace';
  applyDeliverablesAndNotes: boolean;
  keepLocalCopy: boolean;
}

interface DocumentAiModalProps {
  attachment: ProjectAttachment;
  fileBlob: Blob;
  alreadySavedLocally: boolean;
  board: BoardItem;
  aiConfig: AiConfig;
  onApply: (result: DocumentAiResult, options: ApplyDocumentOptions) => void;
  onOpenSettings: () => void;
  onClose: () => void;
}

type ReadMode = 'text' | 'ocr' | 'vision';

function isLikelyVisionModel(model: string): boolean {
  return /vl|vision|gpt-4o|gpt-4\.1|gemini|claude-3|claude-sonnet|claude-opus/i.test(model);
}

export function DocumentAiModal({
  attachment,
  fileBlob,
  alreadySavedLocally,
  board,
  aiConfig,
  onApply,
  onOpenSettings,
  onClose
}: DocumentAiModalProps) {
  const isPdf =
    attachment.mimeType === 'application/pdf' || attachment.name.toLowerCase().endsWith('.pdf');

  const defaultImageMode: ReadMode = isLikelyVisionModel(aiConfig.model) ? 'vision' : 'ocr';

  const [inspecting, setInspecting] = useState(isPdf);
  const [inspection, setInspection] = useState<PdfInspection | null>(null);
  const [selectedPages, setSelectedPages] = useState<number[]>([]);
  const [readMode, setReadMode] = useState<ReadMode>(isPdf ? 'text' : defaultImageMode);
  const [imagePreviewUrl, setImagePreviewUrl] = useState<string | null>(null);

  const [busy, setBusy] = useState(false);
  const [progressText, setProgressText] = useState('');
  const [progressPercent, setProgressPercent] = useState<number | null>(null);
  const [error, setError] = useState('');

  // OCR 识别出的文本（支持发送给 AI 前先查看、校对或脱敏删除敏感数字）
  const [ocrText, setOcrText] = useState<string | null>(null);
  const [result, setResult] = useState<DocumentAiResult | null>(null);

  const [applyContractInfo, setApplyContractInfo] = useState(true);
  const [applyNodes, setApplyNodes] = useState(true);
  const [nodeStrategy, setNodeStrategy] = useState<'append' | 'replace'>(
    board.nodes.some((n) => n.name.trim()) ? 'append' : 'replace'
  );
  const [applyDeliverablesAndNotes, setApplyDeliverablesAndNotes] = useState(true);
  const [keepLocalCopy, setKeepLocalCopy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    if (isPdf) {
      setInspecting(true);
      inspectPdfBlob(fileBlob)
        .then((info) => {
          if (cancelled) return;
          setInspection(info);
          if (info.isScanned) {
            setReadMode(isLikelyVisionModel(aiConfig.model) ? 'vision' : 'ocr');
          } else {
            setReadMode('text');
          }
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
  }, [fileBlob, isPdf, aiConfig.model]);

  const togglePage = (p: number) => {
    setSelectedPages((prev) =>
      prev.includes(p) ? prev.filter((x) => x !== p) : [...prev, p].sort((a, b) => a - b)
    );
  };

  const looksTextOnlyInVision = readMode === 'vision' && !isLikelyVisionModel(aiConfig.model);

  const handleRunOcrOnly = async () => {
    if (isPdf && selectedPages.length === 0) {
      setError('请至少选择 1 页进行本机 OCR 识别');
      return;
    }
    setError('');
    setBusy(true);
    setProgressPercent(2);
    try {
      const images = isPdf
        ? await renderPdfPagesAsImages(fileBlob, selectedPages, 1600)
        : [{ pageNumber: 1, dataUrl: await imageBlobToDataUrl(fileBlob, 1600) }];

      const recognized = await runLocalOcrOnImages(images, (p) => {
        setProgressText(p.statusText);
        setProgressPercent(p.percent);
      });
      setOcrText(recognized);
    } catch (err) {
      setError(err instanceof Error ? err.message : '本机 OCR 识别失败');
    } finally {
      setBusy(false);
      setProgressText('');
      setProgressPercent(null);
    }
  };

  const handleSendTextToAi = async (textToAnalyze: string) => {
    if (!aiConfig.apiKey.trim()) {
      setError('请先在「同步与设置」里填写 AI API Key（本机 OCR 文字已保留在上方）');
      return;
    }
    if (!textToAnalyze.trim()) {
      setError('识别出的文本为空，请检查页面是否清晰或切换「视觉看图」模式');
      return;
    }
    setError('');
    setBusy(true);
    setProgressText('AI 正在梳理合同条款与进度节点…');
    try {
      const parsed = await parseDocumentWithAi(
        aiConfig,
        { mode: 'text', fileName: attachment.name, text: textToAnalyze },
        board
      );
      setResult(parsed);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'AI 解析失败');
    } finally {
      setBusy(false);
      setProgressText('');
    }
  };

  const handleStartParse = async () => {
    if (readMode === 'ocr') {
      await handleRunOcrOnly();
      return;
    }

    if (!aiConfig.apiKey.trim()) {
      setError('请先在「同步与设置」里填写 AI API Key');
      return;
    }
    if (isPdf && selectedPages.length === 0) {
      setError('请至少选择 1 页给 AI 阅读');
      return;
    }

    setError('');
    setBusy(true);
    try {
      if (readMode === 'text' && isPdf) {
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
        setProgressText(
          isPdf ? `正在将所选 ${selectedPages.length} 页渲染为高清图…` : '正在读取图片…'
        );
        const images = isPdf
          ? await renderPdfPagesAsImages(fileBlob, selectedPages)
          : [{ pageNumber: 1, dataUrl: await imageBlobToDataUrl(fileBlob) }];
        setProgressText('AI 视觉模型正在识图并总结条款与节点…');
        const parsed = await parseDocumentWithAi(
          aiConfig,
          { mode: 'vision', fileName: attachment.name, images },
          board
        );
        setResult(parsed);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'AI 识别失败');
    } finally {
      setBusy(false);
      setProgressText('');
    }
  };

  const handleConfirmApply = () => {
    if (!result) return;
    onApply(result, {
      applyContractInfo,
      applyNodes,
      nodeStrategy,
      applyDeliverablesAndNotes,
      keepLocalCopy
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
          {/* 阶段 3：AI 梳理结果预览勾选 */}
          {result ? (
            <>
              <div className="settings-desc">
                AI 已读取完毕，请确认要写入到本项目详情的内容（写入后可随时手改或用「+ 子项」细分）：
              </div>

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

              <label className="ai-result-check" style={{ padding: '4px 2px' }}>
                <input
                  type="checkbox"
                  checked={applyDeliverablesAndNotes}
                  onChange={(e) => setApplyDeliverablesAndNotes(e.target.checked)}
                />
                <span>同时补充「交付内容」「注意事项」及缺失的总 DDL</span>
              </label>

              {!alreadySavedLocally && (
                <label className="ai-result-check" style={{ padding: '2px 2px', color: 'var(--text-2)' }}>
                  <input
                    type="checkbox"
                    checked={keepLocalCopy}
                    onChange={(e) => setKeepLocalCopy(e.target.checked)}
                  />
                  <span>同时在软件内额外保留一份原件副本（默认不勾选，读完即释放不重复占硬盘）</span>
                </label>
              )}

              <div className="settings-row" style={{ justifyContent: 'flex-end', marginTop: 6 }}>
                <button type="button" className="btn-ghost" onClick={() => setResult(null)}>
                  返回上一步
                </button>
                <button type="button" className="btn-solid" onClick={handleConfirmApply}>
                  确认写入项目详情
                </button>
              </div>
            </>
          ) : ocrText !== null ? (
            /* 阶段 2（OCR 模式专属）：本机 OCR 文本校对与脱敏，再交给任意大模型总结 */
            <>
              <div className="settings-desc">
                <strong>本机中文 OCR 已完成！</strong> 你可以直接查看、修正错别字或删掉不想发给外部 AI 的敏感信息，确认后交给当前模型（<code>{aiConfig.model || '未配置'}</code>）总结条款并生成节点：
              </div>
              <textarea
                className="plain-textarea"
                style={{ minHeight: 240, background: '#ffffff' }}
                value={ocrText}
                onChange={(e) => setOcrText(e.target.value)}
              />

              {error && (
                <div className="ai-error">
                  {error}{' '}
                  {!aiConfig.apiKey.trim() && (
                    <button
                      type="button"
                      className="btn-ghost"
                      style={{ marginLeft: 8 }}
                      onClick={onOpenSettings}
                    >
                      去配置 API Key
                    </button>
                  )}
                </div>
              )}
              {progressText && <div className="settings-desc">{progressText}</div>}

              <div className="settings-row" style={{ justifyContent: 'space-between', marginTop: 4 }}>
                <button
                  type="button"
                  className="btn-ghost"
                  onClick={() => {
                    navigator.clipboard?.writeText(ocrText);
                  }}
                >
                  仅复制 OCR 文字
                </button>
                <div className="settings-row">
                  <button type="button" className="btn-ghost" onClick={() => setOcrText(null)}>
                    重新选页
                  </button>
                  <button
                    type="button"
                    className="btn-solid"
                    disabled={busy}
                    onClick={() => void handleSendTextToAi(ocrText)}
                  >
                    {busy ? 'AI 总结中…' : '发给 AI 总结条款与节点'}
                  </button>
                </div>
              </div>
            </>
          ) : (
            /* 阶段 1：选页与读取模式 */
            <>
              {inspecting ? (
                <div className="settings-desc" style={{ padding: '24px 0', textAlign: 'center' }}>
                  正在本地解析 PDF 页面结构（原件仅留在本机）…
                </div>
              ) : (
                <>
                  <div className="doc-detect-bar">
                    <div>
                      {isPdf && inspection ? (
                        <>
                          <strong>共 {inspection.pageCount} 页</strong> · 自动检测为
                          <strong>{inspection.isScanned ? ' 扫描版 PDF' : ' 文字版 PDF'}</strong>
                        </>
                      ) : (
                        <strong>图片文件</strong>
                      )}
                    </div>
                    <div className="status-picks">
                      {isPdf && (
                        <button
                          type="button"
                          className={`status-pick ${readMode === 'text' ? 'active' : ''}`}
                          onClick={() => setReadMode('text')}
                        >
                          抽文字
                        </button>
                      )}
                      <button
                        type="button"
                        className={`status-pick ${readMode === 'ocr' ? 'active' : ''}`}
                        onClick={() => setReadMode('ocr')}
                      >
                        本地 OCR 识字
                      </button>
                      <button
                        type="button"
                        className={`status-pick ${readMode === 'vision' ? 'active' : ''}`}
                        onClick={() => setReadMode('vision')}
                      >
                        视觉模型看图
                      </button>
                    </div>
                  </div>

                  {readMode === 'ocr' && (
                    <div className="settings-desc">
                      本机 OCR 在当前设备本地把扫描页转为中文文字（<strong>DeepSeek 等任意纯文本模型都能用</strong>，且识别后可先校对/删敏再发给 AI）。
                    </div>
                  )}

                  {isPdf && inspection ? (
                    <>
                      <div className="settings-row" style={{ justifyContent: 'space-between' }}>
                        <span className="settings-desc">
                          勾选需要读取的页码（已选 {selectedPages.length} 页）：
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
                          <button
                            type="button"
                            className="btn-ghost"
                            onClick={() => setSelectedPages([])}
                          >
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
                          style={{
                            maxHeight: 220,
                            maxWidth: '100%',
                            borderRadius: 8,
                            border: '1px solid var(--border-soft)'
                          }}
                        />
                      </div>
                    )
                  )}
                </>
              )}

              {looksTextOnlyInVision && (
                <div className="settings-guide">
                  当前模型 <strong>{aiConfig.model || '未配置'}</strong> 偏纯文本模型，建议直接切到上方的{' '}
                  <strong>「本地 OCR 识字」</strong>（无需换模型），或前往设置切换视觉模型。
                </div>
              )}

              {error && <div className="ai-error">{error}</div>}
              {progressText && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <div className="settings-desc">{progressText}</div>
                  {progressPercent !== null && (
                    <div className="thin-progress">
                      <div className="thin-progress-bar" style={{ width: `${progressPercent}%` }} />
                    </div>
                  )}
                </div>
              )}

              <div className="settings-row" style={{ justifyContent: 'flex-end', marginTop: 4 }}>
                <button type="button" className="btn-ghost" onClick={onClose}>
                  取消
                </button>
                <button
                  type="button"
                  className="btn-solid"
                  disabled={inspecting || busy}
                  onClick={() => void handleStartParse()}
                >
                  {busy
                    ? readMode === 'ocr'
                      ? '本机 OCR 识别中…'
                      : 'AI 阅读解析中…'
                    : readMode === 'ocr'
                    ? '开始本机 OCR 识字'
                    : '开始 AI 阅读并总结'}
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
