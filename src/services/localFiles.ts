const DB_NAME = 'project_radar_local_files_v1';
const STORE_NAME = 'files';
const DB_VERSION = 1;

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('无法打开本机文件存储'));
  });
}

export async function saveLocalFile(attachmentId: string, file: Blob): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(file, attachmentId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('本机保存原件失败'));
  });
}

export async function getLocalFile(attachmentId: string): Promise<Blob | null> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).get(attachmentId);
    req.onsuccess = () => resolve((req.result as Blob | undefined) ?? null);
    req.onerror = () => reject(req.error || new Error('读取本机原件失败'));
  });
}

export async function hasLocalFile(attachmentId: string): Promise<boolean> {
  try {
    const blob = await getLocalFile(attachmentId);
    return blob !== null;
  } catch {
    return false;
  }
}

export async function deleteLocalFile(attachmentId: string): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(attachmentId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('删除本机原件失败'));
  });
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
