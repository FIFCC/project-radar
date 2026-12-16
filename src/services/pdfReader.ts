import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export interface PdfPagePreview {
  pageNumber: number;
  charCount: number;
  snippet: string;
  thumbnailUrl?: string;
}

export interface PdfInspection {
  pageCount: number;
  isScanned: boolean;
  pages: PdfPagePreview[];
}

export async function inspectPdfBlob(blob: Blob): Promise<PdfInspection> {
  const buffer = await blob.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(buffer) });
  const pdf = await loadingTask.promise;

  const pages: PdfPagePreview[] = [];
  let totalChars = 0;

  for (let p = 1; p <= pdf.numPages; p++) {
    const page = await pdf.getPage(p);
    const textContent = await page.getTextContent();
    const rawText = textContent.items
      .map((item) => ('str' in item ? item.str : ''))
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();

    totalChars += rawText.length;

    // 为前 12 页渲染小缩略图方便肉眼辨认哪几页是交付/金额/盖章页
    let thumbnailUrl: string | undefined;
    if (p <= 12) {
      const vp = page.getViewport({ scale: 0.28 });
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.floor(vp.width));
      canvas.height = Math.max(1, Math.floor(vp.height));
      const ctx = canvas.getContext('2d');
      if (ctx) {
        await page.render({ canvasContext: ctx, viewport: vp, canvas }).promise;
        thumbnailUrl = canvas.toDataURL('image/jpeg', 0.65);
      }
    }

    pages.push({
      pageNumber: p,
      charCount: rawText.length,
      snippet: rawText.slice(0, 48),
      thumbnailUrl
    });
  }

  const avgChars = pdf.numPages > 0 ? totalChars / pdf.numPages : 0;
  const isScanned = avgChars < 35;

  await loadingTask.destroy();
  return { pageCount: pages.length, isScanned, pages };
}

export async function extractPdfPagesAsText(blob: Blob, pageNumbers: number[]): Promise<string> {
  const buffer = await blob.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(buffer) });
  const pdf = await loadingTask.promise;
  const sorted = [...new Set(pageNumbers)].filter((p) => p >= 1 && p <= pdf.numPages).sort((a, b) => a - b);

  const chunks: string[] = [];
  for (const p of sorted) {
    const page = await pdf.getPage(p);
    const textContent = await page.getTextContent();
    const raw = textContent.items
      .map((item) => ('str' in item ? item.str : ''))
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
    chunks.push(`--- 第 ${p} 页 ---\n${raw}`);
  }
  await loadingTask.destroy();
  return chunks.join('\n\n');
}

export async function renderPdfPagesAsImages(
  blob: Blob,
  pageNumbers: number[],
  maxWidth = 1360
): Promise<Array<{ pageNumber: number; dataUrl: string }>> {
  const buffer = await blob.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(buffer) });
  const pdf = await loadingTask.promise;
  const sorted = [...new Set(pageNumbers)].filter((p) => p >= 1 && p <= pdf.numPages).sort((a, b) => a - b);

  const results: Array<{ pageNumber: number; dataUrl: string }> = [];
  for (const p of sorted) {
    const page = await pdf.getPage(p);
    const baseVp = page.getViewport({ scale: 1 });
    const scale = Math.min(2.0, maxWidth / Math.max(1, baseVp.width));
    const vp = page.getViewport({ scale });

    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.floor(vp.width));
    canvas.height = Math.max(1, Math.floor(vp.height));
    const ctx = canvas.getContext('2d');
    if (ctx) {
      await page.render({ canvasContext: ctx, viewport: vp, canvas }).promise;
      results.push({
        pageNumber: p,
        dataUrl: canvas.toDataURL('image/jpeg', 0.82)
      });
    }
  }
  await loadingTask.destroy();
  return results;
}

export async function imageBlobToDataUrl(blob: Blob, maxWidth = 1440): Promise<string> {
  const rawUrl = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('图片读取失败'));
      el.src = rawUrl;
    });

    const scale = Math.min(1, maxWidth / Math.max(1, img.width));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.floor(img.width * scale));
    canvas.height = Math.max(1, Math.floor(img.height * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('浏览器不支持画布渲染');
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.85);
  } finally {
    URL.revokeObjectURL(rawUrl);
  }
}
