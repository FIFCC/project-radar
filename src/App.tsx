import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  AiConfig,
  BoardItem,
  GithubSyncConfig,
  HealthOverride,
  QuickTask,
  SyncStatus,
  WorkspaceSnapshot
} from './types/board';
import {
  createEmptySnapshot,
  createId,
  createSeedSnapshot,
  localStorageAdapter,
  parseBackupJson
} from './services/storage';
import {
  advanceBoardToNextCycle,
  evaluateBoardHealth,
  formatDateRange,
  getCurrentFollowup,
  isNodeCompleted
} from './services/healthEngine';
import { isGithubSyncConfigured, smartSyncWithGithub } from './services/githubSync';
import type { BriefBoxKind, FlosDragPayload } from './services/dragPayload';
import { BriefSection } from './components/BriefSection';
import { LeftRail } from './components/LeftRail';
import { BoardTrack } from './components/BoardTrack';
import { ContextMenu, type ContextTarget } from './components/ContextMenu';
import { FollowupPopover, type FollowupPopoverTarget } from './components/FollowupPopover';
import { DetailView } from './components/DetailView';
import { SettingsModal } from './components/SettingsModal';

interface ToastState {
  message: string;
  undo?: () => void;
}

function findContextTarget(el: EventTarget | null, x: number, y: number): ContextTarget | null {
  if (!(el instanceof Element)) return null;

  const subEl = el.closest<HTMLElement>('[data-ctx="subnode"]');
  if (subEl?.dataset.boardId && subEl.dataset.nodeId && subEl.dataset.subId) {
    return {
      type: 'subnode',
      boardId: subEl.dataset.boardId,
      nodeId: subEl.dataset.nodeId,
      subId: subEl.dataset.subId,
      x,
      y
    };
  }

  const nodeEl = el.closest<HTMLElement>('[data-ctx="node"]');
  if (nodeEl?.dataset.boardId && nodeEl.dataset.nodeId) {
    return {
      type: 'node',
      boardId: nodeEl.dataset.boardId,
      nodeId: nodeEl.dataset.nodeId,
      x,
      y
    };
  }

  const quickEl = el.closest<HTMLElement>('[data-ctx="quicktask"]');
  if (quickEl?.dataset.quickId) {
    return {
      type: 'quicktask',
      taskId: quickEl.dataset.quickId,
      x,
      y
    };
  }

  const briefEl = el.closest<HTMLElement>('[data-ctx="brief"]');
  if (briefEl && (briefEl.dataset.boardId || briefEl.dataset.quickId)) {
    return {
      type: 'brief',
      boardId: briefEl.dataset.boardId || undefined,
      nodeId: briefEl.dataset.nodeId || undefined,
      subId: briefEl.dataset.subId || undefined,
      quickTaskId: briefEl.dataset.quickId || undefined,
      briefKind: briefEl.dataset.briefKind === 'sync' ? 'sync' : 'watch',
      x,
      y
    };
  }

  const catEl = el.closest<HTMLElement>('[data-ctx="category"]');
  if (catEl?.dataset.catId) {
    return { type: 'category', catId: catEl.dataset.catId, x, y };
  }

  const boardEl = el.closest<HTMLElement>('[data-ctx="board"]');
  if (boardEl?.dataset.boardId) {
    return { type: 'board', boardId: boardEl.dataset.boardId, x, y };
  }

  return null;
}

