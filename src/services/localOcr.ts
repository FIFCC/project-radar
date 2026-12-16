import { createWorker } from 'tesseract.js';

export interface OcrProgress {
  pageIndex: number;
  totalPages: number;
  statusText: string;
  percent: number;
}

/**
 * 纯本机中文 + 英文 OCR（基于 WebAssembly，首次使用自动缓存字库到本地 IndexedDB）
 */
export async function runLocalOcrOnImages(
  images: Array<{ pageNumber: number; dataUrl: string }>,
  onProgress?: (p: OcrProgress) => void
): Promise<string> {
  let currentIdx = 0;

  onProgress?.({
    pageIndex: 0,
    totalPages: images.length,
    statusText: '正在准备本机中文 OCR 引擎（首次需下载约 10MB 字库并本地缓存）…',
    percent: 5
  });

  const worker = await createWorker(['chi_sim', 'eng'], 1, {
    logger: (m) => {
      const pct = typeof m.progress === 'number' ? Math.round(m.progress * 100) : 0;
      if (m.status === 'loading language traineddata') {
        onProgress?.({
          pageIndex: currentIdx,
          totalPages: images.length,
          statusText: `正在加载中文 OCR 字库 (${pct}%)…`,
          percent: Math.min(30, Math.round(pct * 0.3))
        });
      } else if (m.status === 'recognizing text') {
        const overall = Math.round(
          ((currentIdx + (m.progress || 0)) / Math.max(1, images.length)) * 100
        );
        onProgress?.({
          pageIndex: currentIdx + 1,
          totalPages: images.length,
          statusText: `正在本机 OCR 识别第 ${currentIdx + 1}/${images.length} 页 (${pct}%)…`,
          percent: Math.max(10, Math.min(99, overall))
        });
      }
    }
  });

  try {
    const chunks: string[] = [];
    for (let i = 0; i < images.length; i++) {
      currentIdx = i;
      const item = images[i];
      onProgress?.({
        pageIndex: i + 1,
        totalPages: images.length,
        statusText: `正在本机 OCR 识别第 ${item.pageNumber} 页（${i + 1}/${images.length}）…`,
        percent: Math.round((i / Math.max(1, images.length)) * 100)
      });

      const {
        data: { text }
      } = await worker.recognize(item.dataUrl);

      const cleaned = text
        .replace(/[ \t]+/g, ' ')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
      chunks.push(`--- 第 ${item.pageNumber} 页（OCR 识别） ---\n${cleaned}`);
    }

    onProgress?.({
      pageIndex: images.length,
      totalPages: images.length,
      statusText: '本机 OCR 识别完成',
      percent: 100
    });
    return chunks.join('\n\n');
  } finally {
    await worker.terminate();
  }
}
