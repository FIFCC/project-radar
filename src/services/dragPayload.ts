export type BriefBoxKind = 'watch' | 'sync' | 'quick';

export interface FlosDragPayload {
  source: 'brief' | 'quicktask' | 'board' | 'node' | 'subnode';
  fromBox?: BriefBoxKind;
  boardId?: string;
  nodeId?: string;
  subId?: string;
  quickTaskId?: string;
}

const MIME_TYPE = 'application/x-flos-drag';

let activeDragPayload: FlosDragPayload | null = null;

export function startFlosDrag(
  dataTransfer: DataTransfer,
  payload: FlosDragPayload,
  fallbackText?: string
): void {
  activeDragPayload = payload;
  try {
    dataTransfer.setData(MIME_TYPE, JSON.stringify(payload));
    if (fallbackText) {
      dataTransfer.setData('text/plain', fallbackText);
    }
  } catch {
    // ignore browser restrictions
  }
}

export function getActiveFlosDrag(): FlosDragPayload | null {
  return activeDragPayload;
}

export function readFlosDragFromDrop(dataTransfer: DataTransfer): FlosDragPayload | null {
  if (activeDragPayload) return activeDragPayload;
  try {
    const raw = dataTransfer.getData(MIME_TYPE);
    if (raw) return JSON.parse(raw) as FlosDragPayload;
  } catch {
    // ignore parse error
  }
  return null;
}

export function clearFlosDrag(): void {
  activeDragPayload = null;
}