export function App() {
  const [workspace, setWorkspace] = useState<WorkspaceSnapshot>(() =>
    localStorageAdapter.loadWorkspace()
  );
  const [aiConfig, setAiConfig] = useState<AiConfig>(() => localStorageAdapter.loadAiConfig());
  const [githubConfig, setGithubConfig] = useState<GithubSyncConfig>(() =>
    localStorageAdapter.loadGithubSyncConfig()
  );
  const [syncStatus, setSyncStatus] = useState<SyncStatus>(() =>
    isGithubSyncConfigured(localStorageAdapter.loadGithubSyncConfig()) ? 'idle' : 'unconfigured'
  );
  const [syncError, setSyncError] = useState('');
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);

  const [activeCategoryId, setActiveCategoryId] = useState<string>('ALL');
  const [viewArchive, setViewArchive] = useState(false);

  const [detailState, setDetailState] = useState<{
    boardId: string;
    autoFocusTitle: boolean;
  } | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const [saveStatus, setSaveStatus] = useState<'saved' | 'saving'>('saved');
  const [enteringBoardId, setEnteringBoardId] = useState<string | null>(null);
  const [highlightBoardId, setHighlightBoardId] = useState<string | null>(null);
  const [flipTrigger, setFlipTrigger] = useState(0);

  const [renamingCategoryId, setRenamingCategoryId] = useState<string | null>(null);
  const [renamingBoardId, setRenamingBoardId] = useState<string | null>(null);
  const [renamingNode, setRenamingNode] = useState<{ boardId: string; nodeId: string } | null>(null);
  const [renamingQuickTaskId, setRenamingQuickTaskId] = useState<string | null>(null);

  const [ctxTarget, setCtxTarget] = useState<ContextTarget | null>(null);
  const [followupTarget, setFollowupTarget] = useState<FollowupPopoverTarget | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);

  const saveTimerRef = useRef<number | null>(null);
  const pushTimerRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const suppressNextClickRef = useRef(false);
  const syncPressTimerRef = useRef<number | null>(null);
  const syncLongPressedRef = useRef(false);

  const workspaceRef = useRef(workspace);
  workspaceRef.current = workspace;
  const githubConfigRef = useRef(githubConfig);
  githubConfigRef.current = githubConfig;
  const lastSyncedShaRef = useRef<string | null>(localStorageAdapter.loadLastSyncedSha());
  const hasUnsyncedRef = useRef(false);
  const isSyncingRef = useRef(false);
  const lastPullMsRef = useRef(0);

  const formatNowClock = () =>
    new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });

  const notify = useCallback((message: string, undo?: () => void) => {
    setToast({ message, undo });
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
    }, undo ? 4200 : 2400);
  }, []);

  const runGithubSync = useCallback(
    async (
      mode: 'pull' | 'push',
      opts?: { overrideConfig?: GithubSyncConfig; silent?: boolean }
    ) => {
      const cfg = opts?.overrideConfig ?? githubConfigRef.current;
      if (!isGithubSyncConfigured(cfg)) {
        setSyncStatus('unconfigured');
        return;
      }
      if (isSyncingRef.current) return;

      isSyncingRef.current = true;
      setSyncStatus('syncing');
      setSyncError('');
      if (mode === 'pull') lastPullMsRef.current = Date.now();

      try {
        const outcome = await smartSyncWithGithub(
          cfg,
          workspaceRef.current,
          lastSyncedShaRef.current,
          hasUnsyncedRef.current,
          mode
        );

        if (outcome.sha) {
          lastSyncedShaRef.current = outcome.sha;
          localStorageAdapter.saveLastSyncedSha(outcome.sha);
        }

        if (outcome.action === 'pulled' && outcome.snapshot) {
          workspaceRef.current = outcome.snapshot;
          setWorkspace(outcome.snapshot);
          localStorageAdapter.saveWorkspace(outcome.snapshot);
          hasUnsyncedRef.current = false;
          if (!opts?.silent) notify('已从私人 GitHub 仓库拉取最新数据');
        } else if (outcome.action === 'pushed') {
          hasUnsyncedRef.current = false;
          if (!opts?.silent) notify('已同步至私人 GitHub 仓库');
        } else if (!opts?.silent) {
          notify('已是最新数据');
        }

        setSyncStatus('synced');
        setLastSyncedAt(formatNowClock());
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'GitHub 同步失败';
        setSyncStatus('error');
        setSyncError(msg);
        if (!opts?.silent) notify(msg);
      } finally {
        isSyncingRef.current = false;
      }
    },
    [notify]
  );

  const scheduleAutoPush = useCallback(() => {
    if (!isGithubSyncConfigured(githubConfigRef.current)) return;
    if (pushTimerRef.current) window.clearTimeout(pushTimerRef.current);
    pushTimerRef.current = window.setTimeout(() => {
      void runGithubSync('push', { silent: true });
    }, 1500);
  }, [runGithubSync]);

  const commitWorkspace = useCallback(
    (updater: (prev: WorkspaceSnapshot) => WorkspaceSnapshot) => {
      setSaveStatus('saving');
      hasUnsyncedRef.current = true;
      setWorkspace((prev) => {
        const next = { ...updater(prev), updatedAt: new Date().toISOString() };
        workspaceRef.current = next;
        localStorageAdapter.saveWorkspace(next);
        return next;
      });
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = window.setTimeout(() => setSaveStatus('saved'), 260);
      scheduleAutoPush();
    },
    [scheduleAutoPush]
  );

  const handleUpdateAiConfig = useCallback((next: AiConfig) => {
    setAiConfig(next);
    localStorageAdapter.saveAiConfig(next);
  }, []);

  const handleUpdateGithubConfig = useCallback((next: GithubSyncConfig) => {
    setGithubConfig(next);
    githubConfigRef.current = next;
    localStorageAdapter.saveGithubSyncConfig(next);
    if (!isGithubSyncConfigured(next)) {
      setSyncStatus('unconfigured');
      setSyncError('');
    }
  }, []);

  // 自动拉取：启动时、切回标签/App 时、停留页面每 30 秒静默检查
  useEffect(() => {
    if (!isGithubSyncConfigured(githubConfig)) return;
    void runGithubSync('pull', { silent: true });

    const pullWithCooldown = () => {
      if (document.visibilityState !== 'visible') return;
      if (Date.now() - lastPullMsRef.current < 3000) return;
      void runGithubSync('pull', { silent: true });
    };

    const onVisibility = () => pullWithCooldown();
    const onFocus = () => pullWithCooldown();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible' && !hasUnsyncedRef.current) {
        void runGithubSync('pull', { silent: true });
      }
    }, 30000);

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', onFocus);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', onFocus);
    };
  }, [githubConfig.token, githubConfig.owner, githubConfig.repo, runGithubSync]);

  // 全局统一手势：Mac 两指点击 / Windows 右键 + 手机长按（420ms）
  useEffect(() => {
    let pressTimer: number | null = null;
    let pressingEl: HTMLElement | null = null;
    let startX = 0;
    let startY = 0;

    const clearPress = () => {
      if (pressTimer) {
        window.clearTimeout(pressTimer);
        pressTimer = null;
      }
      if (pressingEl) {
        pressingEl.classList.remove('long-pressing');
        pressingEl = null;
      }
    };

    const onContextMenu = (e: MouseEvent) => {
      if (e.target instanceof Element && e.target.closest('input, textarea, select')) return;
      const hit = findContextTarget(e.target, e.clientX, e.clientY);
      if (!hit) return;
      e.preventDefault();
      setFollowupTarget(null);
      setCtxTarget(hit);
    };

    const onPointerDown = (e: PointerEvent) => {
      // 桌面鼠标/触控板已有原生右键与两指点击，长按仅对触控设备生效，避免与鼠标拖拽排序冲突
      if (e.pointerType === 'mouse') return;
      if (
        e.target instanceof Element &&
        e.target.closest(
          'input, textarea, select, .ctx-menu, .popover, .icon-btn, .followup-edit-link, .collapsed-followup-btn, .quick-pin-btn, .quick-add-btn, .quick-clear-link'
        )
      ) {
        return;
      }
      const hit = findContextTarget(e.target, e.clientX, e.clientY);
      if (!hit) return;

      const host =
        e.target instanceof Element
          ? e.target.closest<HTMLElement>('[data-ctx]')
          : null;
      startX = e.clientX;
      startY = e.clientY;
      pressingEl = host;
      pressingEl?.classList.add('long-pressing');

      pressTimer = window.setTimeout(() => {
        clearPress();
        suppressNextClickRef.current = true;
        setFollowupTarget(null);
        setCtxTarget(hit);
        window.setTimeout(() => {
          suppressNextClickRef.current = false;
        }, 360);
      }, 420);
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!pressingEl) return;
      if (Math.hypot(e.clientX - startX, e.clientY - startY) > 10) {
        clearPress();
      }
    };

    const onClickCapture = (e: MouseEvent) => {
      if (suppressNextClickRef.current) {
        e.stopPropagation();
        e.preventDefault();
        return;
      }
      if (e.target instanceof Element) {
        if (!e.target.closest('.ctx-menu')) setCtxTarget(null);
        if (!e.target.closest('.popover')) setFollowupTarget(null);
      }
    };

    document.addEventListener('contextmenu', onContextMenu);
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('pointermove', onPointerMove);
    document.addEventListener('pointerup', clearPress);
    document.addEventListener('pointercancel', clearPress);
    document.addEventListener('dragstart', clearPress);
    document.addEventListener('click', onClickCapture, true);

    return () => {
      clearPress();
      document.removeEventListener('contextmenu', onContextMenu);
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('pointermove', onPointerMove);
      document.removeEventListener('pointerup', clearPress);
      document.removeEventListener('pointercancel', clearPress);
      document.removeEventListener('dragstart', clearPress);
      document.removeEventListener('click', onClickCapture, true);
    };
  }, []);

  // Esc 快捷键逐层关闭浮层或退出详细页
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (ctxTarget) setCtxTarget(null);
      else if (followupTarget) setFollowupTarget(null);
      else if (settingsOpen) setSettingsOpen(false);
      else if (detailState) {
        const closedId = detailState.boardId;
        setDetailState(null);
        setHighlightBoardId(closedId);
        window.setTimeout(() => setHighlightBoardId(null), 1100);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [ctxTarget, followupTarget, settingsOpen, detailState]);

  const visibleBoards = useMemo(() => {
    return workspace.boards.filter((b) => {
      if (viewArchive) return b.archived;
      if (b.archived) return false;
      if (activeCategoryId !== 'ALL' && b.categoryId !== activeCategoryId) return false;
      return true;
    });
  }, [workspace.boards, viewArchive, activeCategoryId]);

  const activeBoardCount = useMemo(
    () => workspace.boards.filter((b) => !b.archived).length,
    [workspace.boards]
  );

  const patchBoard = useCallback(
    (boardId: string, updater: (prev: BoardItem) => BoardItem) => {
      commitWorkspace((prev) => ({
        ...prev,
        boards: prev.boards.map((b) => (b.id === boardId ? updater(b) : b))
      }));
    },
    [commitWorkspace]
  );

  // 新建：最左插入空白列 + 旧列平滑右移 -> 自动进入新建项详细页
  const handleCreateNew = useCallback(() => {
    setCtxTarget(null);
    setFollowupTarget(null);
    if (viewArchive) setViewArchive(false);

    const newId = createId('b');
    const nowIso = new Date().toISOString();
    const defaultCatId =
      activeCategoryId !== 'ALL'
        ? activeCategoryId
        : workspace.categories[0]?.id ?? 'cat_default';

    const newBoard: BoardItem = {
      id: newId,
      workspaceId: workspace.workspaceId,
      title: '',
      categoryId: defaultCatId,
      archived: false,
      startDate: '',
      ddlDate: '',
      statusOverride: 'auto',
      needSync: false,
      syncSummary: '',
      collapsed: false,
      deliverables: '',
      notes: '',
      createdAt: nowIso,
      updatedAt: nowIso,
      nodes: [
        {
          id: createId('n'),
          name: '',
          dueDate: '',
          followup: '',
          followupUpdatedAt: nowIso,
          done: false
        }
      ]
    };

    setEnteringBoardId(newId);
    setFlipTrigger((v) => v + 1);
    commitWorkspace((prev) => ({
      ...prev,
      boards: [newBoard, ...prev.boards]
    }));

    window.setTimeout(() => {
      setEnteringBoardId(null);
      setDetailState({ boardId: newId, autoFocusTitle: true });
    }, 460);
  }, [viewArchive, activeCategoryId, workspace.categories, workspace.workspaceId, commitWorkspace]);

  const handleCloseDetail = useCallback(() => {
    if (!detailState) return;
    const closedId = detailState.boardId;
    setDetailState(null);
    setHighlightBoardId(closedId);
    window.setTimeout(() => setHighlightBoardId(null), 1100);
  }, [detailState]);

  const handleFocusBoard = useCallback(
    (boardId: string) => {
      setViewArchive(false);
      setActiveCategoryId('ALL');
      patchBoard(boardId, (b) => (b.collapsed ? { ...b, collapsed: false } : b));
      setHighlightBoardId(boardId);
      window.setTimeout(() => setHighlightBoardId(null), 1400);
    },
    [patchBoard]
  );

  const handleToggleCollapse = useCallback(
    (boardId: string) => {
      setCtxTarget(null);
      setFollowupTarget(null);
      patchBoard(boardId, (b) => ({ ...b, collapsed: !b.collapsed }));
    },
    [patchBoard]
  );

  const handleToggleAllCollapse = useCallback(() => {
    setCtxTarget(null);
    setFollowupTarget(null);
    const visibleIds = new Set(visibleBoards.map((b) => b.id));
    const anyExpanded = visibleBoards.some((b) => !b.collapsed);
    commitWorkspace((prev) => ({
      ...prev,
      boards: prev.boards.map((b) =>
        visibleIds.has(b.id) ? { ...b, collapsed: anyExpanded } : b
      )
    }));
  }, [visibleBoards, commitWorkspace]);

  const handleToggleNodeDone = useCallback(
    (boardId: string, nodeId: string) => {
      const nowIso = new Date().toISOString();
      patchBoard(boardId, (b) => ({
        ...b,
        updatedAt: nowIso,
        nodes: b.nodes.map((n) => (n.id === nodeId ? { ...n, done: !n.done } : n))
      }));
      notify('节点进度已更新（自动保存）');
    },
    [patchBoard, notify]
  );

  const handleToggleSubNodeDone = useCallback(
    (boardId: string, nodeId: string, subId: string) => {
      const nowIso = new Date().toISOString();
      patchBoard(boardId, (b) => ({
        ...b,
        updatedAt: nowIso,
        nodes: b.nodes.map((n) => {
          if (n.id !== nodeId) return n;
          return {
            ...n,
            subNodes: (n.subNodes ?? []).map((s) =>
              s.id === subId ? { ...s, done: !s.done } : s
            )
          };
        })
      }));
    },
    [patchBoard]
  );

  const handleToggleNodeWatch = useCallback(
    (boardId: string, nodeId: string) => {
      const targetBoard = workspace.boards.find((b) => b.id === boardId);
      const targetNode = targetBoard?.nodes.find((n) => n.id === nodeId);
      const nextVal = !targetNode?.needWatch;
      patchBoard(boardId, (b) => ({
        ...b,
        updatedAt: new Date().toISOString(),
        nodes: b.nodes.map((n) => (n.id === nodeId ? { ...n, needWatch: nextVal } : n))
      }));
      notify(nextVal ? '已将该节点加入首页「需盯进度」' : '已从首页「需盯进度」移出');
    },
    [workspace.boards, patchBoard, notify]
  );

  const handleToggleSubNodeWatch = useCallback(
    (boardId: string, nodeId: string, subId: string) => {
      const targetBoard = workspace.boards.find((b) => b.id === boardId);
      const targetNode = targetBoard?.nodes.find((n) => n.id === nodeId);
      const targetSub = targetNode?.subNodes?.find((s) => s.id === subId);
      const nextVal = !targetSub?.needWatch;
      patchBoard(boardId, (b) => ({
        ...b,
        updatedAt: new Date().toISOString(),
        nodes: b.nodes.map((n) =>
          n.id === nodeId
            ? {
                ...n,
                subNodes: (n.subNodes ?? []).map((s) =>
                  s.id === subId ? { ...s, needWatch: nextVal } : s
                )
              }
            : n
        )
      }));
      notify(nextVal ? '已将该小交付加入首页「需盯进度」' : '已从首页「需盯进度」移出');
    },
    [workspace.boards, patchBoard, notify]
  );

  const handleClearNeedWatch = useCallback(
    (boardId?: string, nodeId?: string, subId?: string, quickTaskId?: string) => {
      const nowIso = new Date().toISOString();
      if (quickTaskId) {
        commitWorkspace((prev) => ({
          ...prev,
          quickTasks: (prev.quickTasks ?? []).map((t) =>
            t.id === quickTaskId
              ? {
                  ...t,
                  needWatch: false,
                  dueDate: t.needWatch ? t.dueDate : '',
                  updatedAt: nowIso
                }
              : t
          )
        }));
        notify('已移出首页「需盯进度」');
        return;
      }
      if (!boardId) return;
      if (nodeId && subId) {
        patchBoard(boardId, (b) => ({
          ...b,
          updatedAt: nowIso,
          nodes: b.nodes.map((n) =>
            n.id === nodeId
              ? {
                  ...n,
                  subNodes: (n.subNodes ?? []).map((s) =>
                    s.id === subId ? { ...s, needWatch: false } : s
                  )
                }
              : n
          )
        }));
      } else if (nodeId) {
        patchBoard(boardId, (b) => ({
          ...b,
          updatedAt: nowIso,
          nodes: b.nodes.map((n) => (n.id === nodeId ? { ...n, needWatch: false } : n))
        }));
      }
      notify('已移出首页「需盯进度」');
    },
    [commitWorkspace, patchBoard, notify]
  );

  const handleToggleNodeSync = useCallback(
    (boardId: string, nodeId: string) => {
      const targetBoard = workspace.boards.find((b) => b.id === boardId);
      const targetNode = targetBoard?.nodes.find((n) => n.id === nodeId);
      const nextVal = !targetNode?.needSync;
      patchBoard(boardId, (b) => ({
        ...b,
        updatedAt: new Date().toISOString(),
        nodes: b.nodes.map((n) => (n.id === nodeId ? { ...n, needSync: nextVal } : n))
      }));
      notify(nextVal ? '已将该节点加入首页「需同步信息」' : '已从首页「需同步信息」移出');
    },
    [workspace.boards, patchBoard, notify]
  );

  const handleSetSubNodeDueDate = useCallback(
    (boardId: string, nodeId: string, subId: string, dueDate: string) => {
      patchBoard(boardId, (b) => ({
        ...b,
        updatedAt: new Date().toISOString(),
        nodes: b.nodes.map((n) =>
          n.id === nodeId
            ? {
                ...n,
                subNodes: (n.subNodes ?? []).map((s) =>
                  s.id === subId ? { ...s, dueDate } : s
                )
              }
            : n
        )
      }));
      notify(dueDate ? `小交付时间点已设为 ${dueDate}` : '已清除小交付时间点');
    },
    [patchBoard, notify]
  );

  const handleToggleSubNodeSync = useCallback(
    (boardId: string, nodeId: string, subId: string) => {
      const targetBoard = workspace.boards.find((b) => b.id === boardId);
      const targetNode = targetBoard?.nodes.find((n) => n.id === nodeId);
      const targetSub = targetNode?.subNodes?.find((s) => s.id === subId);
      const nextVal = !targetSub?.needSync;
      patchBoard(boardId, (b) => ({
        ...b,
        updatedAt: new Date().toISOString(),
        nodes: b.nodes.map((n) =>
          n.id === nodeId
            ? {
                ...n,
                subNodes: (n.subNodes ?? []).map((s) =>
                  s.id === subId ? { ...s, needSync: nextVal } : s
                )
              }
            : n
        )
      }));
      notify(nextVal ? '已将该小交付加入首页「需同步信息」' : '已从首页「需同步信息」移出');
    },
    [workspace.boards, patchBoard, notify]
  );

  const handleClearNeedSync = useCallback(
    (boardId?: string, nodeId?: string, subId?: string, quickTaskId?: string) => {
      const nowIso = new Date().toISOString();
      if (quickTaskId) {
        commitWorkspace((prev) => ({
          ...prev,
          quickTasks: (prev.quickTasks ?? []).map((t) =>
            t.id === quickTaskId ? { ...t, needSync: false, updatedAt: nowIso } : t
          )
        }));
        notify('已标记为已同步并移出首页');
        return;
      }
      if (!boardId) return;
      if (nodeId && subId) {
        patchBoard(boardId, (b) => ({
          ...b,
          updatedAt: nowIso,
          nodes: b.nodes.map((n) =>
            n.id === nodeId
              ? {
                  ...n,
                  subNodes: (n.subNodes ?? []).map((s) =>
                    s.id === subId ? { ...s, needSync: false } : s
                  )
                }
              : n
          )
        }));
      } else if (nodeId) {
        patchBoard(boardId, (b) => ({
          ...b,
          updatedAt: nowIso,
          nodes: b.nodes.map((n) => (n.id === nodeId ? { ...n, needSync: false } : n))
        }));
      } else {
        patchBoard(boardId, (b) => ({ ...b, needSync: false, updatedAt: nowIso }));
      }
      notify('已标记为已同步并移出首页');
    },
    [commitWorkspace, patchBoard, notify]
  );

  // ===== 随手小事（速记）操作 =====
  const quickTasks = workspace.quickTasks ?? [];

  const handleAddQuickTask = useCallback(
    (title: string) => {
      const trimmed = title.trim();
      if (!trimmed) return;
      const nowIso = new Date().toISOString();
      const nextTask: QuickTask = {
        id: createId('qt'),
        title: trimmed,
        done: false,
        createdAt: nowIso,
        updatedAt: nowIso
      };
      commitWorkspace((prev) => ({
        ...prev,
        quickTasks: [nextTask, ...(prev.quickTasks ?? [])]
      }));
    },
    [commitWorkspace]
  );

  const handleToggleQuickTaskDone = useCallback(
    (taskId: string) => {
      const nowIso = new Date().toISOString();
      commitWorkspace((prev) => ({
        ...prev,
        quickTasks: (prev.quickTasks ?? []).map((t) =>
          t.id === taskId ? { ...t, done: !t.done, updatedAt: nowIso } : t
        )
      }));
    },
    [commitWorkspace]
  );

  const handleToggleQuickTaskWatch = useCallback(
    (taskId: string) => {
      const target = (workspace.quickTasks ?? []).find((t) => t.id === taskId);
      const nextVal = !target?.needWatch;
      const nowIso = new Date().toISOString();
      commitWorkspace((prev) => ({
        ...prev,
        quickTasks: (prev.quickTasks ?? []).map((t) =>
          t.id === taskId ? { ...t, needWatch: nextVal, updatedAt: nowIso } : t
        )
      }));
      notify(nextVal ? '已转到「需要盯的进度」' : '已移出「需要盯的进度」');
    },
    [workspace.quickTasks, commitWorkspace, notify]
  );

  const handleToggleQuickTaskSync = useCallback(
    (taskId: string) => {
      const target = (workspace.quickTasks ?? []).find((t) => t.id === taskId);
      const nextVal = !target?.needSync;
      const nowIso = new Date().toISOString();
      commitWorkspace((prev) => ({
        ...prev,
        quickTasks: (prev.quickTasks ?? []).map((t) =>
          t.id === taskId ? { ...t, needSync: nextVal, updatedAt: nowIso } : t
        )
      }));
      notify(nextVal ? '已转到「需要同步的信息」' : '已移出「需要同步的信息」');
    },
    [workspace.quickTasks, commitWorkspace, notify]
  );

  const handleUpdateQuickTaskFollowup = useCallback(
    (taskId: string, value: string) => {
      const nowIso = new Date().toISOString();
      commitWorkspace((prev) => ({
        ...prev,
        quickTasks: (prev.quickTasks ?? []).map((t) =>
          t.id === taskId
            ? { ...t, followup: value, followupUpdatedAt: nowIso, updatedAt: nowIso }
            : t
        )
      }));
    },
    [commitWorkspace]
  );

  const handleSetQuickTaskDueDate = useCallback(
    (taskId: string, dueDate: string) => {
      const nowIso = new Date().toISOString();
      commitWorkspace((prev) => ({
        ...prev,
        quickTasks: (prev.quickTasks ?? []).map((t) =>
          t.id === taskId ? { ...t, dueDate, updatedAt: nowIso } : t
        )
      }));
      notify(dueDate ? `截止日已设为 ${dueDate}` : '已清除截止日');
    },
    [commitWorkspace, notify]
  );

  const handleCommitRenameQuickTask = useCallback(
    (taskId: string, title: string) => {
      setRenamingQuickTaskId(null);
      const trimmed = title.trim();
      if (!trimmed) return;
      const nowIso = new Date().toISOString();
      commitWorkspace((prev) => ({
        ...prev,
        quickTasks: (prev.quickTasks ?? []).map((t) =>
          t.id === taskId ? { ...t, title: trimmed, updatedAt: nowIso } : t
        )
      }));
      notify('已重命名（自动保存）');
    },
    [commitWorkspace, notify]
  );

  const handleReorderQuickTasks = useCallback(
    (fromId: string, toId: string) => {
      if (fromId === toId) return;
      commitWorkspace((prev) => {
        const list = [...(prev.quickTasks ?? [])];
        const fromIdx = list.findIndex((t) => t.id === fromId);
        const toIdx = list.findIndex((t) => t.id === toId);
        if (fromIdx === -1 || toIdx === -1) return prev;
        const [moved] = list.splice(fromIdx, 1);
        list.splice(toIdx, 0, moved);
        return { ...prev, quickTasks: list };
      });
    },
    [commitWorkspace]
  );

  const handleMoveQuickTaskOrder = useCallback(
    (taskId: string, dir: -1 | 1) => {
      const list = [
        ...(workspace.quickTasks ?? []).filter((t) => !t.done),
        ...(workspace.quickTasks ?? []).filter((t) => t.done)
      ];
      const idx = list.findIndex((t) => t.id === taskId);
      const target = list[idx + dir];
      if (!target) return;
      handleReorderQuickTasks(taskId, target.id);
    },
    [workspace.quickTasks, handleReorderQuickTasks]
  );

  const handleClearDoneQuickTasks = useCallback(() => {
    const doneTasks = (workspace.quickTasks ?? []).filter((t) => t.done);
    if (!doneTasks.length) return;
    const prevTasks = workspace.quickTasks ?? [];
    commitWorkspace((prev) => ({
      ...prev,
      quickTasks: (prev.quickTasks ?? []).filter((t) => !t.done)
    }));
    notify(`已清理 ${doneTasks.length} 条已完成小事`, () => {
      commitWorkspace((prev) => ({ ...prev, quickTasks: prevTasks }));
    });
  }, [workspace.quickTasks, commitWorkspace, notify]);

  const handleDeleteQuickTask = useCallback(
    (taskId: string) => {
      const list = workspace.quickTasks ?? [];
      const idx = list.findIndex((t) => t.id === taskId);
      if (idx === -1) return;
      const removed = list[idx];
      commitWorkspace((prev) => ({
        ...prev,
        quickTasks: (prev.quickTasks ?? []).filter((t) => t.id !== taskId)
      }));
      notify(`已删除「${removed.title}」`, () => {
        commitWorkspace((prev) => {
          const next = [...(prev.quickTasks ?? [])];
          next.splice(Math.min(idx, next.length), 0, removed);
          return { ...prev, quickTasks: next };
        });
      });
    },
    [workspace.quickTasks, commitWorkspace, notify]
  );

  const handleDropToBriefBox = useCallback(
    (payload: FlosDragPayload, targetBox: BriefBoxKind) => {
      const nowIso = new Date().toISOString();
      const fromBox = payload.fromBox;

      // 1. 来源是「随手小事」（来自随手小事栏或来自需盯/需同步中的小事条目）
      if (payload.quickTaskId) {
        const taskId = payload.quickTaskId;
        const task = (workspace.quickTasks ?? []).find((t) => t.id === taskId);
        if (!task) return;

        if (targetBox === 'watch') {
          commitWorkspace((prev) => ({
            ...prev,
            quickTasks: (prev.quickTasks ?? []).map((t) =>
              t.id === taskId
                ? {
                    ...t,
                    done: false,
                    needWatch: true,
                    needSync: fromBox === 'sync' ? false : t.needSync,
                    updatedAt: nowIso
                  }
                : t
            )
          }));
          notify(
            fromBox === 'sync'
              ? `已将「${task.title}」移至「需要盯的进度」`
              : `已将「${task.title}」加入「需要盯的进度」`
          );
          return;
        }

        if (targetBox === 'sync') {
          commitWorkspace((prev) => ({
            ...prev,
            quickTasks: (prev.quickTasks ?? []).map((t) =>
              t.id === taskId
                ? {
                    ...t,
                    needSync: true,
                    needWatch: fromBox === 'watch' ? false : t.needWatch,
                    updatedAt: nowIso
                  }
                : t
            )
          }));
          notify(
            fromBox === 'watch'
              ? `已将「${task.title}」移至「需要同步的信息」`
              : `已将「${task.title}」加入「需要同步的信息」`
          );
          return;
        }

        if (targetBox === 'quick') {
          commitWorkspace((prev) => ({
            ...prev,
            quickTasks: (prev.quickTasks ?? []).map((t) =>
              t.id === taskId
                ? {
                    ...t,
                    needWatch: fromBox === 'watch' ? false : t.needWatch,
                    needSync: fromBox === 'sync' ? false : t.needSync,
                    updatedAt: nowIso
                  }
                : t
            )
          }));
          notify(`已将「${task.title}」移回「随手小事」`);
          return;
        }
        return;
      }

      // 2. 来源是项目 / 阶段节点 / 小交付
      if (!payload.boardId) return;
      const board = workspace.boards.find((b) => b.id === payload.boardId);
      if (!board) return;
      const node = payload.nodeId ? board.nodes.find((n) => n.id === payload.nodeId) : undefined;
      const sub =
        node && payload.subId ? node.subNodes?.find((s) => s.id === payload.subId) : undefined;

      const itemLabel = sub
        ? `${board.title || '未命名'} · ${sub.name}`
        : node
        ? `${board.title || '未命名'} · ${node.name}`
        : board.title || '未命名项目';

      // 2A. 拖到「随手小事」：新建对应随手小事（若是来自需盯/需同步的框间移动，同时移出原框）
      if (targetBox === 'quick') {
        const newTask: QuickTask = {
          id: createId('qt'),
          title: itemLabel,
          done: false,
          dueDate: sub?.dueDate || node?.dueDate || board.ddlDate || '',
          followup:
            sub?.followup?.trim() || node?.followup?.trim() || board.syncSummary?.trim() || '',
          followupUpdatedAt: nowIso,
          createdAt: nowIso,
          updatedAt: nowIso
        };

        commitWorkspace((prev) => ({
          ...prev,
          quickTasks: [newTask, ...(prev.quickTasks ?? [])],
          boards:
            fromBox === 'watch' || fromBox === 'sync'
              ? prev.boards.map((b) => {
                  if (b.id !== board.id) return b;
                  if (sub && node) {
                    return {
                      ...b,
                      updatedAt: nowIso,
                      nodes: b.nodes.map((n) =>
                        n.id === node.id
                          ? {
                              ...n,
                              subNodes: (n.subNodes ?? []).map((s) =>
                                s.id === sub.id
                                  ? {
                                      ...s,
                                      needWatch: fromBox === 'watch' ? false : s.needWatch,
                                      needSync: fromBox === 'sync' ? false : s.needSync
                                    }
                                  : s
                              )
                            }
                          : n
                      )
                    };
                  }
                  if (node) {
                    return {
                      ...b,
                      updatedAt: nowIso,
                      nodes: b.nodes.map((n) =>
                        n.id === node.id
                          ? {
                              ...n,
                              needWatch: fromBox === 'watch' ? false : n.needWatch,
                              needSync: fromBox === 'sync' ? false : n.needSync
                            }
                          : n
                      )
                    };
                  }
                  return {
                    ...b,
                    needSync: fromBox === 'sync' ? false : b.needSync,
                    updatedAt: nowIso
                  };
                })
              : prev.boards
        }));
        notify(
          fromBox
            ? `已将「${itemLabel}」移至「随手小事」`
            : `已将「${itemLabel}」加入「随手小事」`
        );
        return;
      }

      // 2B. 拖到「需要盯的进度」
      if (targetBox === 'watch') {
        if (sub && node) {
          patchBoard(board.id, (b) => ({
            ...b,
            updatedAt: nowIso,
            nodes: b.nodes.map((n) => {
              if (n.id !== node.id) return n;
              const nextSubs = (n.subNodes ?? []).map((s) =>
                s.id === sub.id
                  ? {
                      ...s,
                      done: false,
                      needWatch: true,
                      needSync: fromBox === 'sync' ? false : s.needSync
                    }
                  : s
              );
              return { ...n, subNodes: nextSubs };
            })
          }));
        } else if (node) {
          patchBoard(board.id, (b) => ({
            ...b,
            updatedAt: nowIso,
            nodes: b.nodes.map((n) =>
              n.id === node.id
                ? {
                    ...n,
                    done: false,
                    needWatch: true,
                    needSync: fromBox === 'sync' ? false : n.needSync
                  }
                : n
            )
          }));
        } else {
          const targetNode =
            board.nodes.find((n) => !isNodeCompleted(n) && n.name.trim()) ??
            board.nodes.find((n) => n.name.trim());
          patchBoard(board.id, (b) => ({
            ...b,
            needSync: fromBox === 'sync' ? false : b.needSync,
            statusOverride: targetNode ? b.statusOverride : 'yellow',
            updatedAt: nowIso,
            nodes: targetNode
              ? b.nodes.map((n) =>
                  n.id === targetNode.id ? { ...n, done: false, needWatch: true } : n
                )
              : b.nodes
          }));
        }
        notify(
          fromBox === 'sync'
            ? `已将「${itemLabel}」移至「需要盯的进度」`
            : `已将「${itemLabel}」加入「需要盯的进度」`
        );
        return;
      }

      // 2C. 拖到「需要同步的信息」
      if (targetBox === 'sync') {
        if (sub && node) {
          patchBoard(board.id, (b) => ({
            ...b,
            updatedAt: nowIso,
            nodes: b.nodes.map((n) =>
              n.id === node.id
                ? {
                    ...n,
                    subNodes: (n.subNodes ?? []).map((s) =>
                      s.id === sub.id
                        ? {
                            ...s,
                            needSync: true,
                            needWatch: fromBox === 'watch' ? false : s.needWatch
                          }
                        : s
                    )
                  }
                : n
            )
          }));
        } else if (node) {
          patchBoard(board.id, (b) => ({
            ...b,
            updatedAt: nowIso,
            nodes: b.nodes.map((n) =>
              n.id === node.id
                ? {
                    ...n,
                    needSync: true,
                    needWatch: fromBox === 'watch' ? false : n.needWatch
                  }
                : n
            )
          }));
        } else {
          patchBoard(board.id, (b) => ({
            ...b,
            needSync: true,
            updatedAt: nowIso
          }));
        }
        notify(
          fromBox === 'watch'
            ? `已将「${itemLabel}」移至「需要同步的信息」`
            : `已将「${itemLabel}」加入「需要同步的信息」`
        );
      }
    },
    [workspace.quickTasks, workspace.boards, commitWorkspace, patchBoard, notify]
  );

  const handleMoveQuickTaskToBoard = useCallback(
    (taskId: string, boardId: string, nodeId?: string) => {
      const task = (workspace.quickTasks ?? []).find((t) => t.id === taskId);
      const board = workspace.boards.find((b) => b.id === boardId);
      if (!task || !board) return;

      const nowIso = new Date().toISOString();
      const prevQuickTasks = workspace.quickTasks ?? [];
      const prevBoard = board;
      const targetNode = nodeId ? board.nodes.find((n) => n.id === nodeId) : undefined;

      if (targetNode) {
        const newSub = {
          id: createId('sub'),
          name: task.title,
          done: task.done,
          dueDate: task.dueDate || '',
          followup: task.followup || '',
          followupUpdatedAt: task.followupUpdatedAt || nowIso,
          needWatch: Boolean(task.needWatch),
          needSync: Boolean(task.needSync)
        };
        commitWorkspace((prev) => ({
          ...prev,
          quickTasks: (prev.quickTasks ?? []).filter((t) => t.id !== taskId),
          boards: prev.boards.map((b) => {
            if (b.id !== boardId) return b;
            return {
              ...b,
              updatedAt: nowIso,
              nodes: b.nodes.map((n) => {
                if (n.id !== targetNode.id) return n;
                const existing = n.subNodes ?? [];
                const realSubs = existing.filter((s) => s.name.trim().length > 0);
                const blankSubs = existing.filter((s) => !s.name.trim());
                return {
                  ...n,
                  subNodes: [...realSubs, newSub, ...blankSubs]
                };
              })
            };
          })
        }));
        setHighlightBoardId(boardId);
        window.setTimeout(() => setHighlightBoardId(null), 1200);
        notify(
          `已将「${task.title}」移入「${board.title || '未命名'} · ${targetNode.name}」为子项`,
          () => {
            commitWorkspace((prev) => ({
              ...prev,
              quickTasks: prevQuickTasks,
              boards: prev.boards.map((b) => (b.id === boardId ? prevBoard : b))
            }));
          }
        );
        return;
      }

      const newNode = {
        id: createId('n'),
        name: task.title,
        dueDate: task.dueDate || '',
        followup: task.followup || '',
        followupUpdatedAt: task.followupUpdatedAt || nowIso,
        done: task.done,
        needWatch: Boolean(task.needWatch),
        needSync: Boolean(task.needSync)
      };

      commitWorkspace((prev) => ({
        ...prev,
        quickTasks: (prev.quickTasks ?? []).filter((t) => t.id !== taskId),
        boards: prev.boards.map((b) => {
          if (b.id !== boardId) return b;
          const realNodes = b.nodes.filter((n) => n.name.trim().length > 0);
          const blankNodes = b.nodes.filter((n) => !n.name.trim());
          return {
            ...b,
            updatedAt: nowIso,
            nodes: [...realNodes, newNode, ...blankNodes]
          };
        })
      }));
      setHighlightBoardId(boardId);
      window.setTimeout(() => setHighlightBoardId(null), 1200);
      notify(`已将「${task.title}」移入项目「${board.title || '未命名'}」`, () => {
        commitWorkspace((prev) => ({
          ...prev,
          quickTasks: prevQuickTasks,
          boards: prev.boards.map((b) => (b.id === boardId ? prevBoard : b))
        }));
      });
    },
    [workspace.quickTasks, workspace.boards, commitWorkspace, notify]
  );

  const handlePromoteQuickTask = useCallback(
    (taskId: string) => {
      const task = (workspace.quickTasks ?? []).find((t) => t.id === taskId);
      if (!task) return;
      setCtxTarget(null);
      setFollowupTarget(null);
      if (viewArchive) setViewArchive(false);

      const newId = createId('b');
      const nowIso = new Date().toISOString();
      const defaultCatId =
        activeCategoryId !== 'ALL'
          ? activeCategoryId
          : workspace.categories[0]?.id ?? 'cat_default';

      const newBoard: BoardItem = {
        id: newId,
        workspaceId: workspace.workspaceId,
        title: task.title,
        categoryId: defaultCatId,
        archived: false,
        startDate: '',
        ddlDate: task.dueDate ?? '',
        statusOverride: 'auto',
        needSync: Boolean(task.needSync),
        syncSummary: '',
        collapsed: false,
        deliverables: '',
        notes: '',
        createdAt: nowIso,
        updatedAt: nowIso,
        nodes: [
          {
            id: createId('n'),
            name: '当前推进',
            dueDate: task.dueDate ?? '',
            followup: task.followup ?? '',
            followupUpdatedAt: task.followupUpdatedAt ?? nowIso,
            done: false,
            needWatch: Boolean(task.needWatch)
          }
        ]
      };

      setEnteringBoardId(newId);
      setFlipTrigger((v) => v + 1);
      commitWorkspace((prev) => ({
        ...prev,
        quickTasks: (prev.quickTasks ?? []).filter((t) => t.id !== taskId),
        boards: [newBoard, ...prev.boards]
      }));
      notify(`已将「${task.title}」转为正式项目`);
      window.setTimeout(() => {
        setEnteringBoardId(null);
        setDetailState({ boardId: newId, autoFocusTitle: false });
      }, 360);
    },
    [workspace.quickTasks, workspace.categories, workspace.workspaceId, viewArchive, activeCategoryId, commitWorkspace, notify]
  );

  const handleAdvanceCycle = useCallback(
    (boardId: string) => {
      const target = workspace.boards.find((b) => b.id === boardId);
      if (!target || !target.recurrence || target.recurrence.frequency === 'none') return;
      const snapshotBefore = target;
      const nextBoard = advanceBoardToNextCycle(target);
      patchBoard(boardId, () => nextBoard);
      notify(`已完成本期，已自动顺延至下期（${nextBoard.ddlDate}）`, () => {
        patchBoard(boardId, () => snapshotBefore);
      });
    },
    [workspace.boards, patchBoard, notify]
  );

  const handleUpdateFollowup = useCallback(
    (boardId: string, nodeId: string, value: string, subId?: string) => {
      const nowIso = new Date().toISOString();
      patchBoard(boardId, (b) => {
        if (subId) {
          return {
            ...b,
            updatedAt: nowIso,
            nodes: b.nodes.map((n) =>
              n.id === nodeId
                ? {
                    ...n,
                    subNodes: (n.subNodes ?? []).map((s) =>
                      s.id === subId
                        ? { ...s, followup: value, followupUpdatedAt: nowIso }
                        : s
                    )
                  }
                : n
            )
          };
        }
        if (!b.nodes.length) {
          return {
            ...b,
            updatedAt: nowIso,
            nodes: [
              {
                id: createId('n'),
                name: '当前推进',
                dueDate: '',
                followup: value,
                followupUpdatedAt: nowIso,
                done: false
              }
            ]
          };
        }
        const hasTarget = b.nodes.some((n) => n.id === nodeId);
        return {
          ...b,
          updatedAt: nowIso,
          nodes: b.nodes.map((n, idx) =>
            (hasTarget ? n.id === nodeId : idx === 0)
              ? { ...n, followup: value, followupUpdatedAt: nowIso }
              : n
          )
        };
      });
    },
    [patchBoard]
  );

  const handleSetStatusOverride = useCallback(
    (boardId: string, override: HealthOverride) => {
      patchBoard(boardId, (b) => ({
        ...b,
        statusOverride: override,
        updatedAt: new Date().toISOString()
      }));
      notify(override === 'auto' ? '已恢复按 DDL 与进度自动变色' : '状态色已更新（自动保存）');
    },
    [patchBoard, notify]
  );

  const handleAddCategory = useCallback(
    (name: string) => {
      const exists = workspace.categories.find((c) => c.name === name);
      if (exists) {
        setViewArchive(false);
        setActiveCategoryId(exists.id);
        return;
      }
      const newCatId = createId('cat');
      commitWorkspace((prev) => ({
        ...prev,
        categories: [
          ...prev.categories,
          { id: newCatId, workspaceId: prev.workspaceId, name, order: prev.categories.length }
        ]
      }));
      setViewArchive(false);
      setActiveCategoryId(newCatId);
      notify(`已新建分类「${name}」`);
    },
    [workspace.categories, commitWorkspace, notify]
  );

  const handleCommitRenameCategory = useCallback(
    (catId: string, newName: string) => {
      const trimmed = newName.trim();
      setRenamingCategoryId(null);
      if (!trimmed) return;
      const dup = workspace.categories.find((c) => c.name === trimmed && c.id !== catId);
      if (dup) {
        notify('已有同名分类');
        return;
      }
      commitWorkspace((prev) => ({
        ...prev,
        categories: prev.categories.map((c) => (c.id === catId ? { ...c, name: trimmed } : c))
      }));
      notify(`分类已重命名为「${trimmed}」`);
    },
    [workspace.categories, commitWorkspace, notify]
  );

  const handleDeleteCategory = useCallback(
    (catId: string) => {
      if (workspace.categories.length <= 1) {
        notify('至少保留一个分类');
        return;
      }
      const removed = workspace.categories.find((c) => c.id === catId);
      const fallback = workspace.categories.find((c) => c.id !== catId);
      if (!removed || !fallback) return;

      commitWorkspace((prev) => ({
        ...prev,
        categories: prev.categories.filter((c) => c.id !== catId),
        boards: prev.boards.map((b) =>
          b.categoryId === catId ? { ...b, categoryId: fallback.id } : b
        )
      }));
      if (activeCategoryId === catId) setActiveCategoryId('ALL');
      notify(`已删除分类「${removed.name}」，旗下项目移至「${fallback.name}」`);
    },
    [workspace.categories, activeCategoryId, commitWorkspace, notify]
  );

  const handleMoveCategory = useCallback(
    (boardId: string, catId: string) => {
      const cat = workspace.categories.find((c) => c.id === catId);
      patchBoard(boardId, (b) => ({ ...b, categoryId: catId, updatedAt: new Date().toISOString() }));
      if (cat) notify(`已移动到分类「${cat.name}」`);
    },
    [workspace.categories, patchBoard, notify]
  );

  const handleReorderCategories = useCallback(
    (fromCatId: string, toCatId: string) => {
      if (fromCatId === toCatId) return;
      commitWorkspace((prev) => {
        const list = [...prev.categories];
        const fromIdx = list.findIndex((c) => c.id === fromCatId);
        const toIdx = list.findIndex((c) => c.id === toCatId);
        if (fromIdx === -1 || toIdx === -1) return prev;
        const [moved] = list.splice(fromIdx, 1);
        list.splice(toIdx, 0, moved);
        return {
          ...prev,
          categories: list.map((c, idx) => ({ ...c, order: idx }))
        };
      });
    },
    [commitWorkspace]
  );

  const handleMoveCategoryOrder = useCallback(
    (catId: string, dir: -1 | 1) => {
      commitWorkspace((prev) => {
        const list = [...prev.categories];
        const idx = list.findIndex((c) => c.id === catId);
        const nextIdx = idx + dir;
        if (idx === -1 || nextIdx < 0 || nextIdx >= list.length) return prev;
        const [moved] = list.splice(idx, 1);
        list.splice(nextIdx, 0, moved);
        return { ...prev, categories: list.map((c, i) => ({ ...c, order: i })) };
      });
    },
    [commitWorkspace]
  );

  const handleReorderBoards = useCallback(
    (fromBoardId: string, toBoardId: string) => {
      if (fromBoardId === toBoardId) return;
      setFlipTrigger((v) => v + 1);
      commitWorkspace((prev) => {
        const list = [...prev.boards];
        const fromIdx = list.findIndex((b) => b.id === fromBoardId);
        const toIdx = list.findIndex((b) => b.id === toBoardId);
        if (fromIdx === -1 || toIdx === -1) return prev;
        const [moved] = list.splice(fromIdx, 1);
        list.splice(toIdx, 0, moved);
        return { ...prev, boards: list };
      });
    },
    [commitWorkspace]
  );

  const handleMoveBoardOrder = useCallback(
    (boardId: string, dir: -1 | 1) => {
      const idxInVisible = visibleBoards.findIndex((b) => b.id === boardId);
      const targetVisible = visibleBoards[idxInVisible + dir];
      if (!targetVisible) return;
      handleReorderBoards(boardId, targetVisible.id);
    },
    [visibleBoards, handleReorderBoards]
  );

  const handleReorderNodes = useCallback(
    (boardId: string, fromNodeId: string, toNodeId: string) => {
      if (fromNodeId === toNodeId) return;
      patchBoard(boardId, (b) => {
        const list = [...b.nodes];
        const fromIdx = list.findIndex((n) => n.id === fromNodeId);
        const toIdx = list.findIndex((n) => n.id === toNodeId);
        if (fromIdx === -1 || toIdx === -1) return b;
        const [moved] = list.splice(fromIdx, 1);
        list.splice(toIdx, 0, moved);
        return { ...b, updatedAt: new Date().toISOString(), nodes: list };
      });
    },
    [patchBoard]
  );

  const handleMoveNodeOrder = useCallback(
    (boardId: string, nodeId: string, dir: -1 | 1) => {
      const board = workspace.boards.find((b) => b.id === boardId);
      if (!board) return;
      const validNodes = board.nodes.filter((n) => n.name.trim().length > 0);
      const idx = validNodes.findIndex((n) => n.id === nodeId);
      const target = validNodes[idx + dir];
      if (!target) return;
      handleReorderNodes(boardId, nodeId, target.id);
    },
    [workspace.boards, handleReorderNodes]
  );

  const handleToggleArchive = useCallback(
    (boardId: string) => {
      const target = workspace.boards.find((b) => b.id === boardId);
      if (!target) return;
      const nextArchived = !target.archived;
      patchBoard(boardId, (b) => ({ ...b, archived: nextArchived, updatedAt: new Date().toISOString() }));
      if (detailState?.boardId === boardId) setDetailState(null);
      notify(
        nextArchived
          ? `已归档「${target.title || '未命名'}」`
          : `已恢复「${target.title || '未命名'}」至主看板`,
        () => {
          patchBoard(boardId, (b) => ({ ...b, archived: !nextArchived }));
        }
      );
    },
    [workspace.boards, detailState, patchBoard, notify]
  );

  const handleDeleteBoard = useCallback(
    (boardId: string) => {
      const idx = workspace.boards.findIndex((b) => b.id === boardId);
      if (idx === -1) return;
      const removed = workspace.boards[idx];
      commitWorkspace((prev) => ({
        ...prev,
        boards: prev.boards.filter((b) => b.id !== boardId)
      }));
      notify(`已删除「${removed.title || '未命名'}」`, () => {
        commitWorkspace((prev) => {
          const next = [...prev.boards];
          next.splice(Math.min(idx, next.length), 0, removed);
          return { ...prev, boards: next };
        });
      });
    },
    [workspace.boards, commitWorkspace, notify]
  );

  const handleCommitRenameBoard = useCallback(
    (boardId: string, name: string) => {
      setRenamingBoardId(null);
      const trimmed = name.trim();
      if (!trimmed) return;
      patchBoard(boardId, (b) => ({ ...b, title: trimmed, updatedAt: new Date().toISOString() }));
      notify('项目名已更新（自动保存）');
    },
    [patchBoard, notify]
  );

  const handleCommitRenameNode = useCallback(
    (boardId: string, nodeId: string, name: string) => {
      setRenamingNode(null);
      const trimmed = name.trim();
      if (!trimmed) return;
      patchBoard(boardId, (b) => ({
        ...b,
        updatedAt: new Date().toISOString(),
        nodes: b.nodes.map((n) => (n.id === nodeId ? { ...n, name: trimmed } : n))
      }));
      notify('节点名已更新（自动保存）');
    },
    [patchBoard, notify]
  );

  const handleDeleteNode = useCallback(
    (boardId: string, nodeId: string) => {
      const board = workspace.boards.find((b) => b.id === boardId);
      const idx = board?.nodes.findIndex((n) => n.id === nodeId) ?? -1;
      if (!board || idx === -1) return;
      const removed = board.nodes[idx];
      patchBoard(boardId, (b) => ({
        ...b,
        updatedAt: new Date().toISOString(),
        nodes: b.nodes.filter((n) => n.id !== nodeId)
      }));
      notify(`已删除节点「${removed.name}」`, () => {
        patchBoard(boardId, (b) => {
          const next = [...b.nodes];
          next.splice(Math.min(idx, next.length), 0, removed);
          return { ...b, nodes: next };
        });
      });
    },
    [workspace.boards, patchBoard, notify]
  );

  const handleCopySyncText = useCallback(
    (boardId: string) => {
      const board = workspace.boards.find((b) => b.id === boardId);
      if (!board) return;
      const health = evaluateBoardHealth(board);
      const curNode = board.nodes.find((n) => !n.done && n.name.trim());
      const followup = getCurrentFollowup(board);
      const dot = { green: '🟢', yellow: '🟡', red: '🔴' }[health.level];
      const text = [
        `${dot}【进度同步】${board.title || '未命名项目'}`,
        `• 总体进度：${health.progress}%（${formatDateRange(board.startDate, board.ddlDate)} · ${health.reason}）`,
        `• 当前节点：${curNode ? curNode.name : '已完成'}`,
        `• 当前跟进：${followup}`,
        board.syncSummary ? `• 同步说明：${board.syncSummary}` : ''
      ]
        .filter(Boolean)
        .join('\n');

      navigator.clipboard?.writeText(text);
      notify('已复制发群同步文案，可直接粘贴到微信/飞书');
    },
    [workspace.boards, notify]
  );

  const handleExportBackup = useCallback(() => {
    const blob = new Blob([JSON.stringify(workspace, null, 2)], {
      type: 'application/json;charset=utf-8'
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `project-radar-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    notify('已导出本地 JSON 备份文件');
  }, [workspace, notify]);

  const handleImportBackup = useCallback(
    (rawText: string) => {
      try {
        const imported = parseBackupJson(rawText);
        hasUnsyncedRef.current = true;
        workspaceRef.current = imported;
        setWorkspace(imported);
        localStorageAdapter.saveWorkspace(imported);
        setActiveCategoryId('ALL');
        setViewArchive(false);
        setSettingsOpen(false);
        scheduleAutoPush();
        notify(`已恢复备份（共 ${imported.boards.length} 个项目）`);
      } catch (err) {
        notify(err instanceof Error ? err.message : '导入失败');
      }
    },
    [notify, scheduleAutoPush]
  );

  const handleClearToEmpty = useCallback(() => {
    const empty = createEmptySnapshot();
    hasUnsyncedRef.current = true;
    workspaceRef.current = empty;
    setWorkspace(empty);
    localStorageAdapter.saveWorkspace(empty);
    setActiveCategoryId('ALL');
    setViewArchive(false);
    setSettingsOpen(false);
    scheduleAutoPush();
    notify('已清空示例，可从空白开始新建你的真实项目');
  }, [notify, scheduleAutoPush]);

  const handleResetDemo = useCallback(() => {
    const demo = createSeedSnapshot();
    hasUnsyncedRef.current = true;
    workspaceRef.current = demo;
    setWorkspace(demo);
    localStorageAdapter.saveWorkspace(demo);
    setActiveCategoryId('ALL');
    setViewArchive(false);
    setSettingsOpen(false);
    scheduleAutoPush();
    notify('已恢复演示示例数据');
  }, [notify, scheduleAutoPush]);

  const detailBoard = detailState
    ? workspace.boards.find((b) => b.id === detailState.boardId) ?? null
    : null;

  const collapsedCount = visibleBoards.filter((b) => b.collapsed).length;
  const anyExpanded = visibleBoards.some((b) => !b.collapsed);

  return (
    <div className="app-root">
      {/* 极简顶栏 */}
      <header className="app-topbar">
        <div className="brand">
          <span>flos</span>
        </div>
        <div className="topbar-right">
          <button
            type="button"
            className={`sync-pill ${syncStatus}`}
            title={syncError || '点击立即同步 · 长按或右键打开同步与设置'}
            onPointerDown={(e) => {
              if (e.button === 2) return;
              syncLongPressedRef.current = false;
              if (syncPressTimerRef.current) window.clearTimeout(syncPressTimerRef.current);
              const btn = e.currentTarget;
              btn.classList.add('long-pressing');
              syncPressTimerRef.current = window.setTimeout(() => {
                syncPressTimerRef.current = null;
                syncLongPressedRef.current = true;
                btn.classList.remove('long-pressing');
                setSettingsOpen(true);
              }, 420);
            }}
            onPointerUp={(e) => {
              e.currentTarget.classList.remove('long-pressing');
              if (syncPressTimerRef.current) {
                window.clearTimeout(syncPressTimerRef.current);
                syncPressTimerRef.current = null;
              }
            }}
            onPointerLeave={(e) => {
              e.currentTarget.classList.remove('long-pressing');
              if (syncPressTimerRef.current) {
                window.clearTimeout(syncPressTimerRef.current);
                syncPressTimerRef.current = null;
              }
            }}
            onPointerCancel={(e) => {
              e.currentTarget.classList.remove('long-pressing');
              if (syncPressTimerRef.current) {
                window.clearTimeout(syncPressTimerRef.current);
                syncPressTimerRef.current = null;
              }
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              if (syncPressTimerRef.current) {
                window.clearTimeout(syncPressTimerRef.current);
                syncPressTimerRef.current = null;
              }
              setSettingsOpen(true);
            }}
            onClick={() => {
              if (syncLongPressedRef.current) {
                syncLongPressedRef.current = false;
                return;
              }
              if (syncStatus === 'unconfigured' || syncStatus === 'error') {
                setSettingsOpen(true);
              } else {
                void runGithubSync('pull', { silent: false });
              }
            }}
          >
            <span className="sync-pill-dot" />
            <span>
              {syncStatus === 'unconfigured'
                ? '开启同步'
                : syncStatus === 'syncing'
                ? '同步中…'
                : syncStatus === 'error'
                ? '同步异常'
                : '已同步'}
            </span>
          </button>
          <span className="mobile-count-badge">{activeBoardCount} 项</span>
        </div>
      </header>

      {/* 入口简报：每次进来先看需要盯的进度 + 需要同步的信息 + 随手小事速记 */}
      <BriefSection
        boards={workspace.boards}
        quickTasks={quickTasks}
        renamingQuickTaskId={renamingQuickTaskId}
        onFocusBoard={handleFocusBoard}
        onAddQuickTask={handleAddQuickTask}
        onToggleQuickTaskDone={handleToggleQuickTaskDone}
        onToggleQuickTaskWatch={handleToggleQuickTaskWatch}
        onToggleQuickTaskSync={handleToggleQuickTaskSync}
        onCommitRenameQuickTask={handleCommitRenameQuickTask}
        onCancelRenameQuickTask={() => setRenamingQuickTaskId(null)}
        onReorderQuickTasks={handleReorderQuickTasks}
        onClearDoneQuickTasks={handleClearDoneQuickTasks}
        onDropToBriefBox={handleDropToBriefBox}
      />

      {/* 主体工作区：左侧新建+分类+归档 + 右侧时间轴竖向看板 */}
      <div className="board-workspace">
        <LeftRail
          categories={workspace.categories}
          boards={workspace.boards}
          activeCategoryId={activeCategoryId}
          viewArchive={viewArchive}
          renamingCategoryId={renamingCategoryId}
          onCreateNew={handleCreateNew}
          onSelectCategory={(catId) => {
            setViewArchive(false);
            setActiveCategoryId(catId);
          }}
          onSelectArchive={() => setViewArchive(true)}
          onAddCategory={handleAddCategory}
          onCommitRenameCategory={handleCommitRenameCategory}
          onCancelRenameCategory={() => setRenamingCategoryId(null)}
          onReorderCategories={handleReorderCategories}
          onOpenSettings={() => setSettingsOpen(true)}
        />

        <BoardTrack
          boards={visibleBoards}
          categories={workspace.categories}
          viewArchive={viewArchive}
          enteringBoardId={enteringBoardId}
          highlightBoardId={highlightBoardId}
          renamingBoardId={renamingBoardId}
          renamingNode={renamingNode}
          flipTrigger={flipTrigger}
          onOpenDetail={(boardId) => setDetailState({ boardId, autoFocusTitle: false })}
          onToggleCollapse={handleToggleCollapse}
          onToggleNodeDone={handleToggleNodeDone}
          onToggleSubNodeDone={handleToggleSubNodeDone}
          onAdvanceCycle={handleAdvanceCycle}
          onOpenFollowupPopover={(boardId, nodeId, x, y, subId) => {
            setCtxTarget(null);
            setFollowupTarget({ boardId, nodeId, subId, x, y });
          }}
          onCommitRenameBoard={handleCommitRenameBoard}
          onCancelRenameBoard={() => setRenamingBoardId(null)}
          onCommitRenameNode={handleCommitRenameNode}
          onCancelRenameNode={() => setRenamingNode(null)}
          onReorderBoards={handleReorderBoards}
          onReorderNodes={handleReorderNodes}
          onMoveQuickTaskToBoard={handleMoveQuickTaskToBoard}
        />
      </div>

      {/* 底部操作栏：全部折叠/展开放在底下；手机端右侧为拇指区独立「+ 新建」 */}
      <footer className="bottom-bar">
        <div className="bottom-left">
          <span className="bottom-stats-text">
            当前视图 {visibleBoards.length} 项 · 已折叠 {collapsedCount} 项
          </span>
          <button type="button" className="btn-ghost" onClick={handleToggleAllCollapse}>
            {anyExpanded ? '全部折叠' : '全部展开'}
          </button>
        </div>
        <div className="bottom-right">
          <button type="button" className="mobile-create-btn" onClick={handleCreateNew}>
            <span>+</span>
            <span>新建</span>
          </button>
        </div>
      </footer>

      {/* 详细页（无保存按钮，实时自动保存） */}
      {detailBoard && (
        <DetailView
          board={detailBoard}
          categories={workspace.categories}
          aiConfig={aiConfig}
          autoFocusTitle={detailState?.autoFocusTitle ?? false}
          saveStatus={saveStatus}
          onBack={handleCloseDetail}
          onPatchBoard={patchBoard}
          onAdvanceCycle={handleAdvanceCycle}
          onToggleArchive={handleToggleArchive}
          onCopySyncText={handleCopySyncText}
          onOpenSettings={() => setSettingsOpen(true)}
          onNotify={notify}
        />
      )}

      {/* 统一上下文菜单 */}
      <ContextMenu
        target={ctxTarget}
        categories={workspace.categories}
        boards={workspace.boards}
        quickTasks={quickTasks}
        onClose={() => setCtxTarget(null)}
        onStartRenameCategory={(catId) => setRenamingCategoryId(catId)}
        onMoveCategoryOrder={handleMoveCategoryOrder}
        onDeleteCategory={handleDeleteCategory}
        onOpenDetail={(boardId) => setDetailState({ boardId, autoFocusTitle: false })}
        onOpenFollowup={(boardId, nodeId, x, y, subId) =>
          setFollowupTarget({ boardId, nodeId, subId, x, y })
        }
        onOpenQuickTaskFollowup={(taskId, x, y) =>
          setFollowupTarget({ quickTaskId: taskId, x, y })
        }
        onStartRenameBoard={(boardId) => {
          patchBoard(boardId, (b) => (b.collapsed ? { ...b, collapsed: false } : b));
          setRenamingBoardId(boardId);
        }}
        onMoveBoardOrder={handleMoveBoardOrder}
        onToggleCollapse={handleToggleCollapse}
        onSetStatusOverride={handleSetStatusOverride}
        onMoveCategory={handleMoveCategory}
        onCopySyncText={handleCopySyncText}
        onAdvanceCycle={handleAdvanceCycle}
        onToggleArchive={handleToggleArchive}
        onDeleteBoard={handleDeleteBoard}
        onToggleNodeDone={handleToggleNodeDone}
        onToggleNodeWatch={handleToggleNodeWatch}
        onToggleNodeSync={handleToggleNodeSync}
        onMoveNodeOrder={handleMoveNodeOrder}
        onToggleSubNodeDone={handleToggleSubNodeDone}
        onToggleSubNodeWatch={handleToggleSubNodeWatch}
        onToggleSubNodeSync={handleToggleSubNodeSync}
        onSetSubNodeDueDate={handleSetSubNodeDueDate}
        onStartRenameNode={(boardId, nodeId) => setRenamingNode({ boardId, nodeId })}
        onDeleteNode={handleDeleteNode}
        onFocusBoard={handleFocusBoard}
        onClearNeedWatch={handleClearNeedWatch}
        onClearNeedSync={handleClearNeedSync}
        onToggleQuickTaskDone={handleToggleQuickTaskDone}
        onToggleQuickTaskWatch={handleToggleQuickTaskWatch}
        onToggleQuickTaskSync={handleToggleQuickTaskSync}
        onSetQuickTaskDueDate={handleSetQuickTaskDueDate}
        onStartRenameQuickTask={(taskId) => setRenamingQuickTaskId(taskId)}
        onMoveQuickTaskOrder={handleMoveQuickTaskOrder}
        onPromoteQuickTask={handlePromoteQuickTask}
        onMoveQuickTaskToBoard={handleMoveQuickTaskToBoard}
        onDeleteQuickTask={handleDeleteQuickTask}
        onMoveBriefItem={handleDropToBriefBox}
      />

      {/* 原地更新跟进轻浮层 */}
      <FollowupPopover
        target={followupTarget}
        boards={workspace.boards}
        quickTasks={quickTasks}
        onClose={() => setFollowupTarget(null)}
        onUpdateFollowup={handleUpdateFollowup}
        onUpdateQuickTaskFollowup={handleUpdateQuickTaskFollowup}
        onSetStatusOverride={handleSetStatusOverride}
      />

      {/* 设置与多端同步弹窗 */}
      {settingsOpen && (
        <SettingsModal
          aiConfig={aiConfig}
          githubConfig={githubConfig}
          syncStatus={syncStatus}
          syncError={syncError}
          lastSyncedAt={lastSyncedAt}
          onChangeAiConfig={handleUpdateAiConfig}
          onChangeGithubConfig={handleUpdateGithubConfig}
          onSyncNow={async (overrideCfg) => {
            await runGithubSync('pull', { overrideConfig: overrideCfg, silent: false });
          }}
          onExportBackup={handleExportBackup}
          onImportBackup={handleImportBackup}
          onClearAllToEmpty={handleClearToEmpty}
          onResetDemoData={handleResetDemo}
          onClose={() => setSettingsOpen(false)}
        />
      )}

      {/* 底部轻提示 */}
      {toast && (
        <div className="toast">
          <span>{toast.message}</span>
          {toast.undo && (
            <button
              type="button"
              className="toast-undo"
              onClick={() => {
                toast.undo?.();
                setToast(null);
              }}
            >
              撤销
            </button>
          )}
        </div>
      )}
    </div>
  );
}
