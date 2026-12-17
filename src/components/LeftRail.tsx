import { useEffect, useRef, useState } from 'react';
import type { BoardItem, Category } from '../types/board';

interface LeftRailProps {
  categories: Category[];
  boards: BoardItem[];
  activeCategoryId: string; // 'ALL' | category.id
  viewArchive: boolean;
  renamingCategoryId: string | null;
  onCreateNew: () => void;
  onSelectCategory: (catId: string) => void;
  onSelectArchive: () => void;
  onAddCategory: (name: string) => void;
  onCommitRenameCategory: (catId: string, newName: string) => void;
  onCancelRenameCategory: () => void;
  onReorderCategories: (fromCatId: string, toCatId: string) => void;
  onOpenSettings: () => void;
}

export function LeftRail({
  categories,
  boards,
  activeCategoryId,
  viewArchive,
  renamingCategoryId,
  onCreateNew,
  onSelectCategory,
  onSelectArchive,
  onAddCategory,
  onCommitRenameCategory,
  onCancelRenameCategory,
  onReorderCategories,
  onOpenSettings
}: LeftRailProps) {
  const [addingCat, setAddingCat] = useState(false);
  const [newCatName, setNewCatName] = useState('');
  const [renameDraft, setRenameDraft] = useState('');
  const [dragCatId, setDragCatId] = useState<string | null>(null);
  const [overCatId, setOverCatId] = useState<string | null>(null);
  const addInputRef = useRef<HTMLInputElement>(null);
  const renameInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (addingCat) {
      setTimeout(() => addInputRef.current?.focus(), 20);
    }
  }, [addingCat]);

  useEffect(() => {
    if (renamingCategoryId) {
      const target = categories.find((c) => c.id === renamingCategoryId);
      setRenameDraft(target?.name ?? '');
      setTimeout(() => {
        renameInputRef.current?.focus();
        renameInputRef.current?.select();
      }, 20);
    }
  }, [renamingCategoryId, categories]);

  const activeBoards = boards.filter((b) => !b.archived);
  const archivedCount = boards.filter((b) => b.archived).length;

  const submitAdd = () => {
    const trimmed = newCatName.trim();
    if (trimmed) onAddCategory(trimmed);
    setNewCatName('');
    setAddingCat(false);
  };

  return (
    <aside className="left-rail">
      <button type="button" className="create-btn" onClick={onCreateNew}>
        <span>+</span>
        <span>新建</span>
      </button>

      <div className="rail-section">
        <div className="rail-title-row">
          <span>项目分类</span>
          <button
            type="button"
            className="rail-add-btn"
            title="新增分类"
            onClick={() => setAddingCat((v) => !v)}
          >
            +
          </button>
        </div>

        {addingCat && (
          <div className="new-cat-row">
            <input
              ref={addInputRef}
              className="inline-rename-input"
              placeholder="输入分类名回车"
              value={newCatName}
              onChange={(e) => setNewCatName(e.target.value)}
              onBlur={submitAdd}
              onKeyDown={(e) => {
                if (e.key === 'Enter') submitAdd();
                if (e.key === 'Escape') {
                  setNewCatName('');
                  setAddingCat(false);
                }
              }}
            />
          </div>
        )}

        <div className="cat-nav-list">
          <button
            type="button"
            className={`nav-item ${!viewArchive && activeCategoryId === 'ALL' ? 'active' : ''}`}
            onClick={() => onSelectCategory('ALL')}
          >
            <span>全部</span>
            <span className="nav-count">{activeBoards.length}</span>
          </button>

          {categories.map((cat) => {
            if (renamingCategoryId === cat.id) {
              return (
                <div key={cat.id} style={{ padding: '2px', minWidth: 96 }}>
                  <input
                    ref={renameInputRef}
                    className="inline-rename-input"
                    value={renameDraft}
                    onChange={(e) => setRenameDraft(e.target.value)}
                    onBlur={() => onCommitRenameCategory(cat.id, renameDraft)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') onCommitRenameCategory(cat.id, renameDraft);
                      if (e.key === 'Escape') onCancelRenameCategory();
                    }}
                  />
                </div>
              );
            }

            const count = activeBoards.filter((b) => b.categoryId === cat.id).length;
            return (
              <button
                key={cat.id}
                type="button"
                draggable
                className={[
                  'nav-item',
                  !viewArchive && activeCategoryId === cat.id ? 'active' : '',
                  dragCatId === cat.id ? 'is-dragging' : '',
                  overCatId === cat.id && dragCatId !== cat.id ? 'drag-over-top' : ''
                ]
                  .filter(Boolean)
                  .join(' ')}
                data-ctx="category"
                data-cat-id={cat.id}
                onClick={() => onSelectCategory(cat.id)}
                onDragStart={(e) => {
                  setDragCatId(cat.id);
                  e.dataTransfer.effectAllowed = 'move';
                  e.dataTransfer.setData('text/plain', `cat:${cat.id}`);
                }}
                onDragOver={(e) => {
                  if (!dragCatId || dragCatId === cat.id) return;
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'move';
                  setOverCatId(cat.id);
                }}
                onDragLeave={() => {
                  if (overCatId === cat.id) setOverCatId(null);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  if (dragCatId && dragCatId !== cat.id) {
                    onReorderCategories(dragCatId, cat.id);
                  }
                  setDragCatId(null);
                  setOverCatId(null);
                }}
                onDragEnd={() => {
                  setDragCatId(null);
                  setOverCatId(null);
                }}
              >
                <span>{cat.name}</span>
                <span className="nav-count">{count}</span>
              </button>
            );
          })}

          {!addingCat && (
            <button
              type="button"
              className="mobile-add-cat-pill"
              onClick={() => setAddingCat(true)}
            >
              + 分类
            </button>
          )}
        </div>
      </div>

      <div className="rail-bottom">
        <button
          type="button"
          className={`nav-item ${viewArchive ? 'active' : ''}`}
          onClick={onSelectArchive}
        >
          <span>已归档</span>
          <span className="nav-count">{archivedCount}</span>
        </button>
        <button type="button" className="nav-item" onClick={onOpenSettings}>
          <span>同步与设置</span>
        </button>
      </div>
    </aside>
  );
}
