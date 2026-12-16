import { useEffect, useRef, useState } from 'react';
import type {
  AiConfig,
  AttachmentCategory,
  BoardItem,
  ContractInfo,
  DocumentAiResult,
  ProjectAttachment
} from '../types/board';
import {
  deleteLocalFile,
  formatFileSize,
  getLocalFile,
  hasLocalFile,
  saveLocalFile
} from '../services/localFiles';
import { createId } from '../services/storage';
import { DocumentAiModal, type ApplyDocumentOptions } from './DocumentAiModal';
import { FilePreviewModal } from './FilePreviewModal';

interface ProjectDocsSectionProps {
  board: BoardItem;
  aiConfig: AiConfig;
  onPatchBoard: (boardId: string, updater: (prev: BoardItem) => BoardItem) => void;
  onOpenSettings: () => void;
  onNotify: (msg: string) => void;
}

const CAT_LABELS: Record<AttachmentCategory, string> = {
  contract: '合同原件',
  deliverable: '交付报告',
  other: '项目资料'
};

function hasContractContent(info?: ContractInfo): boolean {
  if (!info) return false;
  return Boolean(
    info.counterparty.trim() ||
      info.summary.trim() ||
      info.keyDates.trim() ||
      info.paymentTerms.trim() ||
      info.deliverablesSummary.trim() ||
      info.risksAndNotes.trim()
  );
}

const EMPTY_CONTRACT_INFO: ContractInfo = {
  counterparty: '',
  summary: '',
  keyDates: '',
  paymentTerms: '',
  deliverablesSummary: '',
  risksAndNotes: ''
};

