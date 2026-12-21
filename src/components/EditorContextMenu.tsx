import { useEffect } from "react";
import { Copy, FileClock, FolderSearch, History, SearchCode } from "lucide-react";

export interface EditorContextMenuState {
  x: number;
  y: number;
  startLine: number;
  endLine: number;
  selectedText: string;
  canShowHistory: boolean;
  revealPath: string | null;
  onShowHistory: () => void;
  onShowFileHistory?: () => void;
  onSearchCodeHistory?: () => void;
  onReveal: () => void;
}

export interface EditorContextMenuProps {
  menu: EditorContextMenuState | null;
  onClose: () => void;
}

export function EditorContextMenu({ menu, onClose }: EditorContextMenuProps) {
  useEffect(() => {
    if (!menu) return;
    const handleGlobalClick = () => onClose();
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("mousedown", handleGlobalClick);
    window.addEventListener("keydown", handleKey);
    window.addEventListener("blur", handleGlobalClick);
    return () => {
      window.removeEventListener("mousedown", handleGlobalClick);
      window.removeEventListener("keydown", handleKey);
      window.removeEventListener("blur", handleGlobalClick);
    };
  }, [menu, onClose]);

  if (!menu) return null;

  const left = Math.max(8, Math.min(menu.x, window.innerWidth - 280));
  const top = Math.max(8, Math.min(menu.y, window.innerHeight - 140));
  const lineRange =
    menu.startLine === menu.endLine
      ? `L${menu.startLine}`
      : `L${menu.startLine}–L${menu.endLine}`;

  const handleCopy = async () => {
    if (menu.selectedText) {
      try {
        await navigator.clipboard.writeText(menu.selectedText);
      } catch {
        // ignore clipboard failure
      }
    }
    onClose();
  };

  return (
    <div
      className="context-menu"
      style={{ left: `${left}px`, top: `${top}px` }}
      onMouseDown={(e) => e.stopPropagation()}
    >
      {menu.canShowHistory && (
        <>
          <button
            type="button"
            className="context-menu-item"
            onClick={() => {
              onClose();
              menu.onShowHistory();
            }}
          >
            <span className="context-menu-label">
              <History size={13} />
              Show History for Selection ({lineRange})
            </span>
            <span className="context-menu-kbd">⇧⌘H</span>
          </button>
          {menu.onShowFileHistory && (
            <button
              type="button"
              className="context-menu-item"
              onClick={() => {
                onClose();
                menu.onShowFileHistory?.();
              }}
            >
              <span className="context-menu-label">
                <FileClock size={13} />
                Show File History (All Commits)
              </span>
            </button>
          )}
          {menu.onSearchCodeHistory && (
            <button
              type="button"
              className="context-menu-item"
              onClick={() => {
                onClose();
                menu.onSearchCodeHistory?.();
              }}
            >
              <span className="context-menu-label">
                <SearchCode size={13} />
                Search Code History (git log -S)
              </span>
            </button>
          )}
        </>
      )}

      <button
        type="button"
        className="context-menu-item"
        disabled={!menu.selectedText}
        onClick={() => void handleCopy()}
      >
        <span className="context-menu-label">
          <Copy size={13} />
          Copy
        </span>
        <span className="context-menu-kbd">⌘C</span>
      </button>

      {menu.revealPath && (
        <>
          <div className="context-menu-sep" />
          <button
            type="button"
            className="context-menu-item"
            onClick={() => {
              onClose();
              menu.onReveal();
            }}
          >
            <span className="context-menu-label">
              <FolderSearch size={13} />
              Reveal in Finder / File Manager
            </span>
          </button>
        </>
      )}
    </div>
  );
}
