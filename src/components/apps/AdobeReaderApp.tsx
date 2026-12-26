import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import {
  ArrowRight,
  Bookmark,
  BookOpen,
  Calendar,
  Camera,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Circle,
  Download,
  Eraser,
  FilePlus2,
  FileText,
  FolderOpen,
  Hand,
  Highlighter,
  Info,
  Layers,
  Maximize2,
  MessageSquare,
  Minus,
  MousePointer2,
  Paperclip,
  PenTool,
  Plus,
  Printer,
  Redo2,
  RotateCcw,
  RotateCw,
  Save,
  Search,
  Square,
  Stamp,
  StickyNote,
  Strikethrough,
  Trash2,
  Type,
  Underline,
  Undo2,
  Volume2,
  VolumeX,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { FileItem, FinderOpenRequest, WindowUnsavedState } from '../../types/os';
import { AdobeReaderIcon } from '../icons/CatalinaIcons';
import {
  ANNOTATION_COLORS,
  CommentStatus,
  PdfAnnotation,
  PdfAttachment,
  PdfBookmark,
  PdfDocMeta,
  PdfTool,
  STAMP_PRESETS,
  StampPreset,
  dataUrlToUint8,
  exportAnnotatedPdfBytes,
  formatBytes,
  generateSamplePdfBytes,
  nowShort,
  pdfjsLib,
  uid,
  uint8ToDataUrl,
} from './pdfEngine';
import {
  AboutReaderModal,
  PasswordModal,
  PropertiesModal,
  SignatureModal,
} from './AdobeReaderModals';

interface AdobeReaderAppProps {
  files: FileItem[];
  openFileId?: string;
  openFileSeq?: number;
  onCreateFile: (parentId: string, name: string, content?: string) => void;
  onSavePdfFile?: (parentId: string, name: string, dataUrl: string, sizeBytes: number) => void;
  onShowToast?: (msg: string) => void;
  onOpenFinderDialog?: (req: FinderOpenRequest) => void;
  onUnsavedStateChange?: (state: WindowUnsavedState) => void;
}

type ViewDisplayMode = 'single' | 'continuous' | 'two-up' | 'two-up-continuous';
type LeftPaneTab = 'thumbnails' | 'bookmarks' | 'attachments' | 'layers' | null;
type RightPaneTab = 'tools' | 'sign' | 'comment' | null;

interface SearchMatch {
  page: number; // 1-indexed logical page
  indexInPage: number;
  text: string;
}

interface PdfTabDoc {
  id: string;
  fileName: string;
  rawBytes: Uint8Array;
  pdfProxy: PDFDocumentProxy | null;
  meta: PdfDocMeta;
  pageCount: number;
  pageSizes: { width: number; height: number }[];
  pageTexts: string[];
  deletedOrigPages: number[]; // 1-indexed original pages deleted
  pageRotations: Record<number, number>; // logical page -> extra degrees (0, 90, 180, 270)
  annotations: PdfAnnotation[];
  bookmarks: PdfBookmark[];
  attachments: PdfAttachment[];
  currentPage: number;
  zoom: number; // 0.25 .. 4
  dirty: boolean;
  undoStack: PdfAnnotation[][];
  redoStack: PdfAnnotation[][];
}

function getLogicalToOriginal(totalOrig: number, deletedOrig: number[]): number[] {
  const del = new Set(deletedOrig);
  const map: number[] = [];
  for (let p = 1; p <= totalOrig; p++) {
    if (!del.has(p)) map.push(p);
  }
  return map;
}

interface PdfPageCanvasProps {
  doc: PdfTabDoc;
  logicalPage: number;
  originalPage: number;
  zoom: number;
  rotation: number;
  tool: PdfTool;
  activeColor: string;
  strokeWidth: number;
  fontSize: number;
  activeStamp: StampPreset;
  savedSignature: string | null;
  savedInitials: string | null;
  layerVisible: { annotations: boolean; signatures: boolean; stamps: boolean; drawings: boolean };
  selectedAnnId: string | null;
  searchQuery: string;
  onSelectAnn: (id: string | null) => void;
  onAddAnn: (ann: PdfAnnotation) => void;
  onUpdateAnn: (id: string, patch: Partial<PdfAnnotation>) => void;
  onDeleteAnn: (id: string) => void;
  onOpenSignatureModal: (mode: 'signature' | 'initials', pendingPos: { page: number; x: number; y: number }) => void;
  onSnapshotData: (dataUrl: string) => void;
  onPageVisible?: (logicalPage: number) => void;
}

const PdfPageView: React.FC<PdfPageCanvasProps> = ({
  doc,
  logicalPage,
  originalPage,
  zoom,
  rotation,
  tool,
  activeColor,
  strokeWidth,
  fontSize,
  activeStamp,
  savedSignature,
  savedInitials,
  layerVisible,
  selectedAnnId,
  searchQuery,
  onSelectAnn,
  onAddAnn,
  onUpdateAnn,
  onDeleteAnn,
  onOpenSignatureModal,
  onSnapshotData,
  onPageVisible,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const renderTaskRef = useRef<{ cancel: () => void } | null>(null);
  const [size, setSize] = useState<{ w: number; h: number }>({
    w: Math.round((doc.pageSizes[originalPage - 1]?.width || 612) * zoom),
    h: Math.round((doc.pageSizes[originalPage - 1]?.height || 792) * zoom),
  });
  const [textItems, setTextItems] = useState<
    { str: string; left: number; top: number; height: number; width: number; fontName: string }[]
  >([]);
  const [draftShape, setDraftShape] = useState<{
    x: number;
    y: number;
    x2: number;
    y2: number;
    points?: { x: number; y: number }[];
  } | null>(null);
  const draggingRef = useRef<{ startX: number; startY: number } | null>(null);

  // Render real PDF page with PDF.js
  useEffect(() => {
    let cancelled = false;
    const proxy = doc.pdfProxy;
    const canvas = canvasRef.current;
    if (!proxy || !canvas) return;

    (async () => {
      try {
        const page = await proxy.getPage(originalPage);
        if (cancelled) return;
        const vp = page.getViewport({ scale: zoom, rotation });
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        canvas.width = Math.max(1, Math.floor(vp.width * dpr));
        canvas.height = Math.max(1, Math.floor(vp.height * dpr));
        setSize({ w: Math.round(vp.width), h: Math.round(vp.height) });

        if (renderTaskRef.current) {
          try {
            renderTaskRef.current.cancel();
          } catch {
            // ignore
          }
        }
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        const task = page.render({ canvasContext: ctx, viewport: vp, canvas });
        renderTaskRef.current = task;
        await task.promise;

        // Extract text layer spans for real text selection & search highlighting
        const tc = await page.getTextContent();
        if (cancelled) return;
        const mapped: {
          str: string;
          left: number;
          top: number;
          height: number;
          width: number;
          fontName: string;
        }[] = [];
        for (const item of tc.items) {
          if (!('str' in item) || !item.str) continue;
          const tx = pdfjsLib.Util.transform(vp.transform, item.transform);
          const fh = Math.hypot(tx[2], tx[3]) || 12;
          mapped.push({
            str: item.str,
            left: tx[4],
            top: tx[5] - fh,
            height: fh,
            width: item.width * zoom,
            fontName: item.fontName || 'sans-serif',
          });
        }
        setTextItems(mapped);
      } catch {
        // cancelled or render interrupted
      }
    })();

    return () => {
      cancelled = true;
      if (renderTaskRef.current) {
        try {
          renderTaskRef.current.cancel();
        } catch {
          // ignore
        }
      }
    };
  }, [doc.pdfProxy, originalPage, zoom, rotation]);

  // Report visibility for continuous page indicator
  useEffect(() => {
    const el = wrapRef.current;
    if (!el || !onPageVisible) return;
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting && entries[0].intersectionRatio > 0.35) {
          onPageVisible(logicalPage);
        }
      },
      { threshold: [0.35, 0.6] }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [logicalPage, onPageVisible]);

  const normPos = (e: React.MouseEvent) => {
    const rect = wrapRef.current!.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)),
    };
  };

  const isDragTool =
    tool === 'highlight' ||
    tool === 'underline' ||
    tool === 'strikethrough' ||
    tool === 'rect' ||
    tool === 'oval' ||
    tool === 'line' ||
    tool === 'arrow' ||
    tool === 'ink' ||
    tool === 'snapshot';

  const handleMouseDown = (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    if ((e.target as HTMLElement).closest('[data-ann-interactive="true"]')) return;

    if (tool === 'select' || tool === 'hand') {
      onSelectAnn(null);
      return;
    }

    const p = normPos(e);

    if (tool === 'sticky') {
      const ann: PdfAnnotation = {
        id: uid('note'),
        page: logicalPage,
        type: 'sticky',
        x: p.x,
        y: p.y,
        w: 0.035,
        h: 0.035,
        color: '#facc15',
        text: '',
        author: 'Reviewer',
        createdAt: nowShort(),
        status: 'none',
        replies: [],
        open: true,
      };
      onAddAnn(ann);
      onSelectAnn(ann.id);
      return;
    }

    if (tool === 'freetext' || tool === 'callout') {
      const ann: PdfAnnotation = {
        id: uid('txt'),
        page: logicalPage,
        type: tool,
        x: Math.min(p.x, 0.72),
        y: Math.min(p.y, 0.9),
        w: tool === 'callout' ? 0.28 : 0.24,
        h: tool === 'callout' ? 0.08 : 0.045,
        color: tool === 'callout' ? '#b91c1c' : activeColor === '#facc15' ? '#111827' : activeColor,
        fontSize,
        text: tool === 'callout' ? 'Callout note…' : 'Type text…',
        author: 'Reviewer',
        createdAt: nowShort(),
        status: 'none',
        replies: [],
      };
      onAddAnn(ann);
      onSelectAnn(ann.id);
      return;
    }

    if (tool === 'stamp') {
      const preset = STAMP_PRESETS.find((s) => s.label === activeStamp) || STAMP_PRESETS[0];
      const ann: PdfAnnotation = {
        id: uid('stamp'),
        page: logicalPage,
        type: 'stamp',
        x: Math.max(0.02, Math.min(p.x - 0.11, 0.76)),
        y: Math.max(0.02, Math.min(p.y - 0.03, 0.9)),
        w: 0.22,
        h: 0.06,
        color: preset.border,
        stampLabel: preset.label,
        author: 'Reviewer',
        createdAt: nowShort(),
        status: 'none',
        replies: [],
      };
      onAddAnn(ann);
      onSelectAnn(ann.id);
      return;
    }

    if (tool === 'check' || tool === 'cross' || tool === 'dot') {
      onAddAnn({
        id: uid(tool),
        page: logicalPage,
        type: tool,
        x: p.x,
        y: p.y,
        w: 0.03,
        h: 0.03,
        color: tool === 'check' ? '#15803d' : tool === 'cross' ? '#b91c1c' : '#111827',
        author: 'Signer',
        createdAt: nowShort(),
        status: 'none',
        replies: [],
      });
      return;
    }

    if (tool === 'date') {
      onAddAnn({
        id: uid('date'),
        page: logicalPage,
        type: 'date',
        x: Math.min(p.x, 0.8),
        y: Math.min(p.y, 0.94),
        w: 0.18,
        h: 0.03,
        color: '#111827',
        fontSize: 12,
        text: new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' }),
        author: 'Signer',
        createdAt: nowShort(),
        status: 'none',
        replies: [],
      });
      return;
    }

    if (tool === 'signature' || tool === 'initials') {
      const saved = tool === 'initials' ? savedInitials : savedSignature;
      if (!saved) {
        onOpenSignatureModal(tool, { page: logicalPage, x: p.x, y: p.y });
        return;
      }
      const w = tool === 'initials' ? 0.11 : 0.24;
      const h = tool === 'initials' ? 0.055 : 0.075;
      onAddAnn({
        id: uid(tool),
        page: logicalPage,
        type: tool,
        x: Math.max(0.02, Math.min(p.x - w / 2, 0.98 - w)),
        y: Math.max(0.02, Math.min(p.y - h / 2, 0.98 - h)),
        w,
        h,
        color: '#111827',
        imageDataUrl: saved,
        author: 'Signer',
        createdAt: nowShort(),
        status: 'none',
        replies: [],
      });
      return;
    }

    if (isDragTool) {
      e.preventDefault();
      e.stopPropagation();
      draggingRef.current = { startX: p.x, startY: p.y };
      setDraftShape({
        x: p.x,
        y: p.y,
        x2: p.x,
        y2: p.y,
        points: tool === 'ink' ? [p] : undefined,
      });
    }
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!draggingRef.current || !draftShape) return;
    const p = normPos(e);
    if (tool === 'ink') {
      setDraftShape((prev) =>
        prev ? { ...prev, x2: p.x, y2: p.y, points: [...(prev.points || []), p] } : null
      );
    } else {
      setDraftShape((prev) => (prev ? { ...prev, x2: p.x, y2: p.y } : null));
    }
  };

  const handleMouseUp = () => {
    if (!draggingRef.current || !draftShape) return;
    const d = draftShape;
    draggingRef.current = null;
    setDraftShape(null);

    const minX = Math.min(d.x, d.x2);
    const minY = Math.min(d.y, d.y2);
    const w = Math.abs(d.x2 - d.x);
    const h = Math.abs(d.y2 - d.y);

    if (tool === 'snapshot') {
      const canvas = canvasRef.current;
      if (!canvas || w < 0.015 || h < 0.015) return;
      const sx = Math.floor(minX * canvas.width);
      const sy = Math.floor(minY * canvas.height);
      const sw = Math.max(1, Math.floor(w * canvas.width));
      const sh = Math.max(1, Math.floor(h * canvas.height));
      const out = document.createElement('canvas');
      out.width = sw;
      out.height = sh;
      out.getContext('2d')?.drawImage(canvas, sx, sy, sw, sh, 0, 0, sw, sh);
      onSnapshotData(out.toDataURL('image/png'));
      return;
    }

    if (tool === 'ink') {
      if (!d.points || d.points.length < 2) return;
      onAddAnn({
        id: uid('ink'),
        page: logicalPage,
        type: 'ink',
        x: minX,
        y: minY,
        w: Math.max(0.01, w),
        h: Math.max(0.01, h),
        points: d.points,
        color: activeColor,
        strokeWidth,
        author: 'Reviewer',
        createdAt: nowShort(),
        status: 'none',
        replies: [],
      });
      return;
    }

    if (w < 0.008 && h < 0.008) return;

    if (tool === 'line' || tool === 'arrow') {
      onAddAnn({
        id: uid(tool),
        page: logicalPage,
        type: tool,
        x: d.x,
        y: d.y,
        x2: d.x2,
        y2: d.y2,
        w,
        h,
        color: activeColor,
        strokeWidth,
        author: 'Reviewer',
        createdAt: nowShort(),
        status: 'none',
        replies: [],
      });
      return;
    }

    onAddAnn({
      id: uid(tool),
      page: logicalPage,
      type: tool as PdfAnnotation['type'],
      x: minX,
      y: minY,
      w: Math.max(0.01, w),
      h: Math.max(0.012, h),
      color: activeColor,
      opacity: tool === 'highlight' ? 0.36 : 1,
      strokeWidth,
      author: 'Reviewer',
      createdAt: nowShort(),
      status: 'none',
      replies: [],
    });
  };

  const pageAnns = useMemo(() => {
    return doc.annotations.filter((a) => {
      if (a.page !== logicalPage) return false;
      if (a.type === 'signature' || a.type === 'initials') return layerVisible.signatures;
      if (a.type === 'stamp') return layerVisible.stamps;
      if (a.type === 'ink' || a.type === 'line' || a.type === 'arrow' || a.type === 'rect' || a.type === 'oval')
        return layerVisible.drawings;
      return layerVisible.annotations;
    });
  }, [doc.annotations, logicalPage, layerVisible]);

  const sq = searchQuery.trim().toLowerCase();

  const cursorClass =
    tool === 'hand'
      ? 'cursor-grab active:cursor-grabbing'
      : tool === 'select'
      ? 'cursor-text'
      : tool === 'eraser'
      ? 'cursor-pointer'
      : 'cursor-crosshair';

  return (
    <div
      ref={wrapRef}
      data-logical-page={logicalPage}
      onMouseDown={handleMouseDown}
      onMouseMove={handleMouseMove}
      onMouseUp={handleMouseUp}
      onMouseLeave={handleMouseUp}
      className={`relative bg-white shadow-[0_6px_26px_rgba(0,0,0,0.45)] shrink-0 ${cursorClass}`}
      style={{ width: size.w, height: size.h }}
    >
      {/* Real PDF.js Canvas */}
      <canvas ref={canvasRef} className="block w-full h-full pointer-events-none" />

      {/* Search hit highlight overlay */}
      {sq.length >= 1 && (
        <div className="absolute inset-0 pointer-events-none overflow-hidden">
          {textItems.map((it, idx) =>
            it.str.toLowerCase().includes(sq) ? (
              <div
                key={idx}
                className="absolute bg-[#f59e0b]/45 ring-1 ring-[#d97706] rounded-[1px]"
                style={{
                  left: it.left,
                  top: it.top,
                  width: Math.max(10, it.width),
                  height: Math.max(10, it.height * 1.15),
                }}
              />
            ) : null
          )}
        </div>
      )}

      {/* Real selectable text layer (active during Select tool) */}
      {tool === 'select' && (
        <div className="absolute inset-0 overflow-hidden select-text">
          {textItems.map((it, idx) => (
            <span
              key={idx}
              className="absolute text-transparent selection:bg-[#2563eb]/35 whitespace-pre leading-none"
              style={{
                left: it.left,
                top: it.top,
                fontSize: `${Math.max(6, it.height)}px`,
                lineHeight: 1,
                fontFamily: 'sans-serif',
              }}
            >
              {it.str}
            </span>
          ))}
        </div>
      )}

      {/* SVG layer for vector annotations (ink, lines, arrows, rects, ovals, highlights) */}
      <svg className="absolute inset-0 w-full h-full pointer-events-none" viewBox="0 0 100 100" preserveAspectRatio="none">
        {pageAnns.map((ann) => {
          if (ann.type === 'highlight') {
            return (
              <rect
                key={ann.id}
                x={ann.x * 100}
                y={ann.y * 100}
                width={ann.w * 100}
                height={ann.h * 100}
                fill={ann.color}
                fillOpacity={ann.opacity ?? 0.36}
                style={{ pointerEvents: tool === 'eraser' ? 'all' : 'none' }}
                onClick={() => tool === 'eraser' && onDeleteAnn(ann.id)}
              />
            );
          }
          if (ann.type === 'underline') {
            return (
              <line
                key={ann.id}
                x1={ann.x * 100}
                y1={(ann.y + ann.h) * 100}
                x2={(ann.x + ann.w) * 100}
                y2={(ann.y + ann.h) * 100}
                stroke={ann.color}
                strokeWidth={Math.max(0.35, (ann.strokeWidth || 2) * 0.16)}
                style={{ pointerEvents: tool === 'eraser' ? 'all' : 'none' }}
                onClick={() => tool === 'eraser' && onDeleteAnn(ann.id)}
              />
            );
          }
          if (ann.type === 'strikethrough') {
            return (
              <line
                key={ann.id}
                x1={ann.x * 100}
                y1={(ann.y + ann.h / 2) * 100}
                x2={(ann.x + ann.w) * 100}
                y2={(ann.y + ann.h / 2) * 100}
                stroke={ann.color}
                strokeWidth={Math.max(0.35, (ann.strokeWidth || 2) * 0.16)}
                style={{ pointerEvents: tool === 'eraser' ? 'all' : 'none' }}
                onClick={() => tool === 'eraser' && onDeleteAnn(ann.id)}
              />
            );
          }
          if (ann.type === 'rect') {
            return (
              <rect
                key={ann.id}
                x={ann.x * 100}
                y={ann.y * 100}
                width={ann.w * 100}
                height={ann.h * 100}
                fill="none"
                stroke={ann.color}
                strokeWidth={Math.max(0.35, (ann.strokeWidth || 2) * 0.16)}
                style={{ pointerEvents: tool === 'eraser' ? 'all' : 'none' }}
                onClick={() => tool === 'eraser' && onDeleteAnn(ann.id)}
              />
            );
          }
          if (ann.type === 'oval') {
            return (
              <ellipse
                key={ann.id}
                cx={(ann.x + ann.w / 2) * 100}
                cy={(ann.y + ann.h / 2) * 100}
                rx={(ann.w / 2) * 100}
                ry={(ann.h / 2) * 100}
                fill="none"
                stroke={ann.color}
                strokeWidth={Math.max(0.35, (ann.strokeWidth || 2) * 0.16)}
                style={{ pointerEvents: tool === 'eraser' ? 'all' : 'none' }}
                onClick={() => tool === 'eraser' && onDeleteAnn(ann.id)}
              />
            );
          }
          if (ann.type === 'line' || ann.type === 'arrow') {
            const x1 = ann.x * 100;
            const y1 = ann.y * 100;
            const x2 = (ann.x2 ?? ann.x + ann.w) * 100;
            const y2 = (ann.y2 ?? ann.y + ann.h) * 100;
            const ang = Math.atan2(y2 - y1, x2 - x1);
            const hl = 2.4;
            return (
              <g
                key={ann.id}
                style={{ pointerEvents: tool === 'eraser' ? 'all' : 'none' }}
                onClick={() => tool === 'eraser' && onDeleteAnn(ann.id)}
              >
                <line
                  x1={x1}
                  y1={y1}
                  x2={x2}
                  y2={y2}
                  stroke={ann.color}
                  strokeWidth={Math.max(0.35, (ann.strokeWidth || 2) * 0.16)}
                />
                {ann.type === 'arrow' && (
                  <>
                    <line
                      x1={x2}
                      y1={y2}
                      x2={x2 - hl * Math.cos(ang - Math.PI / 6)}
                      y2={y2 - hl * Math.sin(ang - Math.PI / 6)}
                      stroke={ann.color}
                      strokeWidth={Math.max(0.35, (ann.strokeWidth || 2) * 0.16)}
                    />
                    <line
                      x1={x2}
                      y1={y2}
                      x2={x2 - hl * Math.cos(ang + Math.PI / 6)}
                      y2={y2 - hl * Math.sin(ang + Math.PI / 6)}
                      stroke={ann.color}
                      strokeWidth={Math.max(0.35, (ann.strokeWidth || 2) * 0.16)}
                    />
                  </>
                )}
              </g>
            );
          }
          if (ann.type === 'ink' && ann.points && ann.points.length > 1) {
            const dStr = ann.points
              .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt.x * 100} ${pt.y * 100}`)
              .join(' ');
            return (
              <path
                key={ann.id}
                d={dStr}
                fill="none"
                stroke={ann.color}
                strokeWidth={Math.max(0.35, (ann.strokeWidth || 2.5) * 0.16)}
                strokeLinecap="round"
                strokeLinejoin="round"
                style={{ pointerEvents: tool === 'eraser' ? 'all' : 'none' }}
                onClick={() => tool === 'eraser' && onDeleteAnn(ann.id)}
              />
            );
          }
          return null;
        })}

        {/* Active drag preview */}
        {draftShape && tool === 'ink' && draftShape.points && draftShape.points.length > 1 && (
          <path
            d={draftShape.points.map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt.x * 100} ${pt.y * 100}`).join(' ')}
            fill="none"
            stroke={activeColor}
            strokeWidth={Math.max(0.35, strokeWidth * 0.16)}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}
        {draftShape && tool !== 'ink' && tool !== 'snapshot' && (tool === 'line' || tool === 'arrow') && (
          <line
            x1={draftShape.x * 100}
            y1={draftShape.y * 100}
            x2={draftShape.x2 * 100}
            y2={draftShape.y2 * 100}
            stroke={activeColor}
            strokeWidth={Math.max(0.35, strokeWidth * 0.16)}
            strokeDasharray="1.2 0.8"
          />
        )}
        {draftShape && tool === 'oval' && (
          <ellipse
            cx={((draftShape.x + draftShape.x2) / 2) * 100}
            cy={((draftShape.y + draftShape.y2) / 2) * 100}
            rx={(Math.abs(draftShape.x2 - draftShape.x) / 2) * 100}
            ry={(Math.abs(draftShape.y2 - draftShape.y) / 2) * 100}
            fill="none"
            stroke={activeColor}
            strokeWidth={0.4}
            strokeDasharray="1.2 0.8"
          />
        )}
        {draftShape && (tool === 'rect' || tool === 'highlight' || tool === 'underline' || tool === 'strikethrough') && (
          <rect
            x={Math.min(draftShape.x, draftShape.x2) * 100}
            y={Math.min(draftShape.y, draftShape.y2) * 100}
            width={Math.abs(draftShape.x2 - draftShape.x) * 100}
            height={Math.abs(draftShape.y2 - draftShape.y) * 100}
            fill={tool === 'highlight' ? activeColor : 'none'}
            fillOpacity={tool === 'highlight' ? 0.3 : 0}
            stroke={activeColor}
            strokeWidth={0.35}
            strokeDasharray="1.2 0.8"
          />
        )}
      </svg>

      {/* Snapshot marquee rectangle */}
      {draftShape && tool === 'snapshot' && (
        <div
          className="absolute border-2 border-dashed border-[#007aff] bg-[#007aff]/15 pointer-events-none"
          style={{
            left: `${Math.min(draftShape.x, draftShape.x2) * 100}%`,
            top: `${Math.min(draftShape.y, draftShape.y2) * 100}%`,
            width: `${Math.abs(draftShape.x2 - draftShape.x) * 100}%`,
            height: `${Math.abs(draftShape.y2 - draftShape.y) * 100}%`,
          }}
        />
      )}

      {/* Interactive HTML annotation overlays (sticky notes, text boxes, stamps, marks, signatures) */}
      {pageAnns.map((ann) => {
        const isSel = selectedAnnId === ann.id;
        if (ann.type === 'sticky') {
          return (
            <div
              key={ann.id}
              data-ann-interactive="true"
              className="absolute"
              style={{ left: `${ann.x * 100}%`, top: `${ann.y * 100}%`, zIndex: isSel ? 30 : 12 }}
            >
              <button
                type="button"
                title={ann.text || 'Sticky Note'}
                onClick={(e) => {
                  e.stopPropagation();
                  if (tool === 'eraser') return onDeleteAnn(ann.id);
                  onSelectAnn(ann.id);
                  onUpdateAnn(ann.id, { open: !ann.open });
                }}
                className={`-translate-x-1/2 -translate-y-1/2 w-6 h-6 rounded-[3px] bg-[#fde047] border border-[#b45309] shadow-md flex items-center justify-center text-[#78350f] hover:scale-110 transition-transform ${
                  isSel ? 'ring-2 ring-[#2563eb]' : ''
                }`}
              >
                <StickyNote className="w-3.5 h-3.5" />
              </button>
              {ann.open && (
                <div
                  onClick={(e) => e.stopPropagation()}
                  className="absolute left-4 top-2 w-[210px] rounded bg-[#fef9c3] border border-[#ca8a04] shadow-xl text-[#1f2937] overflow-hidden"
                >
                  <div className="h-6 px-2 bg-[#fde047] border-b border-[#eab308] flex items-center justify-between text-[10.5px] font-semibold">
                    <span>{ann.author} · {ann.createdAt}</span>
                    <div className="flex items-center gap-0.5">
                      <button type="button" onClick={() => onDeleteAnn(ann.id)} className="p-0.5 hover:bg-black/10 rounded" title="Delete note">
                        <Trash2 className="w-3 h-3" />
                      </button>
                      <button type="button" onClick={() => onUpdateAnn(ann.id, { open: false })} className="p-0.5 hover:bg-black/10 rounded">
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                  <textarea
                    autoFocus={!ann.text}
                    value={ann.text || ''}
                    onChange={(e) => onUpdateAnn(ann.id, { text: e.target.value })}
                    placeholder="Type comment…"
                    rows={3}
                    className="w-full p-2 text-[11.5px] bg-transparent outline-none resize-none selectable"
                  />
                </div>
              )}
            </div>
          );
        }

        if (ann.type === 'freetext' || ann.type === 'callout' || ann.type === 'date') {
          return (
            <div
              key={ann.id}
              data-ann-interactive="true"
              onClick={(e) => {
                e.stopPropagation();
                if (tool === 'eraser') return onDeleteAnn(ann.id);
                onSelectAnn(ann.id);
              }}
              className={`absolute ${
                ann.type === 'callout'
                  ? 'bg-[#fffbeb]/95 border-[1.5px] shadow-md rounded px-1.5 py-1'
                  : isSel
                  ? 'ring-1 ring-[#2563eb] bg-white/75 rounded-[2px]'
                  : 'hover:ring-1 hover:ring-[#2563eb]/50'
              }`}
              style={{
                left: `${ann.x * 100}%`,
                top: `${ann.y * 100}%`,
                minWidth: ann.type === 'callout' ? 140 : 70,
                borderColor: ann.type === 'callout' ? ann.color : undefined,
                zIndex: isSel ? 28 : 10,
              }}
            >
              <input
                value={ann.text || ''}
                onChange={(e) => onUpdateAnn(ann.id, { text: e.target.value })}
                className={`bg-transparent outline-none w-full selectable ${ann.type === 'date' ? 'font-semibold' : ''}`}
                style={{
                  color: ann.color,
                  fontSize: `${Math.max(10, (ann.fontSize || 12) * zoom)}px`,
                }}
              />
              {isSel && (
                <button
                  type="button"
                  onClick={() => onDeleteAnn(ann.id)}
                  className="absolute -top-2.5 -right-2.5 w-4.5 h-4.5 rounded-full bg-[#dc2626] text-white flex items-center justify-center shadow"
                  title="Remove"
                >
                  <X className="w-2.5 h-2.5" />
                </button>
              )}
            </div>
          );
        }

        if (ann.type === 'stamp' && ann.stampLabel) {
          const st = STAMP_PRESETS.find((s) => s.label === ann.stampLabel) || STAMP_PRESETS[0];
          return (
            <div
              key={ann.id}
              data-ann-interactive="true"
              onClick={(e) => {
                e.stopPropagation();
                if (tool === 'eraser') return onDeleteAnn(ann.id);
                onSelectAnn(ann.id);
              }}
              className={`absolute flex items-center justify-center rounded-[4px] border-[2.5px] font-bold tracking-[0.14em] shadow-sm select-none ${
                isSel ? 'ring-2 ring-[#2563eb]' : ''
              }`}
              style={{
                left: `${ann.x * 100}%`,
                top: `${ann.y * 100}%`,
                width: `${ann.w * 100}%`,
                height: `${ann.h * 100}%`,
                color: st.color,
                backgroundColor: st.bg,
                borderColor: st.border,
                fontSize: `${Math.max(9, Math.round(13 * zoom))}px`,
                zIndex: 11,
              }}
            >
              {st.label}
              {isSel && (
                <button
                  type="button"
                  onClick={() => onDeleteAnn(ann.id)}
                  className="absolute -top-2.5 -right-2.5 w-4.5 h-4.5 rounded-full bg-[#dc2626] text-white flex items-center justify-center shadow"
                >
                  <X className="w-2.5 h-2.5" />
                </button>
              )}
            </div>
          );
        }

        if (ann.type === 'check' || ann.type === 'cross' || ann.type === 'dot') {
          return (
            <button
              key={ann.id}
              type="button"
              data-ann-interactive="true"
              onClick={(e) => {
                e.stopPropagation();
                if (tool === 'eraser' || isSel) return onDeleteAnn(ann.id);
                onSelectAnn(ann.id);
              }}
              title="Click to select, click again or use Eraser to remove"
              className={`absolute -translate-x-1/2 -translate-y-1/2 font-bold leading-none ${
                isSel ? 'ring-2 ring-[#2563eb] rounded' : ''
              }`}
              style={{
                left: `${ann.x * 100}%`,
                top: `${ann.y * 100}%`,
                color: ann.color,
                fontSize: `${Math.max(14, Math.round(19 * zoom))}px`,
                zIndex: 11,
              }}
            >
              {ann.type === 'check' ? '✓' : ann.type === 'cross' ? '✕' : '●'}
            </button>
          );
        }

        if ((ann.type === 'signature' || ann.type === 'initials') && ann.imageDataUrl) {
          return (
            <div
              key={ann.id}
              data-ann-interactive="true"
              onClick={(e) => {
                e.stopPropagation();
                if (tool === 'eraser') return onDeleteAnn(ann.id);
                onSelectAnn(ann.id);
              }}
              className={`absolute ${isSel ? 'ring-2 ring-[#2563eb] bg-white/30 rounded' : 'hover:ring-1 hover:ring-[#2563eb]/45'}`}
              style={{
                left: `${ann.x * 100}%`,
                top: `${ann.y * 100}%`,
                width: `${ann.w * 100}%`,
                height: `${ann.h * 100}%`,
                zIndex: isSel ? 28 : 11,
              }}
            >
              <img src={ann.imageDataUrl} alt={ann.type} className="w-full h-full object-contain pointer-events-none" />
              {isSel && (
                <button
                  type="button"
                  onClick={() => onDeleteAnn(ann.id)}
                  className="absolute -top-2.5 -right-2.5 w-4.5 h-4.5 rounded-full bg-[#dc2626] text-white flex items-center justify-center shadow"
                >
                  <X className="w-2.5 h-2.5" />
                </button>
              )}
            </div>
          );
        }

        return null;
      })}
    </div>
  );
};