export function ProjectDocsSection({
  board,
  aiConfig,
  onPatchBoard,
  onOpenSettings,
  onNotify
}: ProjectDocsSectionProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const autoOpenAiAfterPickRef = useRef(false);

  const [uploadCategory, setUploadCategory] = useState<AttachmentCategory>('contract');
  const [localPresence, setLocalPresence] = useState<Record<string, boolean>>({});
  const [editingContract, setEditingContract] = useState(false);
  const [contractCollapsed, setContractCollapsed] = useState(false);

  const [aiModalData, setAiModalData] = useState<{
    attachment: ProjectAttachment;
    blob: Blob;
    alreadySavedLocally: boolean;
  } | null>(null);
  const [previewData, setPreviewData] = useState<{
    attachment: ProjectAttachment;
    blob: Blob;
  } | null>(null);

  const attachments = board.attachments ?? [];
  const contractInfo = board.contractInfo;
  const showContractCard = editingContract || hasContractContent(contractInfo);

  useEffect(() => {
    let active = true;
    const checkAll = async () => {
      const map: Record<string, boolean> = {};
      for (const att of attachments) {
        map[att.id] = await hasLocalFile(att.id);
      }
      if (active) setLocalPresence(map);
    };
    void checkAll();
    return () => {
      active = false;
    };
  }, [attachments]);

  const triggerFilePick = (autoAi: boolean) => {
    autoOpenAiAfterPickRef.current = autoAi;
    fileInputRef.current?.click();
  };

  const handleFilePicked = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const id = createId('att');
    const newAtt: ProjectAttachment = {
      id,
      name: file.name,
      mimeType:
        file.type ||
        (file.name.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'application/octet-stream'),
      sizeBytes: file.size,
      category: uploadCategory,
      addedAt: new Date().toISOString()
    };

    // AI 解析模式：只在内存中临时读取，默认不复制存硬盘，避免同一份扫描件占双倍空间
    if (autoOpenAiAfterPickRef.current) {
      setAiModalData({ attachment: newAtt, blob: file, alreadySavedLocally: false });
      return;
    }

    // 显式点击「+ 存本机副本」时才写入本机 IndexedDB
    try {
      await saveLocalFile(id, file);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '本机保存文件失败');
      return;
    }

    onPatchBoard(board.id, (prev) => ({
      ...prev,
      attachments: [newAtt, ...(prev.attachments ?? [])],
      updatedAt: new Date().toISOString()
    }));
    setLocalPresence((prev) => ({ ...prev, [id]: true }));
    onNotify(`已保存副本「${file.name}」到软件本机档案`);
  };

  const handleOpenPreview = async (att: ProjectAttachment) => {
    const blob = await getLocalFile(att.id);
    if (!blob) {
      onNotify('该原件仅存放在当初上传的设备上，当前设备可查看上方合同信息栏与摘要');
      return;
    }
    setPreviewData({ attachment: att, blob });
  };

  const handleOpenAiForAttachment = async (att: ProjectAttachment) => {
    const blob = await getLocalFile(att.id);
    if (!blob) {
      onNotify('请回到存放该原件的设备上执行 AI 阅读');
      return;
    }
    setAiModalData({ attachment: att, blob, alreadySavedLocally: true });
  };

  const handleDeleteAttachment = async (att: ProjectAttachment) => {
    await deleteLocalFile(att.id).catch(() => {});
    onPatchBoard(board.id, (prev) => ({
      ...prev,
      attachments: (prev.attachments ?? []).filter((a) => a.id !== att.id),
      updatedAt: new Date().toISOString()
    }));
    onNotify(`已移出资料「${att.name}」`);
  };

  const updateContractField = (key: keyof ContractInfo, val: string) => {
    onPatchBoard(board.id, (prev) => ({
      ...prev,
      contractInfo: {
        ...(prev.contractInfo ?? EMPTY_CONTRACT_INFO),
        [key]: val,
        updatedAt: new Date().toISOString()
      },
      updatedAt: new Date().toISOString()
    }));
  };

  const handleApplyAiResult = async (result: DocumentAiResult, options: ApplyDocumentOptions) => {
    const modal = aiModalData;
    if (!modal) return;
    const targetAtt = modal.attachment;
    const nowIso = new Date().toISOString();

    // 仅当用户主动勾选保留副本（且尚未存过）时，才把原件写入本机 IndexedDB
    if (!modal.alreadySavedLocally && options.keepLocalCopy) {
      try {
        await saveLocalFile(targetAtt.id, modal.blob);
        setLocalPresence((prev) => ({ ...prev, [targetAtt.id]: true }));
      } catch {
        // 即使副本保存失败，依然继续写入摘要与节点
      }
    }

    onPatchBoard(board.id, (prev) => {
      let nextNodes = prev.nodes;
      if (options.applyNodes && result.suggestedNodes && result.suggestedNodes.length > 0) {
        const createdNodes = result.suggestedNodes.map((n) => ({
          id: createId('n'),
          name: n.name || '',
          dueDate: n.dueDate || '',
          followup: n.followup || '',
          followupUpdatedAt: nowIso,
          done: false,
          subNodes: (n.subNodes ?? [])
            .filter((s) => s.name?.trim())
            .map((s) => ({ id: createId('sub'), name: s.name.trim(), done: false }))
        }));

        const existingNonBlank = prev.nodes.filter(
          (n) => n.name.trim() || n.dueDate || n.followup.trim()
        );
        const merged =
          options.nodeStrategy === 'replace'
            ? createdNodes
            : [...existingNonBlank, ...createdNodes];

        nextNodes = [
          ...merged,
          {
            id: createId('n'),
            name: '',
            dueDate: '',
            followup: '',
            followupUpdatedAt: nowIso,
            done: false,
            subNodes: []
          }
        ];
      }

      let nextDeliverables = prev.deliverables;
      let nextNotes = prev.notes;
      let nextDdl = prev.ddlDate;
      let nextStart = prev.startDate;
      let nextTitle = prev.title;

      if (options.applyDeliverablesAndNotes) {
        if (!prev.title.trim() && result.suggestedTitle?.trim()) {
          nextTitle = result.suggestedTitle.trim();
        }
        if (!prev.startDate && result.suggestedStartDate) {
          nextStart = result.suggestedStartDate;
        }
        if (!prev.ddlDate && result.suggestedDdlDate) {
          nextDdl = result.suggestedDdlDate;
        }
        if (result.suggestedDeliverables?.trim()) {
          nextDeliverables = prev.deliverables.trim()
            ? `${prev.deliverables.trim()}\n${result.suggestedDeliverables.trim()}`
            : result.suggestedDeliverables.trim();
        }
        if (result.suggestedNotes?.trim()) {
          nextNotes = prev.notes.trim()
            ? `${prev.notes.trim()}\n${result.suggestedNotes.trim()}`
            : result.suggestedNotes.trim();
        }
      }

      const prevAtts = prev.attachments ?? [];
      let nextAttachments = prevAtts;
      if (modal.alreadySavedLocally) {
        nextAttachments = prevAtts.map((a) =>
          a.id === targetAtt.id && result.fileSummary ? { ...a, summary: result.fileSummary } : a
        );
      } else if (options.keepLocalCopy) {
        nextAttachments = [
          { ...targetAtt, summary: result.fileSummary || undefined },
          ...prevAtts
        ];
      }

      return {
        ...prev,
        title: nextTitle,
        startDate: nextStart,
        ddlDate: nextDdl,
        deliverables: nextDeliverables,
        notes: nextNotes,
        nodes: nextNodes,
        contractInfo: options.applyContractInfo ? result.contractInfo : prev.contractInfo,
        attachments: nextAttachments,
        updatedAt: nowIso
      };
    });

    setAiModalData(null);
    setContractCollapsed(false);
    onNotify(
      !modal.alreadySavedLocally && !options.keepLocalCopy
        ? '已写入合同信息与节点（原件已释放，未占用额外硬盘空间）'
        : '合同摘要与节点已写入项目详情'
    );
  };

  return (
    <div className="field-block docs-section">
      <div className="field-label-row" style={{ flexWrap: 'wrap', gap: 8 }}>
        <span className="field-label">合同与项目资料（默认读完即释放，不重复占硬盘）</span>
        <div className="docs-actions-bar">
          <select
            className="docs-cat-select"
            value={uploadCategory}
            onChange={(e) => setUploadCategory(e.target.value as AttachmentCategory)}
          >
            <option value="contract">合同原件</option>
            <option value="deliverable">交付报告</option>
            <option value="other">其他资料</option>
          </select>
          <button type="button" className="btn-solid" onClick={() => triggerFilePick(true)}>
            AI 读 PDF / 扫描件
          </button>
          <button type="button" className="btn-ghost" onClick={() => triggerFilePick(false)}>
            + 存副本
          </button>
          {!showContractCard && (
            <button type="button" className="btn-ghost" onClick={() => setEditingContract(true)}>
              手填合同信息
            </button>
          )}
          <input
            ref={fileInputRef}
            type="file"
            accept="application/pdf,image/*"
            style={{ display: 'none' }}
            onChange={handleFilePicked}
          />
        </div>
      </div>

      {/* A. 固定沉淀的合同/资料核心信息栏（双端同步） */}
      {showContractCard && (
        <div className="contract-info-card">
          <div className="contract-info-head">
            <span className="contract-info-title">
              合同核心信息栏
              {contractInfo?.sourceFileName && (
                <span className="contract-src"> · 来源：{contractInfo.sourceFileName}</span>
              )}
            </span>
            <div style={{ display: 'flex', gap: 6 }}>
              <button
                type="button"
                className="btn-ghost"
                onClick={() => {
                  setEditingContract((v) => !v);
                  if (contractCollapsed) setContractCollapsed(false);
                }}
              >
                {editingContract ? '完成编辑' : '编辑'}
              </button>
              <button
                type="button"
                className="btn-ghost"
                onClick={() => setContractCollapsed((v) => !v)}
              >
                {contractCollapsed ? '展开' : '收起'}
              </button>
            </div>
          </div>

          {!contractCollapsed &&
            (editingContract ? (
              <div className="contract-edit-grid">
                <label className="contract-edit-field">
                  <span>合作方</span>
                  <input
                    className="plain-input"
                    placeholder="甲方 / 客户 / 合作单位名称…"
                    value={contractInfo?.counterparty ?? ''}
                    onChange={(e) => updateContractField('counterparty', e.target.value)}
                  />
                </label>
                <label className="contract-edit-field">
                  <span>合作概述</span>
                  <input
                    className="plain-input"
                    placeholder="核心标的与范围…"
                    value={contractInfo?.summary ?? ''}
                    onChange={(e) => updateContractField('summary', e.target.value)}
                  />
                </label>
                <label className="contract-edit-field">
                  <span>关键时间约定</span>
                  <textarea
                    className="plain-textarea"
                    style={{ minHeight: 56 }}
                    placeholder="合同约定的起止日期、各阶段交付时间…"
                    value={contractInfo?.keyDates ?? ''}
                    onChange={(e) => updateContractField('keyDates', e.target.value)}
                  />
                </label>
                <label className="contract-edit-field">
                  <span>付款与回款条件</span>
                  <textarea
                    className="plain-textarea"
                    style={{ minHeight: 56 }}
                    placeholder="预付款 / 验收款 / 尾款比例与开票节点…"
                    value={contractInfo?.paymentTerms ?? ''}
                    onChange={(e) => updateContractField('paymentTerms', e.target.value)}
                  />
                </label>
                <label className="contract-edit-field">
                  <span>交付物与验收标准</span>
                  <textarea
                    className="plain-textarea"
                    style={{ minHeight: 56 }}
                    placeholder="需要交付哪些文件/系统以及怎么算验收通过…"
                    value={contractInfo?.deliverablesSummary ?? ''}
                    onChange={(e) => updateContractField('deliverablesSummary', e.target.value)}
                  />
                </label>
                <label className="contract-edit-field">
                  <span>风险与特别约定</span>
                  <textarea
                    className="plain-textarea"
                    style={{ minHeight: 56 }}
                    placeholder="违约条款、保密要求、易扯皮的注意事项…"
                    value={contractInfo?.risksAndNotes ?? ''}
                    onChange={(e) => updateContractField('risksAndNotes', e.target.value)}
                  />
                </label>
              </div>
            ) : (
              <div className="contract-view-grid">
                {contractInfo?.counterparty && (
                  <div className="contract-kv">
                    <span className="contract-k">合作方</span>
                    <span className="contract-v">{contractInfo.counterparty}</span>
                  </div>
                )}
                {contractInfo?.summary && (
                  <div className="contract-kv">
                    <span className="contract-k">合作概述</span>
                    <span className="contract-v">{contractInfo.summary}</span>
                  </div>
                )}
                {contractInfo?.keyDates && (
                  <div className="contract-kv">
                    <span className="contract-k">关键时间</span>
                    <span className="contract-v">{contractInfo.keyDates}</span>
                  </div>
                )}
                {contractInfo?.paymentTerms && (
                  <div className="contract-kv">
                    <span className="contract-k">付款条件</span>
                    <span className="contract-v">{contractInfo.paymentTerms}</span>
                  </div>
                )}
                {contractInfo?.deliverablesSummary && (
                  <div className="contract-kv">
                    <span className="contract-k">交付验收</span>
                    <span className="contract-v">{contractInfo.deliverablesSummary}</span>
                  </div>
                )}
                {contractInfo?.risksAndNotes && (
                  <div className="contract-kv">
                    <span className="contract-k">风险约束</span>
                    <span className="contract-v">{contractInfo.risksAndNotes}</span>
                  </div>
                )}
              </div>
            ))}
        </div>
      )}

      {/* B. 本机档案文件列表 */}
      {attachments.length > 0 && (
        <div className="attachment-list">
          {attachments.map((att) => {
            const onThisDevice = localPresence[att.id];
            return (
              <div key={att.id} className="attachment-row">
                <div className="attachment-main">
                  <div className="attachment-top">
                    <span className="cat-tag">{CAT_LABELS[att.category]}</span>
                    <span className="attachment-name">{att.name}</span>
                    <span className="attachment-meta">{formatFileSize(att.sizeBytes)}</span>
                    {onThisDevice === false && (
                      <span className="attachment-meta">· 原件存于上传设备本地</span>
                    )}
                  </div>
                  {att.summary && <div className="attachment-summary">摘要：{att.summary}</div>}
                </div>

                <div className="attachment-ops">
                  {onThisDevice && (
                    <>
                      <button
                        type="button"
                        className="btn-ghost"
                        onClick={() => void handleOpenPreview(att)}
                      >
                        看原件
                      </button>
                      <button
                        type="button"
                        className="btn-ghost"
                        onClick={() => void handleOpenAiForAttachment(att)}
                      >
                        AI 读此文件
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    className="icon-btn"
                    title="移除该资料"
                    onClick={() => void handleDeleteAttachment(att)}
                  >
                    ×
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {aiModalData && (
        <DocumentAiModal
          attachment={aiModalData.attachment}
          fileBlob={aiModalData.blob}
          alreadySavedLocally={aiModalData.alreadySavedLocally}
          board={board}
          aiConfig={aiConfig}
          onApply={(res, opts) => void handleApplyAiResult(res, opts)}
          onOpenSettings={onOpenSettings}
          onClose={() => setAiModalData(null)}
        />
      )}

      {previewData && (
        <FilePreviewModal
          attachment={previewData.attachment}
          fileBlob={previewData.blob}
          onClose={() => setPreviewData(null)}
        />
      )}
    </div>
  );
}
