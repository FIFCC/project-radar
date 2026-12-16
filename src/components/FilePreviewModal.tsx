import { useEffect, useState } from 'react';
import type { ProjectAttachment } from '../types/board';

interface FilePreviewModalProps {
  attachment: ProjectAttachment;
  fileBlob: Blob;
  onClose: () => void;
}

export function FilePreviewModal({ attachment, fileBlob, onClose }: FilePreviewModalProps) {
  const [objectUrl, setObjectUrl] = useState<string>('');
  const isImage = attachment.mimeType.startsWith('image/');

  useEffect(() => {
    const url = URL.createObjectURL(fileBlob);
    setObjectUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [fileBlob]);

  const handleDownload = () => {
    if (!objectUrl) return;
    const a = document.createElement('a');
    a.href = objectUrl;
    a.download = attachment.name;
    a.click();
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card modal-preview" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            本机原件预览 · {attachment.name}
          </span>
          <div style={{ display: 'flex', gap: 8, flexShrink: 0 }}>
            <button type="button" className="btn-ghost" onClick={handleDownload}>
              另存原件
            </button>
            <button type="button" className="icon-btn" onClick={onClose}>
              ×
            </button>
          </div>
        </div>
        <div className="preview-stage">
          {objectUrl &&
            (isImage ? (
              <img src={objectUrl} alt={attachment.name} className="preview-img" />
            ) : (
              <iframe src={objectUrl} title={attachment.name} className="preview-iframe" />
            ))}
        </div>
      </div>
    </div>
  );
}