interface ThumbnailProps {
  proxy: PDFDocumentProxy | null;
  originalPage: number;
  logicalPage: number;
  rotation: number;
  active: boolean;
  annCount: number;
  canDelete: boolean;
  onSelect: () => void;
  onRotate: () => void;
  onDelete: () => void;
}

const PdfThumbnail: React.FC<ThumbnailProps> = ({
  proxy,
  originalPage,
  logicalPage,
  rotation,
  active,
  annCount,
  canDelete,
  onSelect,
  onRotate,
  onDelete,
}) => {
  const cRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    let cancelled = false;
    const canvas = cRef.current;
    if (!proxy || !canvas) return;
    (async () => {
      try {
        const page = await proxy.getPage(originalPage);
        if (cancelled) return;
        const vp0 = page.getViewport({ scale: 1, rotation });
        const scale = 112 / vp0.width;
        const vp = page.getViewport({ scale, rotation });
        canvas.width = Math.floor(vp.width);
        canvas.height = Math.floor(vp.height);
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        await page.render({ canvasContext: ctx, viewport: vp, canvas }).promise;
      } catch {
        // ignore
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [proxy, originalPage, rotation]);

  return (
    <div
      onClick={onSelect}
      className={`group relative flex flex-col items-center gap-1 p-2 rounded cursor-pointer transition-colors ${
        active ? 'bg-[#d91e18]/18 ring-2 ring-[#d91e18]' : 'hover:bg-black/5'
      }`}
    >
      <div className="relative bg-white shadow border border-[#b0b3b8]">
        <canvas ref={cRef} className="block max-w-[112px] h-auto" />
        <div className="opacity-0 group-hover:opacity-100 absolute top-1 right-1 flex gap-0.5 transition-opacity">
          <button
            type="button"
            title="Rotate page"
            onClick={(e) => {
              e.stopPropagation();
              onRotate();
            }}
            className="w-5 h-5 rounded bg-black/70 text-white flex items-center justify-center hover:bg-black"
          >
            <RotateCw className="w-3 h-3" />
          </button>
          {canDelete && (
            <button
              type="button"
              title="Delete page"
              onClick={(e) => {
                e.stopPropagation();
                onDelete();
              }}
              className="w-5 h-5 rounded bg-[#dc2626]/90 text-white flex items-center justify-center hover:bg-[#b91c1c]"
            >
              <Trash2 className="w-3 h-3" />
            </button>
          )}
        </div>
      </div>
      <div className="text-[11px] font-medium text-[#374151] tabular-nums">
        {logicalPage}
        {annCount > 0 && <span className="text-[#b91c1c]"> · {annCount}</span>}
      </div>
    </div>
  );
};

export const AdobeReaderApp: React.FC<AdobeReaderAppProps> = ({
  files,
  openFileId,
  openFileSeq,
  onSavePdfFile,
  onShowToast,
  onOpenFinderDialog,
  onUnsavedStateChange,
}) => {
  const [tabs, setTabs] = useState<PdfTabDoc[]>([]);
  const [activeTabId, setActiveTabId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [tool, setTool] = useState<PdfTool>('select');
  const [activeColor, setActiveColor] = useState('#facc15');
  const [strokeWidth, setStrokeWidth] = useState(2.5);
  const [fontSize, setFontSize] = useState(13);
  const [activeStamp, setActiveStamp] = useState<StampPreset>('APPROVED');
  const [displayMode, setDisplayMode] = useState<ViewDisplayMode>('continuous');
  const [leftTab, setLeftTab] = useState<LeftPaneTab>('thumbnails');
  const [rightTab, setRightTab] = useState<RightPaneTab>('comment');
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const [readMode, setReadMode] = useState(false);
  const [selectedAnnId, setSelectedAnnId] = useState<string | null>(null);
  const [layerVisible, setLayerVisible] = useState({
    annotations: true,
    signatures: true,
    stamps: true,
    drawings: true,
  });

  // Search state
  const [findOpen, setFindOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [matchIdx, setMatchIdx] = useState(0);

  // Signatures persisted locally
  const [savedSignature, setSavedSignature] = useState<string | null>(() => {
    try {
      return localStorage.getItem('webintosh_reader_sig');
    } catch {
      return null;
    }
  });
  const [savedInitials, setSavedInitials] = useState<string | null>(() => {
    try {
      return localStorage.getItem('webintosh_reader_init');
    } catch {
      return null;
    }
  });
  const [sigModal, setSigModal] = useState<{
    mode: 'signature' | 'initials';
    pendingPos?: { page: number; x: number; y: number };
  } | null>(null);

  // Modals
  const [propsOpen, setPropsOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [passwordReq, setPasswordReq] = useState<{
    fileName: string;
    bytes: Uint8Array;
    error?: string;
  } | null>(null);

  // Comments & Bookmarks UI state
  const [commentFilter, setCommentFilter] = useState<'all' | CommentStatus>('all');
  const [commentQuery, setCommentQuery] = useState('');
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [newBookmarkTitle, setNewBookmarkTitle] = useState('');
  const [pageInput, setPageInput] = useState('1');
  const [dragFileOver, setDragFileOver] = useState(false);

  // Read Out Loud (Web Speech API)
  const [speaking, setSpeaking] = useState(false);
  const [speechRate, setSpeechRate] = useState(1);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const attachInputRef = useRef<HTMLInputElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const lastOpenRef = useRef<string>('');
  const panStateRef = useRef<{ x: number; y: number; sl: number; st: number } | null>(null);

  const activeDoc = useMemo(() => tabs.find((t) => t.id === activeTabId) || null, [tabs, activeTabId]);

  const notify = useCallback(
    (msg: string) => {
      onShowToast?.(msg);
    },
    [onShowToast]
  );

  // Load raw PDF bytes via pdfjs-dist into a rich tab
  const loadPdfFromBytes = useCallback(
    async (
      fileName: string,
      bytes: Uint8Array,
      opts?: { password?: string; defaultBookmarks?: PdfBookmark[] }
    ) => {
      try {
        const copyForJs = bytes.slice();
        const loadingTask = pdfjsLib.getDocument({
          data: copyForJs,
          password: opts?.password,
        });
        const proxy = await loadingTask.promise;
        const pageSizes: { width: number; height: number }[] = [];
        const pageTexts: string[] = [];

        for (let p = 1; p <= proxy.numPages; p++) {
          const pg = await proxy.getPage(p);
          const vp = pg.getViewport({ scale: 1 });
          pageSizes.push({ width: vp.width, height: vp.height });
          try {
            const tc = await pg.getTextContent();
            pageTexts.push(
              tc.items
                .map((it) => ('str' in it ? it.str : ''))
                .join(' ')
            );
          } catch {
            pageTexts.push('');
          }
        }

        let info: Record<string, string> = {};
        try {
          const metaObj = await proxy.getMetadata();
          info = (metaObj?.info as unknown as Record<string, string>) || {};
        } catch {
          // ignore
        }

        // Parse real PDF outline/bookmarks
        let bookmarks: PdfBookmark[] = opts?.defaultBookmarks || [];
        if (bookmarks.length === 0) {
          try {
            const outline = await proxy.getOutline();
            if (outline && outline.length > 0) {
              const collected: PdfBookmark[] = [];
              const walk = async (items: typeof outline, level: number) => {
                for (const item of items) {
                  let pageNum = 1;
                  try {
                    if (typeof item.dest === 'string') {
                      const dest = await proxy.getDestination(item.dest);
                      if (dest && dest[0]) pageNum = (await proxy.getPageIndex(dest[0])) + 1;
                    } else if (Array.isArray(item.dest) && item.dest[0]) {
                      pageNum = (await proxy.getPageIndex(item.dest[0])) + 1;
                    }
                  } catch {
                    pageNum = 1;
                  }
                  collected.push({ id: uid('bm'), title: item.title || 'Section', page: pageNum, level });
                  if (item.items?.length) await walk(item.items, level + 1);
                }
              };
              await walk(outline, 0);
              bookmarks = collected;
            }
          } catch {
            // ignore missing outline
          }
        }

        const newTab: PdfTabDoc = {
          id: uid('pdf'),
          fileName,
          rawBytes: bytes,
          pdfProxy: proxy,
          meta: {
            title: info.Title || fileName.replace(/\.pdf$/i, ''),
            author: info.Author || '—',
            subject: info.Subject || '—',
            keywords: info.Keywords || '—',
            creator: info.Creator || 'Adobe Reader XI',
            producer: info.Producer || 'PDF.js / pdf-lib',
            pdfVersion: info.PDFFormatVersion || '1.7',
            pageCount: proxy.numPages,
            fileSize: bytes.byteLength,
            fileName,
            encrypted: Boolean(opts?.password),
          },
          pageCount: proxy.numPages,
          pageSizes,
          pageTexts,
          deletedOrigPages: [],
          pageRotations: {},
          annotations: [],
          bookmarks,
          attachments: [],
          currentPage: 1,
          zoom: 1,
          dirty: false,
          undoStack: [],
          redoStack: [],
        };
        setTabs((prev) => [...prev, newTab]);
        setActiveTabId(newTab.id);
        setPageInput('1');
        setPasswordReq(null);
      } catch (err) {
        const e = err as { name?: string };
        if (e?.name === 'PasswordException') {
          setPasswordReq({
            fileName,
            bytes,
            error: opts?.password ? 'Incorrect password. Please try again.' : undefined,
          });
        } else {
          notify(`Could not open ${fileName}`);
        }
      }
    },
    [notify]
  );

  const openSampleDoc = useCallback(
    async (kind: 'welcome' | 'invoice' | 'contract') => {
      setLoading(true);
      try {
        const sample = await generateSamplePdfBytes(kind);
        await loadPdfFromBytes(sample.fileName, sample.bytes, { defaultBookmarks: sample.bookmarks });
      } finally {
        setLoading(false);
      }
    },
    [loadPdfFromBytes]
  );

  const loadPdfFromSource = useCallback(
    async (fileName: string, src: string) => {
      if (src.startsWith('data:')) {
        await loadPdfFromBytes(fileName, dataUrlToUint8(src));
        return;
      }
      const resp = await fetch(src);
      if (!resp.ok) throw new Error(`Failed to read PDF (${resp.status})`);
      const buf = await resp.arrayBuffer();
      await loadPdfFromBytes(fileName, new Uint8Array(buf));
    },
    [loadPdfFromBytes]
  );

  // Open initial Welcome PDF on launch
  useEffect(() => {
    let mounted = true;
    (async () => {
      if (openFileId) {
        const f = files.find((item) => item.id === openFileId);
        const src = f?.pdfDataUrl || f?.mediaUrl;
        if (f && src) {
          await loadPdfFromSource(f.name, src);
          if (mounted) setLoading(false);
          return;
        }
      }
      const sample = await generateSamplePdfBytes('welcome');
      if (!mounted) return;
      await loadPdfFromBytes(sample.fileName, sample.bytes, { defaultBookmarks: sample.bookmarks });
      if (mounted) setLoading(false);
    })();
    return () => {
      mounted = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Respond when user opens another PDF from Finder / Desktop / Downloads / Terminal
  useEffect(() => {
    if (!openFileId) return;
    const reqKey = `${openFileId}:${openFileSeq ?? 0}`;
    if (lastOpenRef.current === reqKey) return;
    lastOpenRef.current = reqKey;
    const f = files.find((item) => item.id === openFileId);
    const src = f?.pdfDataUrl || f?.mediaUrl;
    if (!f || !src) return;
    void loadPdfFromSource(f.name, src);
  }, [openFileId, openFileSeq, files, loadPdfFromSource]);

  useEffect(() => {
    if (activeDoc) setPageInput(String(activeDoc.currentPage));
  }, [activeDoc?.currentPage, activeDoc?.id]);

  // Close menu dropdowns on outside click
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, []);

  // Cleanup speech synthesis on unmount
  useEffect(() => {
    return () => {
      window.speechSynthesis?.cancel();
    };
  }, []);

  const updateActiveDoc = useCallback(
    (updater: (doc: PdfTabDoc) => PdfTabDoc) => {
      if (!activeTabId) return;
      setTabs((prev) => prev.map((t) => (t.id === activeTabId ? updater(t) : t)));
    },
    [activeTabId]
  );

  const pushAnnotationMutation = useCallback(
    (mutate: (anns: PdfAnnotation[]) => PdfAnnotation[]) => {
      updateActiveDoc((d) => ({
        ...d,
        undoStack: [...d.undoStack.slice(-29), d.annotations],
        redoStack: [],
        annotations: mutate(d.annotations),
        dirty: true,
      }));
    },
    [updateActiveDoc]
  );

  const handleAddAnn = useCallback(
    (ann: PdfAnnotation) => pushAnnotationMutation((anns) => [...anns, ann]),
    [pushAnnotationMutation]
  );

  const handleUpdateAnn = useCallback(
    (id: string, patch: Partial<PdfAnnotation>) =>
      updateActiveDoc((d) => ({
        ...d,
        annotations: d.annotations.map((a) => (a.id === id ? { ...a, ...patch } : a)),
        dirty: true,
      })),
    [updateActiveDoc]
  );

  const handleDeleteAnn = useCallback(
    (id: string) => {
      pushAnnotationMutation((anns) => anns.filter((a) => a.id !== id));
      if (selectedAnnId === id) setSelectedAnnId(null);
    },
    [pushAnnotationMutation, selectedAnnId]
  );

  const handleUndo = useCallback(() => {
    updateActiveDoc((d) => {
      if (d.undoStack.length === 0) return d;
      const prev = d.undoStack[d.undoStack.length - 1];
      return {
        ...d,
        undoStack: d.undoStack.slice(0, -1),
        redoStack: [d.annotations, ...d.redoStack.slice(0, 29)],
        annotations: prev,
        dirty: true,
      };
    });
  }, [updateActiveDoc]);

  const handleRedo = useCallback(() => {
    updateActiveDoc((d) => {
      if (d.redoStack.length === 0) return d;
      const next = d.redoStack[0];
      return {
        ...d,
        undoStack: [...d.undoStack, d.annotations],
        redoStack: d.redoStack.slice(1),
        annotations: next,
        dirty: true,
      };
    });
  }, [updateActiveDoc]);

  const logicalPages = useMemo(
    () => (activeDoc ? getLogicalToOriginal(activeDoc.pageCount, activeDoc.deletedOrigPages) : []),
    [activeDoc]
  );

  const goToPage = useCallback(
    (num: number) => {
      if (!activeDoc || logicalPages.length === 0) return;
      const clamped = Math.max(1, Math.min(logicalPages.length, num));
      updateActiveDoc((d) => ({ ...d, currentPage: clamped }));
      setPageInput(String(clamped));
      const el = viewportRef.current?.querySelector(`[data-logical-page="${clamped}"]`) as HTMLElement | null;
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    },
    [activeDoc, logicalPages.length, updateActiveDoc]
  );

  const setZoom = useCallback(
    (val: number) => {
      const clamped = Math.max(0.25, Math.min(4, Number(val.toFixed(2))));
      updateActiveDoc((d) => ({ ...d, zoom: clamped }));
    },
    [updateActiveDoc]
  );

  const fitWidth = useCallback(() => {
    if (!activeDoc || !viewportRef.current) return;
    const orig = logicalPages[activeDoc.currentPage - 1] || 1;
    const pw = activeDoc.pageSizes[orig - 1]?.width || 612;
    const avail = Math.max(300, viewportRef.current.clientWidth - 48);
    setZoom(avail / pw);
  }, [activeDoc, logicalPages, setZoom]);

  const fitPage = useCallback(() => {
    if (!activeDoc || !viewportRef.current) return;
    const orig = logicalPages[activeDoc.currentPage - 1] || 1;
    const ph = activeDoc.pageSizes[orig - 1]?.height || 792;
    const avail = Math.max(300, viewportRef.current.clientHeight - 48);
    setZoom(avail / ph);
  }, [activeDoc, logicalPages, setZoom]);

  const rotateAllPages = (delta: number) => {
    updateActiveDoc((d) => {
      const next: Record<number, number> = { ...d.pageRotations };
      logicalPages.forEach((_, idx) => {
        const lp = idx + 1;
        next[lp] = (((next[lp] || 0) + delta) % 360 + 360) % 360;
      });
      return { ...d, pageRotations: next, dirty: true };
    });
  };

  const rotateSinglePage = (logicalPage: number, delta: number) => {
    updateActiveDoc((d) => ({
      ...d,
      pageRotations: {
        ...d.pageRotations,
        [logicalPage]: (((d.pageRotations[logicalPage] || 0) + delta) % 360 + 360) % 360,
      },
      dirty: true,
    }));
  };

  const deleteSinglePage = (logicalPage: number) => {
    if (!activeDoc || logicalPages.length <= 1) return;
    const orig = logicalPages[logicalPage - 1];
    updateActiveDoc((d) => {
      const nextDel = [...d.deletedOrigPages, orig];
      const nextAnns = d.annotations
        .filter((a) => a.page !== logicalPage)
        .map((a) => (a.page > logicalPage ? { ...a, page: a.page - 1 } : a));
      const newCount = d.pageCount - nextDel.length;
      return {
        ...d,
        deletedOrigPages: nextDel,
        annotations: nextAnns,
        currentPage: Math.min(d.currentPage, newCount),
        dirty: true,
      };
    });
    notify(`Deleted page ${logicalPage}`);
  };

  // Real binary Save / Export PDF using pdf-lib
  const handleSaveExportPdf = async (saveToFinderOnly = false) => {
    if (!activeDoc) return;
    try {
      const exported = await exportAnnotatedPdfBytes(
        activeDoc.rawBytes,
        activeDoc.annotations,
        activeDoc.pageRotations,
        activeDoc.deletedOrigPages
      );
      if (saveToFinderOnly && onSavePdfFile) {
        const dataUrl = uint8ToDataUrl(exported, 'application/pdf');
        onSavePdfFile('documents', activeDoc.fileName, dataUrl, exported.byteLength);
        updateActiveDoc((d) => ({ ...d, dirty: false }));
        notify(`Saved ${activeDoc.fileName} to Documents`);
        return;
      }
      const blob = new Blob([exported.buffer.slice(exported.byteOffset, exported.byteOffset + exported.byteLength) as ArrayBuffer], {
        type: 'application/pdf',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = activeDoc.fileName;
      a.click();
      URL.revokeObjectURL(url);
      updateActiveDoc((d) => ({ ...d, dirty: false }));
      notify(`Exported ${activeDoc.fileName}`);
    } catch {
      notify('Could not export PDF');
    }
  };

  const savePdfRef = useRef(handleSaveExportPdf);
  savePdfRef.current = handleSaveExportPdf;

  useEffect(() => {
    const dirtyTabs = tabs.filter((d) => d.dirty);
    if (!dirtyTabs.length) {
      onUnsavedStateChange?.({ dirty: false });
      return;
    }
    const label =
      dirtyTabs.length === 1
        ? dirtyTabs[0].fileName
        : `${dirtyTabs[0].fileName} (+${dirtyTabs.length - 1})`;
    onUnsavedStateChange?.({
      dirty: true,
      docName: label,
      onSave: async () => {
        await savePdfRef.current(Boolean(onSavePdfFile));
      },
    });
  }, [tabs, onSavePdfFile, onUnsavedStateChange]);

  const handleExportText = () => {
    if (!activeDoc) return;
    const text = logicalPages
      .map((orig, i) => `--- Page ${i + 1} ---\n${activeDoc.pageTexts[orig - 1] || ''}`)
      .join('\n\n');
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = activeDoc.fileName.replace(/\.pdf$/i, '') + '.txt';
    a.click();
    URL.revokeObjectURL(url);
    notify('Exported extracted text (.txt)');
  };

  const handleToggleSpeech = () => {
    if (!activeDoc || typeof window === 'undefined' || !window.speechSynthesis) {
      notify('Speech synthesis not supported in this browser');
      return;
    }
    if (speaking) {
      window.speechSynthesis.cancel();
      setSpeaking(false);
      return;
    }
    const orig = logicalPages[activeDoc.currentPage - 1];
    const txt = activeDoc.pageTexts[orig - 1]?.trim();
    if (!txt) {
      notify('No readable text on this page');
      return;
    }
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(txt);
    utter.rate = speechRate;
    utter.onend = () => setSpeaking(false);
    utter.onerror = () => setSpeaking(false);
    setSpeaking(true);
    window.speechSynthesis.speak(utter);
  };

  const openFileFromDisk = async (file: File) => {
    if (!file.name.toLowerCase().endsWith('.pdf') && file.type !== 'application/pdf') {
      notify('Please choose a valid .pdf file');
      return;
    }
    const ab = await file.arrayBuffer();
    await loadPdfFromBytes(file.name, new Uint8Array(ab));
  };

  const requestOpenPdf = () => {
    if (onOpenFinderDialog) {
      onOpenFinderDialog({
        title: 'Open PDF',
        initialFolder: 'documents',
        accept: '.pdf,application/pdf',
        filterLabel: 'PDF',
        fileFilter: (f) => f.kind === 'pdf' || /\.pdf$/i.test(f.name),
        onSelectFinderFile: (f) => {
          const src = f.pdfDataUrl || f.mediaUrl;
          if (src) {
            void loadPdfFromSource(f.name, src);
          } else {
            notify(`No PDF data stored for "${f.name}"`);
          }
        },
        onSelectComputerFiles: (picked) => {
          if (picked[0]) void openFileFromDisk(picked[0]);
        },
      });
    } else {
      fileInputRef.current?.click();
    }
  };

  // Search matches across all pages
  const searchMatches = useMemo<SearchMatch[]>(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q || !activeDoc) return [];
    const out: SearchMatch[] = [];
    logicalPages.forEach((orig, i) => {
      const txt = activeDoc.pageTexts[orig - 1] || '';
      const lower = txt.toLowerCase();
      let idx = 0;
      let count = 0;
      while ((idx = lower.indexOf(q, idx)) !== -1 && count < 40) {
        out.push({
          page: i + 1,
          indexInPage: idx,
          text: txt.slice(Math.max(0, idx - 18), idx + q.length + 18),
        });
        idx += q.length;
        count += 1;
      }
    });
    return out;
  }, [searchQuery, activeDoc, logicalPages]);

  const jumpToMatch = (nextIndex: number) => {
    if (searchMatches.length === 0) return;
    const wrapped = (nextIndex + searchMatches.length) % searchMatches.length;
    setMatchIdx(wrapped);
    goToPage(searchMatches[wrapped].page);
  };

  // Keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      const typing = tag === 'INPUT' || tag === 'TEXTAREA';
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        setFindOpen(true);
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        if (activeDoc) setPropsOpen(true);
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        handleSaveExportPdf(false);
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'o') {
        e.preventDefault();
        requestOpenPdf();
      } else if (!typing && (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if (!typing && (e.key === 'Delete' || e.key === 'Backspace') && selectedAnnId) {
        handleDeleteAnn(selectedAnnId);
      } else if (e.key === 'Escape') {
        setOpenMenu(null);
        setTool('select');
        if (readMode) setReadMode(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // Hand tool drag-to-pan
  const handleViewportMouseDown = (e: React.MouseEvent) => {
    if (tool !== 'hand' || !viewportRef.current) return;
    panStateRef.current = {
      x: e.clientX,
      y: e.clientY,
      sl: viewportRef.current.scrollLeft,
      st: viewportRef.current.scrollTop,
    };
  };
  const handleViewportMouseMove = (e: React.MouseEvent) => {
    if (!panStateRef.current || !viewportRef.current) return;
    viewportRef.current.scrollLeft = panStateRef.current.sl - (e.clientX - panStateRef.current.x);
    viewportRef.current.scrollTop = panStateRef.current.st - (e.clientY - panStateRef.current.y);
  };
  const handleViewportMouseUp = () => {
    panStateRef.current = null;
  };

  const filteredComments = useMemo(() => {
    if (!activeDoc) return [];
    const q = commentQuery.trim().toLowerCase();
    return activeDoc.annotations.filter((a) => {
      if (commentFilter !== 'all' && a.status !== commentFilter) return false;
      if (q && !(a.text || a.stampLabel || a.type).toLowerCase().includes(q)) return false;
      return true;
    });
  }, [activeDoc, commentFilter, commentQuery]);

  const currentOrigPage = activeDoc ? logicalPages[activeDoc.currentPage - 1] || 1 : 1;
  const pageSizeLabel = activeDoc
    ? `${((activeDoc.pageSizes[currentOrigPage - 1]?.width || 612) / 72).toFixed(2)} × ${(
        (activeDoc.pageSizes[currentOrigPage - 1]?.height || 792) / 72
      ).toFixed(2)} in`
    : '—';

  const pagesToDisplay = useMemo(() => {
    if (!activeDoc) return [];
    if (displayMode === 'single') {
      const lp = activeDoc.currentPage;
      const orig = logicalPages[lp - 1];
      return orig ? [{ lp, orig }] : [];
    }
    if (displayMode === 'two-up') {
      const start = activeDoc.currentPage % 2 === 1 ? activeDoc.currentPage : activeDoc.currentPage - 1;
      return [start, start + 1]
        .filter((lp) => lp >= 1 && lp <= logicalPages.length)
        .map((lp) => ({ lp, orig: logicalPages[lp - 1] }));
    }
    return logicalPages.map((orig, i) => ({ lp: i + 1, orig }));
  }, [activeDoc, displayMode, logicalPages]);

  const menus: Record<string, { label?: string; shortcut?: string; divider?: boolean; action?: () => void }[]> = {
    File: [
      { label: 'Open…', shortcut: '⌘O', action: requestOpenPdf },
      { label: 'New Quick Start Guide', action: () => openSampleDoc('welcome') },
      { label: 'New Sample Invoice', action: () => openSampleDoc('invoice') },
      { label: 'New Service Agreement', action: () => openSampleDoc('contract') },
      { divider: true },
      { label: 'Save to Finder (Documents)', action: () => handleSaveExportPdf(true) },
      { label: 'Save As Annotated PDF…', shortcut: '⌘S', action: () => handleSaveExportPdf(false) },
      { label: 'Export as Plain Text (.txt)', action: handleExportText },
      { divider: true },
      { label: 'Properties…', shortcut: '⌘D', action: () => activeDoc && setPropsOpen(true) },
      { label: 'Print…', shortcut: '⌘P', action: () => window.print() },
    ],
    Edit: [
      { label: 'Undo', shortcut: '⌘Z', action: handleUndo },
      { label: 'Redo', shortcut: '⇧⌘Z', action: handleRedo },
      { divider: true },
      { label: 'Find…', shortcut: '⌘F', action: () => setFindOpen(true) },
      { label: 'Take a Snapshot', action: () => { setTool('snapshot'); notify('Drag a rectangle on any page to save PNG snapshot'); } },
    ],
    View: [
      { label: 'Zoom In', shortcut: '⌘+', action: () => activeDoc && setZoom(activeDoc.zoom + 0.15) },
      { label: 'Zoom Out', shortcut: '⌘-', action: () => activeDoc && setZoom(activeDoc.zoom - 0.15) },
      { label: 'Actual Size (100%)', action: () => setZoom(1) },
      { label: 'Fit Page', action: fitPage },
      { label: 'Fit Width', action: fitWidth },
      { divider: true },
      { label: 'Single Page View', action: () => setDisplayMode('single') },
      { label: 'Enable Scrolling', action: () => setDisplayMode('continuous') },
      { label: 'Two Page View', action: () => setDisplayMode('two-up') },
      { label: 'Two Page Scrolling', action: () => setDisplayMode('two-up-continuous') },
      { divider: true },
      { label: 'Rotate Clockwise', action: () => rotateAllPages(90) },
      { label: 'Rotate Counterclockwise', action: () => rotateAllPages(-90) },
      { divider: true },
      { label: readMode ? 'Exit Read Mode' : 'Read Mode', action: () => setReadMode((v) => !v) },
      { label: 'Read Out Loud (Start/Stop)', action: handleToggleSpeech },
    ],
    Window: [
      { label: leftTab ? 'Hide Left Navigation Pane' : 'Show Left Navigation Pane', action: () => setLeftTab(leftTab ? null : 'thumbnails') },
      { label: rightTab ? 'Hide Tools Pane' : 'Show Tools Pane', action: () => setRightTab(rightTab ? null : 'comment') },
      { divider: true },
      { label: 'Tools Panel', action: () => setRightTab('tools') },
      { label: 'Fill & Sign Panel', action: () => setRightTab('sign') },
      { label: 'Comment Panel', action: () => setRightTab('comment') },
    ],
    Help: [
      { label: 'About Adobe Reader XI…', action: () => setAboutOpen(true) },
      { label: 'Open Quick Start Guide', action: () => openSampleDoc('welcome') },
    ],
  };

  return (
    <div
      className="flex flex-col flex-1 min-h-0 bg-[#525659] text-[#1f2937] text-[12px] select-none relative"
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault();
          setDragFileOver(true);
        }
      }}
      onDragLeave={() => setDragFileOver(false)}
      onDrop={(e) => {
        setDragFileOver(false);
        const f = e.dataTransfer.files?.[0];
        if (f) {
          e.preventDefault();
          openFileFromDisk(f);
        }
      }}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept=".pdf,application/pdf"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) openFileFromDisk(f);
          e.target.value = '';
        }}
      />
      <input
        ref={attachInputRef}
        type="file"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (!f || !activeDoc) return;
          const reader = new FileReader();
          reader.onload = () => {
            updateActiveDoc((d) => ({
              ...d,
              attachments: [
                ...d.attachments,
                { id: uid('att'), name: f.name, size: f.size, dataUrl: reader.result as string, addedAt: nowShort() },
              ],
            }));
            notify(`Attached ${f.name}`);
          };
          reader.readAsDataURL(f);
          e.target.value = '';
        }}
      />

      {/* Classic Adobe Reader XI Menu Bar */}
      {!readMode && (
        <div
          ref={menuRef}
          className="h-[24px] shrink-0 bg-gradient-to-b from-[#f3f3f4] to-[#e4e5e7] border-b border-[#c1c3c8] px-2 flex items-center justify-between"
        >
          <div className="flex items-center gap-0.5">
            {Object.keys(menus).map((key) => (
              <div key={key} className="relative">
                <button
                  type="button"
                  onMouseEnter={() => openMenu && setOpenMenu(key)}
                  onClick={() => setOpenMenu(openMenu === key ? null : key)}
                  className={`px-2 py-0.5 rounded-[3px] text-[11.5px] whitespace-nowrap ${
                    openMenu === key ? 'bg-[#d91e18] text-white' : 'hover:bg-black/10 text-[#1f2937]'
                  }`}
                >
                  {key}
                </button>
                {openMenu === key && (
                  <div className="absolute left-0 top-[22px] z-[995] min-w-[230px] rounded bg-[#f7f7f8] border border-[#b0b3b8] shadow-xl py-1 text-[12px]">
                    {menus[key].map((it, i) =>
                      it.divider ? (
                        <div key={i} className="my-1 border-t border-[#d1d5db]" />
                      ) : (
                        <button
                          key={i}
                          type="button"
                          onClick={() => {
                            setOpenMenu(null);
                            it.action?.();
                          }}
                          className="w-full px-3 py-1 flex items-center justify-between gap-4 hover:bg-[#d91e18] hover:text-white text-left whitespace-nowrap"
                        >
                          <span>{it.label}</span>
                          {it.shortcut && <span className="text-[11px] opacity-60">{it.shortcut}</span>}
                        </button>
                      )
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
          <span className="text-[11px] text-[#525659] font-medium">Adobe Reader XI · 11.0.23</span>
        </div>
      )}

      {/* Authentic Silver Reader XI Toolbar */}
      {!readMode && (
        <div className="h-[40px] shrink-0 bg-gradient-to-b from-[#e9eaec] via-[#dddfe3] to-[#d0d3d8] border-b border-[#9ea3ab] px-2 flex items-center gap-1 overflow-x-auto mac-scrollbar">
          {/* File actions */}
          <button
            type="button"
            title="Open PDF (⌘O)"
            onClick={requestOpenPdf}
            className="p-1.5 rounded hover:bg-black/10 text-[#2c3035] shrink-0"
          >
            <FolderOpen className="w-4 h-4" />
          </button>
          <button
            type="button"
            title="Save / Export Annotated PDF (⌘S)"
            onClick={() => handleSaveExportPdf(false)}
            disabled={!activeDoc}
            className="p-1.5 rounded hover:bg-black/10 disabled:opacity-40 text-[#2c3035] shrink-0"
          >
            <Save className="w-4 h-4" />
          </button>
          <button
            type="button"
            title="Print PDF"
            onClick={() => window.print()}
            disabled={!activeDoc}
            className="p-1.5 rounded hover:bg-black/10 disabled:opacity-40 text-[#2c3035] shrink-0"
          >
            <Printer className="w-4 h-4" />
          </button>
          <div className="w-[1px] h-5 bg-[#9ea3ab] mx-1 shrink-0" />

          {/* Undo / Redo */}
          <button
            type="button"
            title="Undo (⌘Z)"
            onClick={handleUndo}
            disabled={!activeDoc || activeDoc.undoStack.length === 0}
            className="p-1.5 rounded hover:bg-black/10 disabled:opacity-35 shrink-0"
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title="Redo (⇧⌘Z)"
            onClick={handleRedo}
            disabled={!activeDoc || activeDoc.redoStack.length === 0}
            className="p-1.5 rounded hover:bg-black/10 disabled:opacity-35 shrink-0"
          >
            <Redo2 className="w-3.5 h-3.5" />
          </button>
          <div className="w-[1px] h-5 bg-[#9ea3ab] mx-1 shrink-0" />

          {/* Page Navigation */}
          <button
            type="button"
            title="First Page"
            onClick={() => goToPage(1)}
            disabled={!activeDoc || activeDoc.currentPage <= 1}
            className="p-1 rounded hover:bg-black/10 disabled:opacity-35 shrink-0"
          >
            <ChevronsLeft className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title="Previous Page"
            onClick={() => activeDoc && goToPage(activeDoc.currentPage - 1)}
            disabled={!activeDoc || activeDoc.currentPage <= 1}
            className="p-1 rounded hover:bg-black/10 disabled:opacity-35 shrink-0"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const n = parseInt(pageInput, 10);
              if (!Number.isNaN(n)) goToPage(n);
            }}
            className="flex items-center gap-1 shrink-0"
          >
            <input
              type="text"
              value={pageInput}
              onChange={(e) => setPageInput(e.target.value)}
              className="w-9 h-[22px] text-center bg-white border border-[#9ea3ab] rounded-[2px] text-[11.5px] tabular-nums outline-none"
            />
            <span className="text-[11.5px] text-[#374151] tabular-nums whitespace-nowrap">
              / {logicalPages.length || 0}
            </span>
          </form>
          <button
            type="button"
            title="Next Page"
            onClick={() => activeDoc && goToPage(activeDoc.currentPage + 1)}
            disabled={!activeDoc || activeDoc.currentPage >= logicalPages.length}
            className="p-1 rounded hover:bg-black/10 disabled:opacity-35 shrink-0"
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title="Last Page"
            onClick={() => goToPage(logicalPages.length)}
            disabled={!activeDoc || activeDoc.currentPage >= logicalPages.length}
            className="p-1 rounded hover:bg-black/10 disabled:opacity-35 shrink-0"
          >
            <ChevronsRight className="w-3.5 h-3.5" />
          </button>
          <div className="w-[1px] h-5 bg-[#9ea3ab] mx-1 shrink-0" />

          {/* Cursor / Snapshot Tools */}
          <button
            type="button"
            title="Select Tool"
            onClick={() => setTool('select')}
            className={`p-1.5 rounded shrink-0 ${tool === 'select' ? 'bg-[#b8bcc4] ring-1 ring-[#6b7280]' : 'hover:bg-black/10'}`}
          >
            <MousePointer2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title="Hand Tool (Pan)"
            onClick={() => setTool('hand')}
            className={`p-1.5 rounded shrink-0 ${tool === 'hand' ? 'bg-[#b8bcc4] ring-1 ring-[#6b7280]' : 'hover:bg-black/10'}`}
          >
            <Hand className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title="Snapshot Tool (Export region as PNG)"
            onClick={() => {
              setTool('snapshot');
              notify('Drag over any area on a page to save PNG snapshot');
            }}
            className={`p-1.5 rounded shrink-0 ${tool === 'snapshot' ? 'bg-[#b8bcc4] ring-1 ring-[#6b7280]' : 'hover:bg-black/10'}`}
          >
            <Camera className="w-3.5 h-3.5" />
          </button>
          <div className="w-[1px] h-5 bg-[#9ea3ab] mx-1 shrink-0" />

          {/* Zoom Controls */}
          <button
            type="button"
            title="Zoom Out"
            onClick={() => activeDoc && setZoom(activeDoc.zoom - 0.15)}
            className="p-1 rounded hover:bg-black/10 shrink-0"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <select
            value={activeDoc ? String(Math.round(activeDoc.zoom * 100)) : '100'}
            onChange={(e) => {
              const v = e.target.value;
              if (v === 'fit-page') fitPage();
              else if (v === 'fit-width') fitWidth();
              else setZoom(Number(v) / 100);
            }}
            className="h-[22px] px-1 bg-white border border-[#9ea3ab] rounded-[2px] text-[11.5px] tabular-nums outline-none shrink-0"
          >
            {activeDoc && ![50, 75, 100, 125, 150, 200, 300].includes(Math.round(activeDoc.zoom * 100)) && (
              <option value={String(Math.round(activeDoc.zoom * 100))}>
                {Math.round(activeDoc.zoom * 100)}%
              </option>
            )}
            <option value="50">50%</option>
            <option value="75">75%</option>
            <option value="100">100%</option>
            <option value="125">125%</option>
            <option value="150">150%</option>
            <option value="200">200%</option>
            <option value="300">300%</option>
            <option value="fit-page">Fit Page</option>
            <option value="fit-width">Fit Width</option>
          </select>
          <button
            type="button"
            title="Zoom In"
            onClick={() => activeDoc && setZoom(activeDoc.zoom + 0.15)}
            className="p-1 rounded hover:bg-black/10 shrink-0"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <div className="w-[1px] h-5 bg-[#9ea3ab] mx-1 shrink-0" />

          {/* Rotate & Read Mode */}
          <button type="button" title="Rotate Counterclockwise" onClick={() => rotateAllPages(-90)} className="p-1.5 rounded hover:bg-black/10 shrink-0">
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
          <button type="button" title="Rotate Clockwise" onClick={() => rotateAllPages(90)} className="p-1.5 rounded hover:bg-black/10 shrink-0">
            <RotateCw className="w-3.5 h-3.5" />
          </button>
          <button type="button" title="Read Mode" onClick={() => setReadMode(true)} className="p-1.5 rounded hover:bg-black/10 shrink-0">
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title="Find in Document (⌘F)"
            onClick={() => setFindOpen((v) => !v)}
            className={`p-1.5 rounded shrink-0 ${findOpen ? 'bg-[#b8bcc4] ring-1 ring-[#6b7280]' : 'hover:bg-black/10'}`}
          >
            <Search className="w-3.5 h-3.5" />
          </button>
          <div className="w-[1px] h-5 bg-[#9ea3ab] mx-1 shrink-0" />

          {/* Quick Annotate Shortcuts */}
          <button
            type="button"
            title="Add Sticky Note"
            onClick={() => setTool('sticky')}
            className={`p-1.5 rounded shrink-0 ${tool === 'sticky' ? 'bg-[#fde047] ring-1 ring-[#b45309]' : 'hover:bg-black/10'}`}
          >
            <StickyNote className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title="Highlight Text / Area"
            onClick={() => setTool('highlight')}
            className={`p-1.5 rounded shrink-0 ${tool === 'highlight' ? 'bg-[#fde047] ring-1 ring-[#b45309]' : 'hover:bg-black/10'}`}
          >
            <Highlighter className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title="Fill & Sign"
            onClick={() => setRightTab(rightTab === 'sign' ? null : 'sign')}
            className={`px-2 py-1 rounded text-[11.5px] font-semibold flex items-center gap-1 whitespace-nowrap shrink-0 ${
              rightTab === 'sign' ? 'bg-[#d91e18] text-white' : 'hover:bg-black/10 text-[#991b1b]'
            }`}
          >
            <PenTool className="w-3.5 h-3.5" /> Sign
          </button>

          <div className="flex-1" />

          {/* Classic Adobe Reader XI Right Task Pane Switcher */}
          <div className="flex items-center gap-0.5 bg-[#bfc3ca] p-0.5 rounded-[4px] border border-[#9ea3ab] shrink-0">
            {([
              ['tools', 'Tools'],
              ['sign', 'Fill & Sign'],
              ['comment', 'Comment'],
            ] as const).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setRightTab(rightTab === key ? null : key)}
                className={`px-2.5 py-0.5 rounded-[3px] text-[11px] font-semibold whitespace-nowrap transition-colors ${
                  rightTab === key ? 'bg-white text-[#b91c1c] shadow-sm' : 'text-[#374151] hover:text-black'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Multi-Document Tab Strip */}
      {!readMode && (
        <div className="h-[26px] shrink-0 bg-[#c8cbd0] border-b border-[#9ea3ab] px-1.5 flex items-end gap-1 overflow-x-auto mac-scrollbar">
          {tabs.map((tDoc) => {
            const active = tDoc.id === activeTabId;
            return (
              <div
                key={tDoc.id}
                onClick={() => setActiveTabId(tDoc.id)}
                className={`h-[22px] max-w-[210px] px-2.5 rounded-t-[4px] border border-b-0 flex items-center gap-1.5 text-[11px] cursor-pointer ${
                  active
                    ? 'bg-[#e9eaec] border-[#8b9098] font-semibold text-[#111827]'
                    : 'bg-[#d5d7dc] border-[#a3a7af] text-[#4b5563] hover:bg-[#dfe1e5]'
                }`}
              >
                <FileText className="w-3 h-3 text-[#d91e18] shrink-0" />
                <span className="truncate">{tDoc.fileName}{tDoc.dirty ? ' *' : ''}</span>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    const rem = tabs.filter((x) => x.id !== tDoc.id);
                    setTabs(rem);
                    if (activeTabId === tDoc.id) setActiveTabId(rem[0]?.id || null);
                  }}
                  className="p-0.5 rounded hover:bg-black/15"
                >
                  <X className="w-2.5 h-2.5" />
                </button>
              </div>
            );
          })}
          <button
            type="button"
            title="New Tab / Open Sample PDF"
            onClick={() => openSampleDoc('invoice')}
            className="h-[21px] px-2 rounded-t-[4px] hover:bg-black/10 text-[#374151] flex items-center"
          >
            <Plus className="w-3 h-3" />
          </button>
        </div>
      )}

      {/* Find Bar */}
      {findOpen && activeDoc && (
        <div className="h-[34px] shrink-0 bg-[#f4f5f6] border-b border-[#b0b3b8] px-3 flex items-center justify-between gap-2 text-[11.5px]">
          <div className="flex items-center gap-2">
            <Search className="w-3.5 h-3.5 text-[#6b7280]" />
            <input
              autoFocus
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setMatchIdx(0);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') jumpToMatch(e.shiftKey ? matchIdx - 1 : matchIdx + 1);
              }}
              placeholder="Find in PDF…"
              className="w-56 h-[22px] px-2 bg-white border border-[#9ea3ab] rounded-[2px] outline-none focus:border-[#d91e18]"
            />
            <span className="text-[#4b5563] tabular-nums whitespace-nowrap">
              {searchQuery.trim()
                ? searchMatches.length > 0
                  ? `${matchIdx + 1} of ${searchMatches.length}`
                  : '0 matches'
                : 'Type to search'}
            </span>
            <button
              type="button"
              onClick={() => jumpToMatch(matchIdx - 1)}
              disabled={searchMatches.length === 0}
              className="px-1.5 py-0.5 rounded border border-[#b0b3b8] bg-white hover:bg-[#e5e7eb] disabled:opacity-40"
            >
              Prev
            </button>
            <button
              type="button"
              onClick={() => jumpToMatch(matchIdx + 1)}
              disabled={searchMatches.length === 0}
              className="px-1.5 py-0.5 rounded border border-[#b0b3b8] bg-white hover:bg-[#e5e7eb] disabled:opacity-40"
            >
              Next
            </button>
          </div>
          <button
            type="button"
            onClick={() => {
              setFindOpen(false);
              setSearchQuery('');
            }}
            className="p-1 rounded hover:bg-black/10"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Read Mode Floating Exit Bar */}
      {readMode && (
        <div className="fixed top-10 left-1/2 -translate-x-1/2 z-[1010] px-3 py-1.5 rounded bg-black/75 text-white flex items-center gap-3 text-[12px] shadow-xl">
          <button type="button" onClick={() => activeDoc && goToPage(activeDoc.currentPage - 1)}>
            <ChevronLeft className="w-4 h-4" />
          </button>
          <span className="tabular-nums">{activeDoc?.currentPage || 1} / {logicalPages.length}</span>
          <button type="button" onClick={() => activeDoc && goToPage(activeDoc.currentPage + 1)}>
            <ChevronRight className="w-4 h-4" />
          </button>
          <div className="w-[1px] h-4 bg-white/30" />
          <button type="button" onClick={() => setReadMode(false)} className="font-semibold hover:text-[#fca5a5]">
            Exit Read Mode
          </button>
        </div>
      )}

      {/* Main Workspace */}
      <div className="flex flex-1 min-h-0 overflow-hidden">
        {/* Left Navigation Icon Rail */}
        {!readMode && activeDoc && (
          <div className="w-[34px] shrink-0 bg-[#dcdedf] border-r border-[#a9adb4] flex flex-col items-center py-2 gap-1.5">
            {([
              ['thumbnails', FileText, 'Page Thumbnails'],
              ['bookmarks', Bookmark, 'Bookmarks'],
              ['attachments', Paperclip, 'Attachments'],
              ['layers', Layers, 'Layers'],
            ] as const).map(([key, Icon, label]) => (
              <button
                key={key}
                type="button"
                title={label}
                onClick={() => setLeftTab(leftTab === key ? null : key)}
                className={`w-6 h-6 rounded flex items-center justify-center ${
                  leftTab === key ? 'bg-[#d91e18] text-white' : 'text-[#4b5563] hover:bg-black/10'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
              </button>
            ))}
          </div>
        )}

        {/* Left Collapsible Drawer */}
        {!readMode && activeDoc && leftTab && (
          <aside className="w-[186px] shrink-0 bg-[#eceeef] border-r border-[#a9adb4] flex flex-col min-h-0">
            <div className="h-7 px-2.5 bg-[#e1e3e6] border-b border-[#c1c4ca] flex items-center justify-between text-[11.5px] font-semibold">
              <span className="capitalize">{leftTab}</span>
              <button type="button" onClick={() => setLeftTab(null)} className="p-0.5 hover:bg-black/10 rounded">
                <X className="w-3 h-3" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto mac-scrollbar p-2 space-y-2">
              {leftTab === 'thumbnails' &&
                logicalPages.map((orig, idx) => (
                  <PdfThumbnail
                    key={`${activeDoc.id}-${orig}`}
                    proxy={activeDoc.pdfProxy}
                    originalPage={orig}
                    logicalPage={idx + 1}
                    rotation={activeDoc.pageRotations[idx + 1] || 0}
                    active={activeDoc.currentPage === idx + 1}
                    annCount={activeDoc.annotations.filter((a) => a.page === idx + 1).length}
                    canDelete={logicalPages.length > 1}
                    onSelect={() => goToPage(idx + 1)}
                    onRotate={() => rotateSinglePage(idx + 1, 90)}
                    onDelete={() => deleteSinglePage(idx + 1)}
                  />
                ))}

              {leftTab === 'bookmarks' && (
                <div className="space-y-2">
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (!newBookmarkTitle.trim()) return;
                      updateActiveDoc((d) => ({
                        ...d,
                        bookmarks: [
                          ...d.bookmarks,
                          { id: uid('bm'), title: newBookmarkTitle.trim(), page: d.currentPage, level: 0, custom: true },
                        ],
                      }));
                      setNewBookmarkTitle('');
                    }}
                    className="flex gap-1"
                  >
                    <input
                      value={newBookmarkTitle}
                      onChange={(e) => setNewBookmarkTitle(e.target.value)}
                      placeholder={`Bookmark p.${activeDoc.currentPage}`}
                      className="flex-1 min-w-0 px-1.5 py-1 rounded bg-white border border-[#b0b3b8] text-[11px] outline-none"
                    />
                    <button
                      type="submit"
                      className="px-2 rounded bg-[#d91e18] text-white text-[11px] hover:bg-[#b91c1c]"
                    >
                      <Plus className="w-3 h-3" />
                    </button>
                  </form>
                  {activeDoc.bookmarks.length === 0 ? (
                    <div className="text-[11px] text-[#6b7280] text-center py-6">No bookmarks yet</div>
                  ) : (
                    activeDoc.bookmarks.map((bm) => (
                      <div
                        key={bm.id}
                        className="group flex items-center justify-between gap-1 px-2 py-1 rounded hover:bg-black/10 text-[11.5px] cursor-pointer"
                        style={{ paddingLeft: `${8 + bm.level * 12}px` }}
                        onClick={() => goToPage(bm.page)}
                      >
                        <span className="truncate flex items-center gap-1">
                          <Bookmark className="w-3 h-3 text-[#d91e18] shrink-0" />
                          {bm.title}
                        </span>
                        <span className="flex items-center gap-1 text-[10.5px] text-[#6b7280] tabular-nums shrink-0">
                          {bm.page}
                          {bm.custom && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                updateActiveDoc((d) => ({
                                  ...d,
                                  bookmarks: d.bookmarks.filter((x) => x.id !== bm.id),
                                }));
                              }}
                              className="opacity-0 group-hover:opacity-100 hover:text-[#dc2626]"
                            >
                              <X className="w-2.5 h-2.5" />
                            </button>
                          )}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              )}

              {leftTab === 'attachments' && (
                <div className="space-y-2">
                  <button
                    type="button"
                    onClick={() => attachInputRef.current?.click()}
                    className="w-full py-1.5 rounded bg-white border border-[#b0b3b8] hover:bg-[#f3f4f6] text-[11.5px] font-medium flex items-center justify-center gap-1"
                  >
                    <FilePlus2 className="w-3.5 h-3.5" /> Attach File…
                  </button>
                  {activeDoc.attachments.length === 0 ? (
                    <div className="text-[11px] text-[#6b7280] text-center py-6">No attached files</div>
                  ) : (
                    activeDoc.attachments.map((att) => (
                      <div key={att.id} className="p-2 rounded bg-white border border-[#d1d5db] space-y-1 text-[11px]">
                        <div className="font-medium truncate">{att.name}</div>
                        <div className="flex items-center justify-between text-[#6b7280]">
                          <span>{formatBytes(att.size)}</span>
                          <div className="flex gap-1">
                            <a href={att.dataUrl} download={att.name} className="hover:text-[#111827]">
                              <Download className="w-3 h-3" />
                            </a>
                            <button
                              type="button"
                              onClick={() =>
                                updateActiveDoc((d) => ({
                                  ...d,
                                  attachments: d.attachments.filter((x) => x.id !== att.id),
                                }))
                              }
                              className="hover:text-[#dc2626]"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}

              {leftTab === 'layers' && (
                <div className="space-y-1.5 text-[12px]">
                  {([
                    ['annotations', 'Notes & Markups'],
                    ['drawings', 'Drawings & Shapes'],
                    ['stamps', 'Stamps'],
                    ['signatures', 'Signatures & Initials'],
                  ] as const).map(([key, label]) => (
                    <label key={key} className="flex items-center gap-2 px-2 py-1.5 rounded hover:bg-black/5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={layerVisible[key]}
                        onChange={(e) => setLayerVisible((l) => ({ ...l, [key]: e.target.checked }))}
                      />
                      <span>{label}</span>
                    </label>
                  ))}
                </div>
              )}
            </div>
          </aside>
        )}

        {/* Center PDF Viewport */}
        <div
          ref={viewportRef}
          onMouseDown={handleViewportMouseDown}
          onMouseMove={handleViewportMouseMove}
          onMouseUp={handleViewportMouseUp}
          onMouseLeave={handleViewportMouseUp}
          className={`flex-1 min-w-0 overflow-auto mac-scrollbar bg-[#525659] p-6 ${
            tool === 'hand' ? 'cursor-grab active:cursor-grabbing' : ''
          }`}
        >
          {loading ? (
            <div className="h-full flex flex-col items-center justify-center text-white/80 gap-3">
              <AdobeReaderIcon size={54} />
              <div className="text-[13px]">Loading PDF document…</div>
            </div>
          ) : !activeDoc ? (
            /* Authentic Adobe Reader XI Welcome Screen */
            <div className="max-w-[680px] mx-auto my-6 rounded-lg bg-[#f3f4f6] text-[#1f2937] shadow-2xl border border-[#9ea3ab] overflow-hidden">
              <div className="bg-gradient-to-r from-[#d91e18] to-[#991b1b] p-5 text-white flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <AdobeReaderIcon size={44} />
                  <div>
                    <div className="text-[20px] font-bold leading-tight">Adobe Reader XI</div>
                    <div className="text-[12px] text-white/85">Open, read, comment, fill, sign &amp; export real PDFs</div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={requestOpenPdf}
                  className="px-4 py-2 rounded bg-white text-[#b91c1c] font-semibold text-[12px] hover:bg-neutral-100 shadow"
                >
                  Open PDF…
                </button>
              </div>
              <div className="p-5 space-y-3">
                <div className="text-[12.5px] font-semibold text-[#374151]">Sample Documents</div>
                <div className="grid sm:grid-cols-3 gap-3">
                  {([
                    ['welcome', 'Quick Start Guide', '4 pages · Features & shortcuts'],
                    ['invoice', 'Enterprise Invoice', '2 pages · Stamp & sign ready'],
                    ['contract', 'Service Agreement', '3 pages · Legal markup copy'],
                  ] as const).map(([key, title, desc]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => openSampleDoc(key)}
                      className="p-3.5 rounded bg-white border border-[#d1d5db] hover:border-[#d91e18] text-left space-y-1 transition-colors"
                    >
                      <FileText className="w-6 h-6 text-[#d91e18]" />
                      <div className="font-semibold text-[12.5px]">{title}</div>
                      <div className="text-[11px] text-[#6b7280]">{desc}</div>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <div
              className={`mx-auto flex ${
                displayMode === 'two-up' || displayMode === 'two-up-continuous'
                  ? 'flex-wrap justify-center gap-5 max-w-[1600px]'
                  : 'flex-col items-center gap-5'
              }`}
            >
              {pagesToDisplay.map(({ lp, orig }) => (
                <PdfPageView
                  key={`${activeDoc.id}-${orig}-${displayMode}`}
                  doc={activeDoc}
                  logicalPage={lp}
                  originalPage={orig}
                  zoom={activeDoc.zoom}
                  rotation={activeDoc.pageRotations[lp] || 0}
                  tool={tool}
                  activeColor={activeColor}
                  strokeWidth={strokeWidth}
                  fontSize={fontSize}
                  activeStamp={activeStamp}
                  savedSignature={savedSignature}
                  savedInitials={savedInitials}
                  layerVisible={layerVisible}
                  selectedAnnId={selectedAnnId}
                  searchQuery={searchQuery}
                  onSelectAnn={setSelectedAnnId}
                  onAddAnn={handleAddAnn}
                  onUpdateAnn={handleUpdateAnn}
                  onDeleteAnn={handleDeleteAnn}
                  onOpenSignatureModal={(mode, pendingPos) => setSigModal({ mode, pendingPos })}
                  onSnapshotData={(url) => {
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = `${activeDoc.fileName.replace(/\.pdf$/i, '')}_p${lp}_snapshot.png`;
                    a.click();
                    notify(`Saved snapshot PNG from page ${lp}`);
                  }}
                  onPageVisible={
                    displayMode === 'continuous' || displayMode === 'two-up-continuous'
                      ? (visPage) =>
                          setTabs((prev) =>
                            prev.map((t) =>
                              t.id === activeTabId && t.currentPage !== visPage ? { ...t, currentPage: visPage } : t
                            )
                          )
                      : undefined
                  }
                />
              ))}
            </div>
          )}
        </div>

        {/* Right Collapsible Adobe Reader XI Task Pane */}
        {!readMode && activeDoc && rightTab && (
          <aside className="w-[262px] shrink-0 bg-[#eceeef] border-l border-[#a9adb4] flex flex-col min-h-0">
            <div className="h-7 px-3 bg-gradient-to-b from-[#e4e6e9] to-[#d6d8dc] border-b border-[#b0b3b8] flex items-center justify-between text-[11.5px] font-semibold">
              <span>{rightTab === 'tools' ? 'Tools' : rightTab === 'sign' ? 'Fill & Sign' : 'Comment'}</span>
              <button type="button" onClick={() => setRightTab(null)} className="p-0.5 hover:bg-black/10 rounded">
                <X className="w-3 h-3" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto mac-scrollbar p-2.5 space-y-3 text-[11.5px]">
              {/* TOOLS PANE */}
              {rightTab === 'tools' && (
                <>
                  <div className="space-y-1">
                    <div className="text-[11px] font-semibold text-[#4b5563]">Document Actions</div>
                    <button
                      type="button"
                      onClick={() => handleSaveExportPdf(false)}
                      className="w-full px-2.5 py-1.5 rounded bg-[#d91e18] text-white font-semibold hover:bg-[#b91c1c] flex items-center gap-2"
                    >
                      <Save className="w-3.5 h-3.5" /> Export Annotated PDF
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSaveExportPdf(true)}
                      className="w-full px-2.5 py-1.5 rounded bg-white border border-[#c0c4ca] hover:bg-[#f3f4f6] flex items-center gap-2"
                    >
                      <Download className="w-3.5 h-3.5" /> Save to Finder (Documents)
                    </button>
                    <button
                      type="button"
                      onClick={handleExportText}
                      className="w-full px-2.5 py-1.5 rounded bg-white border border-[#c0c4ca] hover:bg-[#f3f4f6] flex items-center gap-2"
                    >
                      <FileText className="w-3.5 h-3.5" /> Export Extracted Text (.txt)
                    </button>
                    <button
                      type="button"
                      onClick={() => setPropsOpen(true)}
                      className="w-full px-2.5 py-1.5 rounded bg-white border border-[#c0c4ca] hover:bg-[#f3f4f6] flex items-center gap-2"
                    >
                      <Info className="w-3.5 h-3.5" /> Document Properties (⌘D)
                    </button>
                  </div>

                  <div className="pt-2 border-t border-[#c7c9ce] space-y-1.5">
                    <div className="text-[11px] font-semibold text-[#4b5563]">Page Display</div>
                    <div className="grid grid-cols-2 gap-1">
                      {([
                        ['single', 'Single Page'],
                        ['continuous', 'Scrolling'],
                        ['two-up', 'Two-Up'],
                        ['two-up-continuous', '2-Up Scroll'],
                      ] as const).map(([key, label]) => (
                        <button
                          key={key}
                          type="button"
                          onClick={() => setDisplayMode(key)}
                          className={`px-2 py-1 rounded border text-[11px] ${
                            displayMode === key
                              ? 'bg-[#d91e18] text-white border-[#b91c1c]'
                              : 'bg-white border-[#c0c4ca] hover:bg-[#f3f4f6]'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="pt-2 border-t border-[#c7c9ce] space-y-1.5">
                    <div className="text-[11px] font-semibold text-[#4b5563]">Zoom &amp; Rotate</div>
                    <div className="grid grid-cols-2 gap-1">
                      <button type="button" onClick={() => setZoom(1)} className="px-2 py-1 rounded bg-white border border-[#c0c4ca] hover:bg-[#f3f4f6]">Actual Size</button>
                      <button type="button" onClick={fitWidth} className="px-2 py-1 rounded bg-white border border-[#c0c4ca] hover:bg-[#f3f4f6]">Fit Width</button>
                      <button type="button" onClick={fitPage} className="px-2 py-1 rounded bg-white border border-[#c0c4ca] hover:bg-[#f3f4f6]">Fit Page</button>
                      <button type="button" onClick={() => setTool('snapshot')} className="px-2 py-1 rounded bg-white border border-[#c0c4ca] hover:bg-[#f3f4f6]">Snapshot PNG</button>
                      <button type="button" onClick={() => rotateAllPages(-90)} className="px-2 py-1 rounded bg-white border border-[#c0c4ca] hover:bg-[#f3f4f6] flex items-center justify-center gap-1">
                        <RotateCcw className="w-3 h-3" /> Rotate L
                      </button>
                      <button type="button" onClick={() => rotateAllPages(90)} className="px-2 py-1 rounded bg-white border border-[#c0c4ca] hover:bg-[#f3f4f6] flex items-center justify-center gap-1">
                        <RotateCw className="w-3 h-3" /> Rotate R
                      </button>
                    </div>
                  </div>

                  <div className="pt-2 border-t border-[#c7c9ce] space-y-2">
                    <div className="text-[11px] font-semibold text-[#4b5563]">Read Out Loud (TTS)</div>
                    <button
                      type="button"
                      onClick={handleToggleSpeech}
                      className={`w-full px-2.5 py-1.5 rounded border font-medium flex items-center justify-center gap-1.5 ${
                        speaking
                          ? 'bg-[#15803d] text-white border-[#166534]'
                          : 'bg-white border-[#c0c4ca] hover:bg-[#f3f4f6]'
                      }`}
                    >
                      {speaking ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                      {speaking ? 'Stop Reading' : 'Read This Page Aloud'}
                    </button>
                    <label className="flex items-center justify-between text-[11px] text-[#4b5563]">
                      <span>Speed: {speechRate.toFixed(1)}×</span>
                      <input
                        type="range"
                        min="0.6"
                        max="1.8"
                        step="0.2"
                        value={speechRate}
                        onChange={(e) => setSpeechRate(Number(e.target.value))}
                        className="w-28"
                      />
                    </label>
                  </div>

                  <div className="pt-2 border-t border-[#c7c9ce] space-y-1">
                    <div className="text-[11px] font-semibold text-[#4b5563]">Sample PDFs</div>
                    <button type="button" onClick={() => openSampleDoc('welcome')} className="w-full px-2 py-1 rounded bg-white border border-[#c0c4ca] hover:bg-[#f3f4f6] text-left flex items-center gap-1.5">
                      <BookOpen className="w-3 h-3 text-[#d91e18]" /> Quick Start Guide
                    </button>
                    <button type="button" onClick={() => openSampleDoc('invoice')} className="w-full px-2 py-1 rounded bg-white border border-[#c0c4ca] hover:bg-[#f3f4f6] text-left flex items-center gap-1.5">
                      <FileText className="w-3 h-3 text-[#d91e18]" /> Enterprise Invoice
                    </button>
                    <button type="button" onClick={() => openSampleDoc('contract')} className="w-full px-2 py-1 rounded bg-white border border-[#c0c4ca] hover:bg-[#f3f4f6] text-left flex items-center gap-1.5">
                      <FileText className="w-3 h-3 text-[#d91e18]" /> Service Agreement
                    </button>
                  </div>
                </>
              )}

              {/* FILL & SIGN PANE */}
              {rightTab === 'sign' && (
                <>
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-semibold text-[#4b5563]">Fill Form Tools</div>
                    <div className="grid grid-cols-2 gap-1.5">
                      {([
                        ['freetext', 'Add Text', Type],
                        ['date', 'Add Date', Calendar],
                        ['check', 'Checkmark', Check],
                        ['cross', 'Cross (X)', X],
                        ['dot', 'Dot', Circle],
                        ['line', 'Line', Minus],
                      ] as const).map(([key, label, Icon]) => (
                        <button
                          key={key}
                          type="button"
                          onClick={() => setTool(key)}
                          className={`px-2 py-2 rounded border text-[11px] font-medium flex items-center gap-1.5 ${
                            tool === key
                              ? 'bg-[#d91e18] text-white border-[#b91c1c]'
                              : 'bg-white border-[#c0c4ca] hover:bg-[#f3f4f6]'
                          }`}
                        >
                          <Icon className="w-3.5 h-3.5 shrink-0" /> {label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="pt-2 border-t border-[#c7c9ce] space-y-2">
                    <div className="text-[11px] font-semibold text-[#4b5563]">Digital Signature</div>
                    {savedSignature ? (
                      <div className="bg-white border border-[#c0c4ca] rounded p-2 space-y-1.5">
                        <img src={savedSignature} alt="Saved signature" className="h-11 mx-auto object-contain" />
                        <div className="flex gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              setTool('signature');
                              notify('Click anywhere on the PDF to place your signature');
                            }}
                            className={`flex-1 py-1 rounded text-[11px] font-semibold ${
                              tool === 'signature' ? 'bg-[#d91e18] text-white' : 'bg-[#e5e7eb] hover:bg-[#d1d5db]'
                            }`}
                          >
                            Place Signature
                          </button>
                          <button
                            type="button"
                            onClick={() => setSigModal({ mode: 'signature' })}
                            className="px-2 py-1 rounded bg-[#e5e7eb] hover:bg-[#d1d5db] text-[11px]"
                          >
                            Edit
                          </button>
                        </div>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setSigModal({ mode: 'signature' })}
                        className="w-full py-2 rounded bg-[#d91e18] text-white font-semibold hover:bg-[#b91c1c] flex items-center justify-center gap-1.5"
                      >
                        <PenTool className="w-3.5 h-3.5" /> Create Signature…
                      </button>
                    )}

                    {savedInitials ? (
                      <div className="bg-white border border-[#c0c4ca] rounded p-2 space-y-1.5">
                        <img src={savedInitials} alt="Saved initials" className="h-9 mx-auto object-contain" />
                        <div className="flex gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              setTool('initials');
                              notify('Click anywhere on the PDF to place your initials');
                            }}
                            className={`flex-1 py-1 rounded text-[11px] font-semibold ${
                              tool === 'initials' ? 'bg-[#d91e18] text-white' : 'bg-[#e5e7eb] hover:bg-[#d1d5db]'
                            }`}
                          >
                            Place Initials
                          </button>
                          <button
                            type="button"
                            onClick={() => setSigModal({ mode: 'initials' })}
                            className="px-2 py-1 rounded bg-[#e5e7eb] hover:bg-[#d1d5db] text-[11px]"
                          >
                            Edit
                          </button>
                        </div>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setSigModal({ mode: 'initials' })}
                        className="w-full py-1.5 rounded bg-white border border-[#c0c4ca] hover:bg-[#f3f4f6] font-medium"
                      >
                        + Create Initials…
                      </button>
                    )}
                  </div>

                  <div className="pt-2 border-t border-[#c7c9ce] text-[11px] text-[#4b5563]">
                    Click any tool above, then click on the PDF page. Export PDF to permanently embed your signature.
                  </div>
                </>
              )}

              {/* COMMENT & MARKUP PANE */}
              {rightTab === 'comment' && (
                <>
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-semibold text-[#4b5563]">Annotations</div>
                    <div className="grid grid-cols-4 gap-1">
                      {([
                        ['sticky', 'Sticky Note', StickyNote],
                        ['highlight', 'Highlight', Highlighter],
                        ['underline', 'Underline', Underline],
                        ['strikethrough', 'Strikethrough', Strikethrough],
                        ['freetext', 'Text Box', Type],
                        ['callout', 'Callout', MessageSquare],
                        ['ink', 'Draw Freehand', PenTool],
                        ['eraser', 'Eraser', Eraser],
                        ['line', 'Line', Minus],
                        ['arrow', 'Arrow', ArrowRight],
                        ['rect', 'Rectangle', Square],
                        ['oval', 'Oval', Circle],
                      ] as const).map(([key, label, Icon]) => (
                        <button
                          key={key}
                          type="button"
                          title={label}
                          onClick={() => setTool(key)}
                          className={`h-8 rounded border flex items-center justify-center ${
                            tool === key
                              ? 'bg-[#d91e18] text-white border-[#b91c1c]'
                              : 'bg-white border-[#c0c4ca] hover:bg-[#f3f4f6] text-[#374151]'
                          }`}
                        >
                          <Icon className="w-3.5 h-3.5" />
                        </button>
                      ))}
                    </div>

                    {/* Color Swatches */}
                    <div className="flex items-center justify-between pt-1">
                      <span className="text-[10.5px] text-[#4b5563]">Color:</span>
                      <div className="flex items-center gap-1">
                        {ANNOTATION_COLORS.map((c) => (
                          <button
                            key={c}
                            type="button"
                            onClick={() => setActiveColor(c)}
                            className={`w-4.5 h-4.5 rounded-full border ${
                              activeColor === c ? 'ring-2 ring-[#d91e18] scale-110 border-white' : 'border-black/20'
                            }`}
                            style={{ backgroundColor: c }}
                            aria-label={c}
                          />
                        ))}
                      </div>
                    </div>

                    {/* Thickness & Font Size */}
                    <div className="grid grid-cols-2 gap-2 text-[10.5px] text-[#4b5563] pt-0.5">
                      <label className="flex flex-col gap-0.5">
                        <span>Stroke: {strokeWidth}px</span>
                        <input
                          type="range"
                          min="1"
                          max="8"
                          step="0.5"
                          value={strokeWidth}
                          onChange={(e) => setStrokeWidth(Number(e.target.value))}
                        />
                      </label>
                      <label className="flex flex-col gap-0.5">
                        <span>Text: {fontSize}pt</span>
                        <input
                          type="range"
                          min="9"
                          max="28"
                          step="1"
                          value={fontSize}
                          onChange={(e) => setFontSize(Number(e.target.value))}
                        />
                      </label>
                    </div>
                  </div>

                  {/* Stamps */}
                  <div className="pt-2 border-t border-[#c7c9ce] space-y-1.5">
                    <div className="text-[11px] font-semibold text-[#4b5563] flex items-center gap-1">
                      <Stamp className="w-3 h-3" /> Stamps
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {STAMP_PRESETS.map((st) => (
                        <button
                          key={st.label}
                          type="button"
                          onClick={() => {
                            setActiveStamp(st.label);
                            setTool('stamp');
                            notify(`Click on the PDF to stamp ${st.label}`);
                          }}
                          className={`px-1.5 py-0.5 rounded border text-[9.5px] font-bold tracking-wider ${
                            tool === 'stamp' && activeStamp === st.label ? 'ring-2 ring-[#2563eb]' : ''
                          }`}
                          style={{ color: st.color, backgroundColor: st.bg, borderColor: st.border }}
                        >
                          {st.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Comments List */}
                  <div className="pt-2 border-t border-[#c7c9ce] space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold text-[#4b5563]">
                        Comments List ({activeDoc.annotations.length})
                      </span>
                      <ChevronDown className="w-3 h-3 text-[#6b7280]" />
                    </div>
                    <div className="flex gap-1">
                      <input
                        value={commentQuery}
                        onChange={(e) => setCommentQuery(e.target.value)}
                        placeholder="Filter…"
                        className="flex-1 min-w-0 px-1.5 py-1 rounded bg-white border border-[#b0b3b8] text-[11px] outline-none"
                      />
                      <select
                        value={commentFilter}
                        onChange={(e) => setCommentFilter(e.target.value as 'all' | CommentStatus)}
                        className="px-1 rounded bg-white border border-[#b0b3b8] text-[10.5px] outline-none"
                      >
                        <option value="all">All</option>
                        <option value="accepted">Accepted</option>
                        <option value="rejected">Rejected</option>
                        <option value="completed">Completed</option>
                        <option value="none">None</option>
                      </select>
                    </div>

                    {filteredComments.length === 0 ? (
                      <div className="text-[11px] text-[#6b7280] text-center py-4">
                        No comments on this document yet
                      </div>
                    ) : (
                      <div className="space-y-1.5">
                        {filteredComments.map((ann) => (
                          <div
                            key={ann.id}
                            onClick={() => {
                              goToPage(ann.page);
                              setSelectedAnnId(ann.id);
                            }}
                            className={`p-2 rounded bg-white border cursor-pointer space-y-1 ${
                              selectedAnnId === ann.id ? 'border-[#d91e18] ring-1 ring-[#d91e18]/30' : 'border-[#d1d5db]'
                            }`}
                          >
                            <div className="flex items-center justify-between text-[10.5px]">
                              <span className="font-semibold capitalize">
                                p.{ann.page} · {ann.stampLabel || ann.type}
                              </span>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleDeleteAnn(ann.id);
                                }}
                                className="text-[#6b7280] hover:text-[#dc2626]"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            </div>
                            {ann.text && <div className="text-[11px] text-[#374151] line-clamp-2">{ann.text}</div>}
                            <div className="flex items-center justify-between gap-1 text-[10px] text-[#6b7280]">
                              <span>{ann.createdAt}</span>
                              <select
                                value={ann.status}
                                onClick={(e) => e.stopPropagation()}
                                onChange={(e) =>
                                  handleUpdateAnn(ann.id, { status: e.target.value as CommentStatus })
                                }
                                className="px-1 rounded border border-[#d1d5db] bg-[#f9fafb] text-[9.5px]"
                              >
                                <option value="none">No Status</option>
                                <option value="accepted">Accepted</option>
                                <option value="rejected">Rejected</option>
                                <option value="completed">Completed</option>
                              </select>
                            </div>
                            {ann.replies.map((r) => (
                              <div key={r.id} className="pl-2 border-l border-[#d1d5db] text-[10.5px] text-[#4b5563]">
                                <span className="font-semibold">{r.author}:</span> {r.text}
                              </div>
                            ))}
                            <form
                              onClick={(e) => e.stopPropagation()}
                              onSubmit={(e) => {
                                e.preventDefault();
                                const txt = (replyDrafts[ann.id] || '').trim();
                                if (!txt) return;
                                handleUpdateAnn(ann.id, {
                                  replies: [...ann.replies, { id: uid('rep'), author: 'Reviewer', text: txt, timestamp: nowShort() }],
                                });
                                setReplyDrafts((d) => ({ ...d, [ann.id]: '' }));
                              }}
                              className="flex gap-1 pt-0.5"
                            >
                              <input
                                value={replyDrafts[ann.id] || ''}
                                onChange={(e) => setReplyDrafts((d) => ({ ...d, [ann.id]: e.target.value }))}
                                placeholder="Reply…"
                                className="flex-1 min-w-0 px-1.5 py-0.5 rounded bg-[#f9fafb] border border-[#d1d5db] text-[10px] outline-none"
                              />
                              <button type="submit" className="px-1.5 rounded bg-[#e5e7eb] hover:bg-[#d1d5db] text-[10px]">
                                Send
                              </button>
                            </form>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
          </aside>
        )}
      </div>

      {/* Drag-and-drop real PDF overlay */}
      {dragFileOver && (
        <div className="pointer-events-none fixed inset-0 z-[1040] bg-[#d91e18]/20 border-4 border-dashed border-[#d91e18] flex items-center justify-center">
          <div className="px-6 py-4 rounded-lg bg-white text-[#991b1b] font-semibold text-[15px] shadow-2xl">
            Drop PDF file to open in Adobe Reader XI
          </div>
        </div>
      )}

      {/* Modals */}
      {sigModal && (
        <SignatureModal
          mode={sigModal.mode}
          onClose={() => setSigModal(null)}
          onSave={(dataUrl) => {
            if (sigModal.mode === 'initials') {
              setSavedInitials(dataUrl);
              try {
                localStorage.setItem('webintosh_reader_init', dataUrl);
              } catch {
                // ignore
              }
            } else {
              setSavedSignature(dataUrl);
              try {
                localStorage.setItem('webintosh_reader_sig', dataUrl);
              } catch {
                // ignore
              }
            }
            if (sigModal.pendingPos && activeDoc) {
              const p = sigModal.pendingPos;
              const w = sigModal.mode === 'initials' ? 0.11 : 0.24;
              const h = sigModal.mode === 'initials' ? 0.055 : 0.075;
              handleAddAnn({
                id: uid(sigModal.mode),
                page: p.page,
                type: sigModal.mode,
                x: Math.max(0.02, Math.min(p.x - w / 2, 0.98 - w)),
                y: Math.max(0.02, Math.min(p.y - h / 2, 0.98 - h)),
                w,
                h,
                color: '#111827',
                imageDataUrl: dataUrl,
                author: 'Signer',
                createdAt: nowShort(),
                status: 'none',
                replies: [],
              });
            } else {
              setTool(sigModal.mode);
            }
            setSigModal(null);
          }}
        />
      )}

      {propsOpen && activeDoc && (
        <PropertiesModal
          meta={activeDoc.meta}
          pageSizeLabel={pageSizeLabel}
          annotationCount={activeDoc.annotations.length}
          onClose={() => setPropsOpen(false)}
        />
      )}

      {aboutOpen && <AboutReaderModal onClose={() => setAboutOpen(false)} />}

      {passwordReq && (
        <PasswordModal
          fileName={passwordReq.fileName}
          error={passwordReq.error}
          onClose={() => setPasswordReq(null)}
          onSubmit={(pw) => loadPdfFromBytes(passwordReq.fileName, passwordReq.bytes, { password: pw })}
        />
      )}
    </div>
  );
};
