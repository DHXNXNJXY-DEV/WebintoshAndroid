import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Blend,
  Brush,
  Circle,
  Copy,
  Crop,
  Download,
  Droplets,
  Eraser,
  Eye,
  EyeOff,
  FlipHorizontal,
  FlipVertical,
  FolderOpen,
  Grid3x3,
  Hand,
  Image as ImageIcon,
  Layers,
  Lasso,
  Lock,
  Move,
  PaintBucket,
  Pencil,
  Pipette,
  Plus,
  Redo2,
  RotateCcw,
  RotateCw,
  Save,
  Shapes,
  Sparkles,
  Square,
  Stamp,
  Sun,
  Trash2,
  Type,
  Undo2,
  Wand2,
  ZoomIn,
} from 'lucide-react';
import { FileItem, FinderOpenRequest, WindowUnsavedState } from '../../types/os';
import {
  AdjustmentId,
  AdjustmentParams,
  applyAdjustment,
  applyAutoStretchContrast,
  applyDesaturate,
  applyEmboss,
  applyGaussianBlur,
  applyInvert,
  applySepia,
  applySobelEdges,
  BLEND_MODE_OPTIONS,
  BlendMode,
  buildCurveLUT,
  cloneImageData,
  DEFAULT_ADJUSTMENT_PARAMS,
  drawStarPath,
  floodFill,
  fuzzySelectBounds,
  hexToRgb,
  rgbToHex,
} from './gimpEngine';

interface GimpAppProps {
  files: FileItem[];
  openFileId?: string;
  openFileSeq?: number;
  onCreateFile: (parentId: string, name: string, content?: string) => void;
  onUpdateFile?: (fileId: string, patch: Partial<FileItem>) => void;
  onShowToast: (msg: string) => void;
  onOpenFinderDialog?: (req: FinderOpenRequest) => void;
  onUnsavedStateChange?: (state: WindowUnsavedState) => void;
}

type ToolId =
  | 'move'
  | 'rect-select'
  | 'ellipse-select'
  | 'lasso'
  | 'fuzzy'
  | 'crop'
  | 'picker'
  | 'zoom'
  | 'hand'
  | 'text'
  | 'bucket'
  | 'gradient'
  | 'pencil'
  | 'brush'
  | 'eraser'
  | 'clone'
  | 'blur-brush'
  | 'dodge-burn'
  | 'smudge'
  | 'shape';

type BrushShape = 'round' | 'soft' | 'square' | 'calligraphy' | 'spray';
type ShapeKind = 'rect' | 'round-rect' | 'ellipse' | 'line' | 'arrow' | 'star';

interface LayerMeta {
  id: string;
  name: string;
  visible: boolean;
  opacity: number; // 0..100
  blendMode: BlendMode;
  lockAlpha: boolean;
}

interface SelectionShape {
  kind: 'rect' | 'ellipse' | 'lasso';
  x: number;
  y: number;
  w: number;
  h: number;
  points?: { x: number; y: number }[];
}

interface HistorySnapshot {
  label: string;
  width: number;
  height: number;
  layers: LayerMeta[];
  activeLayerId: string;
  buffers: Map<string, ImageData>;
}

const SWATCHES = [
  '#000000', '#374151', '#6b7280', '#9ca3af', '#d1d5db', '#ffffff',
  '#ef4444', '#f97316', '#f59e0b', '#eab308', '#84cc16', '#22c55e',
  '#10b981', '#06b6d4', '#0ea5e9', '#3b82f6', '#6366f1', '#8b5cf6',
  '#a855f7', '#d946ef', '#ec4899', '#f43f5e', '#78350f', '#0f172a',
];

const ADJUSTMENT_TITLES: Record<AdjustmentId, string> = {
  'brightness-contrast': 'Brightness-Contrast',
  'hue-saturation': 'Hue-Saturation',
  levels: 'Levels',
  'color-balance': 'Color Balance',
  curves: 'Curves',
  threshold: 'Threshold',
  posterize: 'Posterize',
  colorize: 'Colorize',
  'gaussian-blur': 'Gaussian Blur',
  sharpen: 'Sharpen (Unsharp Mask)',
  pixelate: 'Pixelate (Mosaic)',
  vignette: 'Vignette',
  noise: 'Noise (Film Grain)',
  chromatic: 'Chromatic Aberration (RGB Split)',
  glow: 'Soft Glow / Bloom',
  scanlines: 'CRT Scanlines',
  'drop-shadow': 'Drop Shadow',
  'rotate-arbitrary': 'Rotate Layer',
};

function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

export const GimpApp: React.FC<GimpAppProps> = ({
  files,
  openFileId,
  openFileSeq,
  onCreateFile,
  onUpdateFile,
  onShowToast,
  onOpenFinderDialog,
  onUnsavedStateChange,
}) => {
  const [docName, setDocName] = useState('Untitled.xcf');
  const [docW, setDocW] = useState(860);
  const [docH, setDocH] = useState(520);
  const [layers, setLayers] = useState<LayerMeta[]>([]);
  const [activeLayerId, setActiveLayerId] = useState('');
  const [renamingLayerId, setRenamingLayerId] = useState<string | null>(null);
  const [renameLayerVal, setRenameLayerVal] = useState('');

  // Tools & Options
  const [tool, setTool] = useState<ToolId>('brush');
  const [fgColor, setFgColor] = useState('#000000');
  const [bgColor, setBgColor] = useState('#ffffff');
  const [brushSize, setBrushSize] = useState(20);
  const [brushOpacity, setBrushOpacity] = useState(100);
  const [brushHardness, setBrushHardness] = useState(75);
  const [brushShape, setBrushShape] = useState<BrushShape>('round');
  const [tolerance, setTolerance] = useState(32);
  const [gradientType, setGradientType] = useState<'linear' | 'radial'>('linear');
  const [shapeKind, setShapeKind] = useState<ShapeKind>('rect');
  const [shapeMode, setShapeMode] = useState<'fill' | 'stroke' | 'both'>('both');
  const [strokeWidth, setStrokeWidth] = useState(4);
  const [dodgeMode, setDodgeMode] = useState<'dodge' | 'burn'>('dodge');
  const [blurBrushMode, setBlurBrushMode] = useState<'blur' | 'sharpen'>('blur');
  const [textFont, setTextFont] = useState('Helvetica Neue');
  const [textSize, setTextSize] = useState(42);
  const [textBold, setTextBold] = useState(true);
  const [textItalic, setTextItalic] = useState(false);

  // Viewport
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [showGrid, setShowGrid] = useState(false);
  const [showRulers, setShowRulers] = useState(true);
  const [showGuides, setShowGuides] = useState(false);
  const [cursorDoc, setCursorDoc] = useState<{ x: number; y: number } | null>(null);
  const [selection, setSelection] = useState<SelectionShape | null>(null);
  const [cropRect, setCropRect] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const [textDraft, setTextDraft] = useState<{ x: number; y: number; value: string } | null>(null);
  const [cloneSource, setCloneSource] = useState<{ x: number; y: number } | null>(null);

  // Panels / Menus / Modals
  const [rightTab, setRightTab] = useState<'layers' | 'history' | 'brushes'>('layers');
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const [newModalOpen, setNewModalOpen] = useState(false);
  const [newW, setNewW] = useState(1024);
  const [newH, setNewH] = useState(640);
  const [newBg, setNewBg] = useState<'white' | 'black' | 'transparent'>('white');
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [exportFormat, setExportFormat] = useState<'png' | 'jpeg' | 'webp'>('png');
  const [exportQuality, setExportQuality] = useState(92);
  const [exportName, setExportName] = useState('artwork');
  const [scaleModalOpen, setScaleModalOpen] = useState(false);
  const [scaleW, setScaleW] = useState(860);
  const [scaleH, setScaleH] = useState(520);

  // Live adjustment/filter modal
  const [adjId, setAdjId] = useState<AdjustmentId | null>(null);
  const [adjParams, setAdjParams] = useState<AdjustmentParams>(DEFAULT_ADJUSTMENT_PARAMS);
  const adjOriginalRef = useRef<ImageData | null>(null);

  // History
  const [history, setHistory] = useState<{ label: string; idx: number }[]>([]);
  const [savedHistoryIdx, setSavedHistoryIdx] = useState(0);
  const [historyTick, setHistoryTick] = useState(0);
  const historySnapsRef = useRef<HistorySnapshot[]>([]);
  const historyIdxRef = useRef(-1);

  // Canvases & drawing refs
  const displayCanvasRef = useRef<HTMLCanvasElement>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement>(null);
  const histogramRef = useRef<HTMLCanvasElement>(null);
  const layerCanvasesRef = useRef<Map<string, HTMLCanvasElement>>(new Map());
  const fileInputRef = useRef<HTMLInputElement>(null);
  const fileModeRef = useRef<'open' | 'layer'>('open');
  const menuRef = useRef<HTMLDivElement>(null);

  const draggingRef = useRef<{
    active: boolean;
    tool: ToolId;
    startX: number;
    startY: number;
    lastX: number;
    lastY: number;
    panStartX: number;
    panStartY: number;
    origLayerData?: ImageData;
    lassoPoints?: { x: number; y: number }[];
  }>({
    active: false,
    tool: 'brush',
    startX: 0,
    startY: 0,
    lastX: 0,
    lastY: 0,
    panStartX: 0,
    panStartY: 0,
  });

  const [thumbTick, setThumbTick] = useState(0);
  const renderCompositeRef = useRef<() => void>(() => {});

  // Composite all visible layers onto main canvas + update histogram
  const renderComposite = useCallback(() => {
    const canvas = displayCanvasRef.current;
    if (!canvas) return;
    if (canvas.width !== docW || canvas.height !== docH) {
      canvas.width = docW;
      canvas.height = docH;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, docW, docH);

    // Draw layers from bottom to top (layers[0] is topmost in UI)
    for (let i = layers.length - 1; i >= 0; i--) {
      const layer = layers[i];
      if (!layer.visible) continue;
      const lCanvas = layerCanvasesRef.current.get(layer.id);
      if (!lCanvas) continue;
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, layer.opacity / 100));
      ctx.globalCompositeOperation = layer.blendMode;
      ctx.drawImage(lCanvas, 0, 0);
      ctx.restore();
    }

    // Update live RGB histogram if visible
    const hist = histogramRef.current;
    if (hist) {
      const hctx = hist.getContext('2d');
      if (hctx) {
        const sampleW = Math.min(160, docW);
        const sampleH = Math.min(120, docH);
        const tmp = makeCanvas(sampleW, sampleH);
        const tctx = tmp.getContext('2d')!;
        tctx.drawImage(canvas, 0, 0, sampleW, sampleH);
        const d = tctx.getImageData(0, 0, sampleW, sampleH).data;
        const rB = new Uint32Array(64);
        const gB = new Uint32Array(64);
        const bB = new Uint32Array(64);
        for (let i = 0; i < d.length; i += 4) {
          if (d[i + 3] < 8) continue;
          rB[d[i] >> 2]++;
          gB[d[i + 1] >> 2]++;
          bB[d[i + 2] >> 2]++;
        }
        const max = Math.max(1, ...rB, ...gB, ...bB);
        const hw = hist.width;
        const hh = hist.height;
        hctx.clearRect(0, 0, hw, hh);
        hctx.fillStyle = '#18181b';
        hctx.fillRect(0, 0, hw, hh);

        const plot = (bins: Uint32Array, color: string) => {
          hctx.fillStyle = color;
          hctx.beginPath();
          hctx.moveTo(0, hh);
          for (let i = 0; i < 64; i++) {
            const x = (i / 63) * hw;
            const y = hh - (bins[i] / max) * (hh - 4);
            hctx.lineTo(x, y);
          }
          hctx.lineTo(hw, hh);
          hctx.closePath();
          hctx.fill();
        };
        hctx.globalCompositeOperation = 'lighter';
        plot(rB, 'rgba(239,68,68,0.55)');
        plot(gB, 'rgba(34,197,94,0.55)');
        plot(bB, 'rgba(59,130,246,0.55)');
        hctx.globalCompositeOperation = 'source-over';
      }
    }
  }, [docW, docH, layers]);

  renderCompositeRef.current = renderComposite;

  useEffect(() => {
    renderComposite();
  }, [renderComposite, thumbTick, rightTab]);

  // Draw overlay (grid, guides, marching ants, crop frame, brush preview)
  useEffect(() => {
    const ov = overlayCanvasRef.current;
    if (!ov) return;
    if (ov.width !== docW || ov.height !== docH) {
      ov.width = docW;
      ov.height = docH;
    }
    const ctx = ov.getContext('2d');
    if (!ctx) return;
    let raf = 0;
    let dashOffset = 0;

    const draw = () => {
      ctx.clearRect(0, 0, docW, docH);

      if (showGrid) {
        ctx.strokeStyle = 'rgba(255,255,255,0.18)';
        ctx.lineWidth = 1 / zoom;
        ctx.beginPath();
        for (let x = 0; x <= docW; x += 32) {
          ctx.moveTo(x, 0);
          ctx.lineTo(x, docH);
        }
        for (let y = 0; y <= docH; y += 32) {
          ctx.moveTo(0, y);
          ctx.lineTo(docW, y);
        }
        ctx.stroke();
      }

      if (showGuides) {
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.75)';
        ctx.lineWidth = 1 / zoom;
        ctx.setLineDash([4 / zoom, 4 / zoom]);
        ctx.beginPath();
        ctx.moveTo(docW / 2, 0);
        ctx.lineTo(docW / 2, docH);
        ctx.moveTo(0, docH / 2);
        ctx.lineTo(docW, docH / 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      if (selection) {
        ctx.save();
        ctx.lineWidth = 1.25 / zoom;
        const trace = () => {
          ctx.beginPath();
          if (selection.kind === 'rect') {
            ctx.rect(selection.x, selection.y, selection.w, selection.h);
          } else if (selection.kind === 'ellipse') {
            ctx.ellipse(
              selection.x + selection.w / 2,
              selection.y + selection.h / 2,
              Math.abs(selection.w) / 2,
              Math.abs(selection.h) / 2,
              0,
              0,
              Math.PI * 2
            );
          } else if (selection.kind === 'lasso' && selection.points && selection.points.length > 1) {
            ctx.moveTo(selection.points[0].x, selection.points[0].y);
            selection.points.slice(1).forEach((p) => ctx.lineTo(p.x, p.y));
            ctx.closePath();
          }
        };
        trace();
        ctx.strokeStyle = '#000000';
        ctx.setLineDash([5 / zoom, 5 / zoom]);
        ctx.lineDashOffset = -dashOffset;
        ctx.stroke();
        trace();
        ctx.strokeStyle = '#ffffff';
        ctx.lineDashOffset = -dashOffset + 5 / zoom;
        ctx.stroke();
        ctx.restore();
      }

      if (cropRect) {
        ctx.save();
        ctx.fillStyle = 'rgba(0,0,0,0.52)';
        ctx.beginPath();
        ctx.rect(0, 0, docW, docH);
        ctx.rect(cropRect.x, cropRect.y, cropRect.w, cropRect.h);
        ctx.fill('evenodd');
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 1.5 / zoom;
        ctx.strokeRect(cropRect.x, cropRect.y, cropRect.w, cropRect.h);
        ctx.restore();
      }

      if (cloneSource && tool === 'clone') {
        ctx.save();
        ctx.strokeStyle = '#facc15';
        ctx.lineWidth = 1.5 / zoom;
        ctx.beginPath();
        ctx.arc(cloneSource.x, cloneSource.y, 7 / zoom, 0, Math.PI * 2);
        ctx.moveTo(cloneSource.x - 10 / zoom, cloneSource.y);
        ctx.lineTo(cloneSource.x + 10 / zoom, cloneSource.y);
        ctx.moveTo(cloneSource.x, cloneSource.y - 10 / zoom);
        ctx.lineTo(cloneSource.x, cloneSource.y + 10 / zoom);
        ctx.stroke();
        ctx.restore();
      }

      // Live shape / gradient preview during drag
      const dr = draggingRef.current;
      if (dr.active && dr.tool === 'gradient') {
        ctx.save();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.5 / zoom;
        ctx.beginPath();
        ctx.moveTo(dr.startX, dr.startY);
        ctx.lineTo(dr.lastX, dr.lastY);
        ctx.stroke();
        ctx.fillStyle = fgColor;
        ctx.beginPath();
        ctx.arc(dr.startX, dr.startY, 4 / zoom, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = bgColor;
        ctx.beginPath();
        ctx.arc(dr.lastX, dr.lastY, 4 / zoom, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      } else if (dr.active && dr.tool === 'shape') {
        drawShapeOnCtx(ctx, dr.startX, dr.startY, dr.lastX, dr.lastY, shapeKind, shapeMode, fgColor, bgColor, strokeWidth);
      }

      // Brush outline ring
      if (
        cursorDoc &&
        ['brush', 'pencil', 'eraser', 'clone', 'blur-brush', 'dodge-burn', 'smudge'].includes(tool)
      ) {
        ctx.save();
        ctx.strokeStyle = 'rgba(255,255,255,0.85)';
        ctx.lineWidth = 1 / zoom;
        ctx.beginPath();
        ctx.arc(cursorDoc.x, cursorDoc.y, Math.max(1, brushSize / 2), 0, Math.PI * 2);
        ctx.stroke();
        ctx.strokeStyle = 'rgba(0,0,0,0.45)';
        ctx.setLineDash([3 / zoom, 3 / zoom]);
        ctx.stroke();
        ctx.restore();
      }

      if (selection) {
        dashOffset = (dashOffset + 0.35) % 1000;
        raf = window.requestAnimationFrame(draw);
      }
    };

    draw();
    return () => {
      if (raf) window.cancelAnimationFrame(raf);
    };
  }, [
    docW,
    docH,
    showGrid,
    showGuides,
    selection,
    cropRect,
    cloneSource,
    cursorDoc,
    tool,
    brushSize,
    zoom,
    fgColor,
    bgColor,
    shapeKind,
    shapeMode,
    strokeWidth,
    thumbTick,
  ]);

  const pushHistory = useCallback(
    (label: string, nextLayers?: LayerMeta[], nextActiveId?: string, nextW?: number, nextH?: number) => {
      const ls = nextLayers ?? layers;
      const w = nextW ?? docW;
      const h = nextH ?? docH;
      const aId = nextActiveId ?? activeLayerId;
      const buffers = new Map<string, ImageData>();
      ls.forEach((l) => {
        const c = layerCanvasesRef.current.get(l.id);
        if (c) {
          const ctx = c.getContext('2d');
          if (ctx) buffers.set(l.id, ctx.getImageData(0, 0, c.width, c.height));
        }
      });
      const snap: HistorySnapshot = {
        label,
        width: w,
        height: h,
        layers: ls.map((l) => ({ ...l })),
        activeLayerId: aId,
        buffers,
      };
      const truncated = historySnapsRef.current.slice(0, historyIdxRef.current + 1);
      truncated.push(snap);
      if (truncated.length > 25) truncated.shift();
      historySnapsRef.current = truncated;
      historyIdxRef.current = truncated.length - 1;
      setHistory(truncated.map((s, idx) => ({ label: s.label, idx })));
      setHistoryTick((v) => v + 1);
    },
    [layers, docW, docH, activeLayerId]
  );

  const restoreHistory = useCallback((idx: number) => {
    const snap = historySnapsRef.current[idx];
    if (!snap) return;
    historyIdxRef.current = idx;
    const nextMap = new Map<string, HTMLCanvasElement>();
    snap.buffers.forEach((data, id) => {
      const c = makeCanvas(snap.width, snap.height);
      c.getContext('2d')!.putImageData(cloneImageData(data), 0, 0);
      nextMap.set(id, c);
    });
    layerCanvasesRef.current = nextMap;
    setDocW(snap.width);
    setDocH(snap.height);
    setLayers(snap.layers.map((l) => ({ ...l })));
    setActiveLayerId(snap.activeLayerId);
    setHistory(historySnapsRef.current.map((s, i) => ({ label: s.label, idx: i })));
    setHistoryTick((v) => v + 1);
    setThumbTick((v) => v + 1);
  }, []);

  const handleUndo = useCallback(() => {
    if (historyIdxRef.current > 0) restoreHistory(historyIdxRef.current - 1);
  }, [restoreHistory]);

  const handleRedo = useCallback(() => {
    if (historyIdxRef.current < historySnapsRef.current.length - 1) {
      restoreHistory(historyIdxRef.current + 1);
    }
  }, [restoreHistory]);

  // Initialize blank white canvas once
  const initializedRef = useRef(false);
  useEffect(() => {
    if (initializedRef.current) return;
    initializedRef.current = true;
    const w = 860;
    const h = 520;
    const bg = makeCanvas(w, h);
    const bctx = bg.getContext('2d')!;
    bctx.fillStyle = '#ffffff';
    bctx.fillRect(0, 0, w, h);
    const bgId = 'layer-bg';
    layerCanvasesRef.current = new Map([[bgId, bg]]);
    const initLayers: LayerMeta[] = [
      { id: bgId, name: 'Background', visible: true, opacity: 100, blendMode: 'source-over', lockAlpha: false },
    ];
    setLayers(initLayers);
    setActiveLayerId(bgId);
    setDocW(w);
    setDocH(h);
    setScaleW(w);
    setScaleH(h);
    pushHistory('New Blank Canvas', initLayers, bgId, w, h);
    setThumbTick((v) => v + 1);
  }, [pushHistory]);

  // Close menus on outside click
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setOpenMenu(null);
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, []);

  const getActiveCanvas = useCallback((): HTMLCanvasElement | null => {
    return layerCanvasesRef.current.get(activeLayerId) || null;
  }, [activeLayerId]);

  const clipToSelection = useCallback(
    (ctx: CanvasRenderingContext2D) => {
      if (!selection) return;
      ctx.beginPath();
      if (selection.kind === 'rect') {
        ctx.rect(selection.x, selection.y, selection.w, selection.h);
      } else if (selection.kind === 'ellipse') {
        ctx.ellipse(
          selection.x + selection.w / 2,
          selection.y + selection.h / 2,
          Math.abs(selection.w) / 2,
          Math.abs(selection.h) / 2,
          0,
          0,
          Math.PI * 2
        );
      } else if (selection.kind === 'lasso' && selection.points && selection.points.length > 2) {
        ctx.moveTo(selection.points[0].x, selection.points[0].y);
        selection.points.slice(1).forEach((p) => ctx.lineTo(p.x, p.y));
        ctx.closePath();
      }
      ctx.clip();
    },
    [selection]
  );

  // Brush dab stamper
  const stampBrush = useCallback(
    (ctx: CanvasRenderingContext2D, x: number, y: number, activeTool: ToolId) => {
      const r = Math.max(0.5, brushSize / 2);
      ctx.save();
      clipToSelection(ctx);
      const activeMeta = layers.find((l) => l.id === activeLayerId);

      if (activeTool === 'eraser') {
        ctx.globalCompositeOperation = 'destination-out';
        ctx.globalAlpha = brushOpacity / 100;
        const g = ctx.createRadialGradient(x, y, r * (brushHardness / 100) * 0.85, x, y, r);
        g.addColorStop(0, 'rgba(0,0,0,1)');
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = brushHardness >= 98 ? '#000' : g;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        return;
      }

      if (activeMeta?.lockAlpha) {
        ctx.globalCompositeOperation = 'source-atop';
      }

      if (activeTool === 'pencil') {
        ctx.fillStyle = fgColor;
        ctx.globalAlpha = brushOpacity / 100;
        ctx.fillRect(Math.floor(x - r), Math.floor(y - r), Math.max(1, Math.round(brushSize)), Math.max(1, Math.round(brushSize)));
        ctx.restore();
        return;
      }

      if (activeTool === 'brush') {
        const [cr, cg, cb] = hexToRgb(fgColor);
        const alpha = brushOpacity / 100;
        if (brushShape === 'square') {
          ctx.fillStyle = fgColor;
          ctx.globalAlpha = alpha;
          ctx.fillRect(x - r, y - r, brushSize, brushSize);
        } else if (brushShape === 'calligraphy') {
          ctx.fillStyle = fgColor;
          ctx.globalAlpha = alpha;
          ctx.translate(x, y);
          ctx.rotate(-Math.PI / 4);
          ctx.fillRect(-r, -Math.max(1.5, r * 0.22), brushSize, Math.max(3, r * 0.44));
        } else if (brushShape === 'spray') {
          ctx.fillStyle = fgColor;
          ctx.globalAlpha = alpha * 0.55;
          const count = Math.max(8, Math.round(brushSize * 1.1));
          for (let i = 0; i < count; i++) {
            const ang = Math.random() * Math.PI * 2;
            const dist = Math.random() * r;
            ctx.fillRect(x + Math.cos(ang) * dist, y + Math.sin(ang) * dist, 1.5, 1.5);
          }
        } else if (brushShape === 'soft' || brushHardness < 96) {
          const inner = brushShape === 'soft' ? 0 : r * (brushHardness / 100) * 0.9;
          const grad = ctx.createRadialGradient(x, y, inner, x, y, r);
          grad.addColorStop(0, `rgba(${cr},${cg},${cb},${alpha})`);
          grad.addColorStop(1, `rgba(${cr},${cg},${cb},0)`);
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(x, y, r, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.fillStyle = fgColor;
          ctx.globalAlpha = alpha;
          ctx.beginPath();
          ctx.arc(x, y, r, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (activeTool === 'clone' && cloneSource) {
        const dx = draggingRef.current.startX - cloneSource.x;
        const dy = draggingRef.current.startY - cloneSource.y;
        const srcX = Math.max(0, Math.min(docW - 1, x - dx));
        const srcY = Math.max(0, Math.min(docH - 1, y - dy));
        const comp = displayCanvasRef.current;
        if (comp) {
          ctx.globalAlpha = brushOpacity / 100;
          ctx.beginPath();
          ctx.arc(x, y, r, 0, Math.PI * 2);
          ctx.clip();
          ctx.drawImage(comp, srcX - r, srcY - r, brushSize, brushSize, x - r, y - r, brushSize, brushSize);
        }
      } else if (activeTool === 'dodge-burn') {
        ctx.globalCompositeOperation = dodgeMode === 'dodge' ? 'screen' : 'multiply';
        const grad = ctx.createRadialGradient(x, y, 0, x, y, r);
        const col = dodgeMode === 'dodge' ? '255,255,255' : '0,0,0';
        grad.addColorStop(0, `rgba(${col},${(brushOpacity / 100) * 0.22})`);
        grad.addColorStop(1, `rgba(${col},0)`);
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      } else if (activeTool === 'blur-brush') {
        const x0 = Math.max(0, Math.floor(x - r));
        const y0 = Math.max(0, Math.floor(y - r));
        const bw = Math.min(docW - x0, Math.ceil(r * 2));
        const bh = Math.min(docH - y0, Math.ceil(r * 2));
        if (bw > 2 && bh > 2) {
          const patch = ctx.getImageData(x0, y0, bw, bh);
          const processed =
            blurBrushMode === 'blur'
              ? applyGaussianBlur(patch, 2)
              : applyAdjustment(patch, 'sharpen', { ...DEFAULT_ADJUSTMENT_PARAMS, sharpenAmount: 0.7 });
          ctx.beginPath();
          ctx.arc(x, y, r, 0, Math.PI * 2);
          ctx.clip();
          const tmp = makeCanvas(bw, bh);
          tmp.getContext('2d')!.putImageData(processed, 0, 0);
          ctx.globalAlpha = 0.65;
          ctx.drawImage(tmp, x0, y0);
        }
      } else if (activeTool === 'smudge') {
        const lx = draggingRef.current.lastX;
        const ly = draggingRef.current.lastY;
        const srcCanvas = getActiveCanvas();
        if (srcCanvas) {
          ctx.globalAlpha = Math.max(0.12, (brushOpacity / 100) * 0.32);
          ctx.beginPath();
          ctx.arc(x, y, r, 0, Math.PI * 2);
          ctx.clip();
          ctx.drawImage(srcCanvas, lx - r, ly - r, brushSize, brushSize, x - r, y - r, brushSize, brushSize);
        }
      }

      ctx.restore();
    },
    [brushSize, brushOpacity, brushHardness, brushShape, fgColor, clipToSelection, layers, activeLayerId, cloneSource, docW, docH, dodgeMode, blurBrushMode, getActiveCanvas]
  );

  const toDocCoords = (e: React.MouseEvent): { x: number; y: number } => {
    const canvas = displayCanvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: (e.clientX - rect.left) / (rect.width / docW),
      y: (e.clientY - rect.top) / (rect.height / docH),
    };
  };

  const handleCanvasMouseDown = (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    setOpenMenu(null);
    const pt = toDocCoords(e);

    if (tool === 'zoom') {
      const factor = e.altKey ? 1 / 1.25 : 1.25;
      setZoom((z) => Math.max(0.2, Math.min(8, Number((z * factor).toFixed(2)))));
      return;
    }

    if (tool === 'picker') {
      const comp = displayCanvasRef.current;
      if (comp) {
        const px = Math.max(0, Math.min(docW - 1, Math.floor(pt.x)));
        const py = Math.max(0, Math.min(docH - 1, Math.floor(pt.y)));
        const d = comp.getContext('2d')!.getImageData(px, py, 1, 1).data;
        const hex = rgbToHex(d[0], d[1], d[2]);
        setFgColor(hex);
        onShowToast(`Sampled color ${hex}`);
      }
      return;
    }

    if (tool === 'clone' && e.altKey) {
      setCloneSource(pt);
      onShowToast(`Clone source set (${Math.round(pt.x)}, ${Math.round(pt.y)})`);
      return;
    }

    if (tool === 'text') {
      setTextDraft({ x: Math.round(pt.x), y: Math.round(pt.y), value: '' });
      return;
    }

    if (tool === 'fuzzy') {
      const comp = displayCanvasRef.current;
      if (comp) {
        const img = comp.getContext('2d')!.getImageData(0, 0, docW, docH);
        const b = fuzzySelectBounds(img, pt.x, pt.y, tolerance);
        if (b) {
          setSelection({ kind: 'rect', ...b });
          onShowToast(`Selected region ${b.w}×${b.h}px`);
        }
      }
      return;
    }

    if (tool === 'bucket') {
      const lCanvas = getActiveCanvas();
      if (!lCanvas) return;
      const ctx = lCanvas.getContext('2d')!;
      if (selection) {
        ctx.save();
        clipToSelection(ctx);
        ctx.fillStyle = fgColor;
        ctx.globalAlpha = brushOpacity / 100;
        ctx.fillRect(0, 0, docW, docH);
        ctx.restore();
      } else {
        const img = ctx.getImageData(0, 0, docW, docH);
        const filled = floodFill(img, pt.x, pt.y, fgColor, tolerance, Math.round((brushOpacity / 100) * 255));
        ctx.putImageData(filled, 0, 0);
      }
      renderComposite();
      pushHistory('Bucket Fill');
      setThumbTick((v) => v + 1);
      return;
    }

    const activeCanvas = getActiveCanvas();
    draggingRef.current = {
      active: true,
      tool,
      startX: pt.x,
      startY: pt.y,
      lastX: pt.x,
      lastY: pt.y,
      panStartX: e.clientX - pan.x,
      panStartY: e.clientY - pan.y,
      origLayerData:
        tool === 'move' && activeCanvas
          ? activeCanvas.getContext('2d')!.getImageData(0, 0, docW, docH)
          : undefined,
      lassoPoints: tool === 'lasso' ? [pt] : undefined,
    };

    if (['brush', 'pencil', 'eraser', 'clone', 'blur-brush', 'dodge-burn', 'smudge'].includes(tool) && activeCanvas) {
      stampBrush(activeCanvas.getContext('2d')!, pt.x, pt.y, tool);
      renderComposite();
    }
  };

  const handleCanvasMouseMove = (e: React.MouseEvent) => {
    const pt = toDocCoords(e);
    setCursorDoc(pt);
    const dr = draggingRef.current;
    if (!dr.active) return;

    if (dr.tool === 'hand') {
      setPan({ x: e.clientX - dr.panStartX, y: e.clientY - dr.panStartY });
      return;
    }

    if (dr.tool === 'move' && dr.origLayerData) {
      const lCanvas = getActiveCanvas();
      if (!lCanvas) return;
      const ctx = lCanvas.getContext('2d')!;
      ctx.clearRect(0, 0, docW, docH);
      ctx.putImageData(dr.origLayerData, Math.round(pt.x - dr.startX), Math.round(pt.y - dr.startY));
      renderComposite();
      return;
    }

    if (dr.tool === 'rect-select' || dr.tool === 'ellipse-select') {
      let x = Math.min(dr.startX, pt.x);
      let y = Math.min(dr.startY, pt.y);
      let w = Math.abs(pt.x - dr.startX);
      let h = Math.abs(pt.y - dr.startY);
      if (e.shiftKey) {
        const s = Math.max(w, h);
        w = s;
        h = s;
      }
      setSelection({ kind: dr.tool === 'rect-select' ? 'rect' : 'ellipse', x, y, w, h });
      return;
    }

    if (dr.tool === 'crop') {
      setCropRect({
        x: Math.max(0, Math.min(dr.startX, pt.x)),
        y: Math.max(0, Math.min(dr.startY, pt.y)),
        w: Math.max(10, Math.abs(pt.x - dr.startX)),
        h: Math.max(10, Math.abs(pt.y - dr.startY)),
      });
      return;
    }

    if (dr.tool === 'lasso' && dr.lassoPoints) {
      dr.lassoPoints.push(pt);
      setSelection({ kind: 'lasso', x: 0, y: 0, w: docW, h: docH, points: [...dr.lassoPoints] });
      return;
    }

    if (dr.tool === 'gradient' || dr.tool === 'shape') {
      dr.lastX = pt.x;
      dr.lastY = pt.y;
      setThumbTick((v) => v + 1);
      return;
    }

    if (['brush', 'pencil', 'eraser', 'clone', 'blur-brush', 'dodge-burn', 'smudge'].includes(dr.tool)) {
      const lCanvas = getActiveCanvas();
      if (!lCanvas) return;
      const ctx = lCanvas.getContext('2d')!;
      const dx = pt.x - dr.lastX;
      const dy = pt.y - dr.lastY;
      const dist = Math.sqrt(dx * dx + dy * dy);
      const step = Math.max(1, brushSize * 0.2);
      const steps = Math.ceil(dist / step);
      for (let i = 1; i <= steps; i++) {
        const t = i / steps;
        stampBrush(ctx, dr.lastX + dx * t, dr.lastY + dy * t, dr.tool);
      }
      dr.lastX = pt.x;
      dr.lastY = pt.y;
      renderComposite();
    }
  };

  const handleCanvasMouseUp = () => {
    const dr = draggingRef.current;
    if (!dr.active) return;
    dr.active = false;

    const lCanvas = getActiveCanvas();
    if (dr.tool === 'gradient' && lCanvas) {
      const ctx = lCanvas.getContext('2d')!;
      ctx.save();
      clipToSelection(ctx);
      ctx.globalAlpha = brushOpacity / 100;
      const grad =
        gradientType === 'linear'
          ? ctx.createLinearGradient(dr.startX, dr.startY, dr.lastX, dr.lastY)
          : ctx.createRadialGradient(
              dr.startX,
              dr.startY,
              0,
              dr.startX,
              dr.startY,
              Math.max(1, Math.hypot(dr.lastX - dr.startX, dr.lastY - dr.startY))
            );
      grad.addColorStop(0, fgColor);
      grad.addColorStop(1, bgColor);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, docW, docH);
      ctx.restore();
      renderComposite();
      pushHistory('Gradient Blend');
      setThumbTick((v) => v + 1);
    } else if (dr.tool === 'shape' && lCanvas) {
      const ctx = lCanvas.getContext('2d')!;
      ctx.save();
      clipToSelection(ctx);
      drawShapeOnCtx(ctx, dr.startX, dr.startY, dr.lastX, dr.lastY, shapeKind, shapeMode, fgColor, bgColor, strokeWidth);
      ctx.restore();
      renderComposite();
      pushHistory(`Draw ${shapeKind}`);
      setThumbTick((v) => v + 1);
    } else if (['brush', 'pencil', 'eraser', 'clone', 'blur-brush', 'dodge-burn', 'smudge'].includes(dr.tool)) {
      pushHistory(dr.tool.replace('-', ' '));
      setThumbTick((v) => v + 1);
    } else if (dr.tool === 'move') {
      pushHistory('Move Layer');
      setThumbTick((v) => v + 1);
    }
  };

  // Commit text box onto a new layer
  const commitText = () => {
    if (!textDraft || !textDraft.value.trim()) {
      setTextDraft(null);
      return;
    }
    const id = `layer-text-${Date.now()}`;
    const c = makeCanvas(docW, docH);
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = fgColor;
    ctx.font = `${textItalic ? 'italic ' : ''}${textBold ? '700 ' : '400 '}${textSize}px "${textFont}", sans-serif`;
    ctx.textBaseline = 'top';
    const lines = textDraft.value.split('\n');
    lines.forEach((ln, i) => ctx.fillText(ln, textDraft.x, textDraft.y + i * (textSize * 1.18)));
    layerCanvasesRef.current.set(id, c);
    const nextLayers: LayerMeta[] = [
      { id, name: textDraft.value.trim().slice(0, 18) || 'Text Layer', visible: true, opacity: 100, blendMode: 'source-over', lockAlpha: false },
      ...layers,
    ];
    setLayers(nextLayers);
    setActiveLayerId(id);
    setTextDraft(null);
    pushHistory('Add Text Layer', nextLayers, id);
    setThumbTick((v) => v + 1);
  };

  // Apply crop
  const applyCrop = () => {
    if (!cropRect) return;
    const cx = Math.max(0, Math.round(cropRect.x));
    const cy = Math.max(0, Math.round(cropRect.y));
    const cw = Math.max(16, Math.min(docW - cx, Math.round(cropRect.w)));
    const ch = Math.max(16, Math.min(docH - cy, Math.round(cropRect.h)));
    const nextMap = new Map<string, HTMLCanvasElement>();
    layers.forEach((l) => {
      const oldC = layerCanvasesRef.current.get(l.id);
      if (!oldC) return;
      const newC = makeCanvas(cw, ch);
      newC.getContext('2d')!.drawImage(oldC, cx, cy, cw, ch, 0, 0, cw, ch);
      nextMap.set(l.id, newC);
    });
    layerCanvasesRef.current = nextMap;
    setDocW(cw);
    setDocH(ch);
    setScaleW(cw);
    setScaleH(ch);
    setCropRect(null);
    setSelection(null);
    pushHistory('Crop Image', layers, activeLayerId, cw, ch);
    setThumbTick((v) => v + 1);
    onShowToast(`Cropped to ${cw}×${ch}px`);
  };

  // Layer operations
  const addLayer = () => {
    const id = `layer-${Date.now()}`;
    layerCanvasesRef.current.set(id, makeCanvas(docW, docH));
    const next: LayerMeta[] = [
      { id, name: `Layer ${layers.length + 1}`, visible: true, opacity: 100, blendMode: 'source-over', lockAlpha: false },
      ...layers,
    ];
    setLayers(next);
    setActiveLayerId(id);
    pushHistory('New Layer', next, id);
    setThumbTick((v) => v + 1);
  };

  const duplicateLayer = () => {
    const src = layerCanvasesRef.current.get(activeLayerId);
    const meta = layers.find((l) => l.id === activeLayerId);
    if (!src || !meta) return;
    const id = `layer-${Date.now()}`;
    const copy = makeCanvas(docW, docH);
    copy.getContext('2d')!.drawImage(src, 0, 0);
    layerCanvasesRef.current.set(id, copy);
    const idx = layers.findIndex((l) => l.id === activeLayerId);
    const next = [...layers];
    next.splice(idx, 0, { ...meta, id, name: `${meta.name} copy` });
    setLayers(next);
    setActiveLayerId(id);
    pushHistory('Duplicate Layer', next, id);
    setThumbTick((v) => v + 1);
  };

  const deleteLayer = (id: string) => {
    if (layers.length <= 1) {
      onShowToast('Cannot delete the only layer');
      return;
    }
    const next = layers.filter((l) => l.id !== id);
    layerCanvasesRef.current.delete(id);
    const nextActive = activeLayerId === id ? next[0].id : activeLayerId;
    setLayers(next);
    setActiveLayerId(nextActive);
    pushHistory('Delete Layer', next, nextActive);
    setThumbTick((v) => v + 1);
  };

  const moveLayer = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= layers.length) return;
    const next = [...layers];
    const [item] = next.splice(idx, 1);
    next.splice(target, 0, item);
    setLayers(next);
    pushHistory('Reorder Layer', next);
    setThumbTick((v) => v + 1);
  };

  const mergeDown = () => {
    const idx = layers.findIndex((l) => l.id === activeLayerId);
    if (idx < 0 || idx >= layers.length - 1) return;
    const topMeta = layers[idx];
    const botMeta = layers[idx + 1];
    const topC = layerCanvasesRef.current.get(topMeta.id);
    const botC = layerCanvasesRef.current.get(botMeta.id);
    if (!topC || !botC) return;
    const bctx = botC.getContext('2d')!;
    bctx.save();
    bctx.globalAlpha = topMeta.opacity / 100;
    bctx.globalCompositeOperation = topMeta.blendMode;
    bctx.drawImage(topC, 0, 0);
    bctx.restore();
    layerCanvasesRef.current.delete(topMeta.id);
    const next = layers.filter((l) => l.id !== topMeta.id);
    setLayers(next);
    setActiveLayerId(botMeta.id);
    pushHistory('Merge Down', next, botMeta.id);
    setThumbTick((v) => v + 1);
  };

  const flattenImage = () => {
    const flat = makeCanvas(docW, docH);
    const fctx = flat.getContext('2d')!;
    for (let i = layers.length - 1; i >= 0; i--) {
      const l = layers[i];
      if (!l.visible) continue;
      const c = layerCanvasesRef.current.get(l.id);
      if (!c) continue;
      fctx.save();
      fctx.globalAlpha = l.opacity / 100;
      fctx.globalCompositeOperation = l.blendMode;
      fctx.drawImage(c, 0, 0);
      fctx.restore();
    }
    const id = `layer-flat-${Date.now()}`;
    layerCanvasesRef.current = new Map([[id, flat]]);
    const next: LayerMeta[] = [
      { id, name: 'Flattened Image', visible: true, opacity: 100, blendMode: 'source-over', lockAlpha: false },
    ];
    setLayers(next);
    setActiveLayerId(id);
    pushHistory('Flatten Image', next, id);
    setThumbTick((v) => v + 1);
  };

  // Transform helpers
  const transformActiveLayer = (mode: 'flip-h' | 'flip-v' | 'rot-90' | 'rot-270') => {
    const c = getActiveCanvas();
    if (!c) return;
    const tmp = makeCanvas(docW, docH);
    const tctx = tmp.getContext('2d')!;
    tctx.translate(docW / 2, docH / 2);
    if (mode === 'flip-h') tctx.scale(-1, 1);
    else if (mode === 'flip-v') tctx.scale(1, -1);
    else if (mode === 'rot-90') tctx.rotate(Math.PI / 2);
    else if (mode === 'rot-270') tctx.rotate(-Math.PI / 2);
    tctx.drawImage(c, -docW / 2, -docH / 2);
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, docW, docH);
    ctx.drawImage(tmp, 0, 0);
    renderComposite();
    pushHistory(`Transform (${mode})`);
    setThumbTick((v) => v + 1);
  };

  const deleteSelectionPixels = useCallback(() => {
    const c = getActiveCanvas();
    if (!c) return;
    const ctx = c.getContext('2d')!;
    if (selection) {
      ctx.save();
      clipToSelection(ctx);
      ctx.clearRect(0, 0, docW, docH);
      ctx.restore();
    } else {
      ctx.clearRect(0, 0, docW, docH);
    }
    renderComposite();
    pushHistory('Clear Pixels');
    setThumbTick((v) => v + 1);
  }, [getActiveCanvas, selection, clipToSelection, docW, docH, renderComposite, pushHistory]);

  // Instant pixel filters
  const runInstantFilter = (label: string, fn: (src: ImageData) => ImageData) => {
    const c = getActiveCanvas();
    if (!c) return;
    const ctx = c.getContext('2d')!;
    const out = fn(ctx.getImageData(0, 0, docW, docH));
    ctx.putImageData(out, 0, 0);
    renderComposite();
    pushHistory(label);
    setThumbTick((v) => v + 1);
    onShowToast(`Applied ${label}`);
  };

  // Live preview adjustment modal
  const openAdjustment = (id: AdjustmentId) => {
    setOpenMenu(null);
    const c = getActiveCanvas();
    if (!c) return;
    adjOriginalRef.current = c.getContext('2d')!.getImageData(0, 0, docW, docH);
    setAdjParams(DEFAULT_ADJUSTMENT_PARAMS);
    setAdjId(id);
  };

  useEffect(() => {
    if (!adjId || !adjOriginalRef.current) return;
    const c = getActiveCanvas();
    if (!c) return;
    const ctx = c.getContext('2d')!;
    if (adjId === 'rotate-arbitrary') {
      const tmp = makeCanvas(docW, docH);
      tmp.getContext('2d')!.putImageData(adjOriginalRef.current, 0, 0);
      ctx.clearRect(0, 0, docW, docH);
      ctx.save();
      ctx.translate(docW / 2, docH / 2);
      ctx.rotate((adjParams.rotateAngle * Math.PI) / 180);
      ctx.drawImage(tmp, -docW / 2, -docH / 2);
      ctx.restore();
      renderComposite();
      return;
    }
    if (adjId === 'drop-shadow') {
      renderComposite();
      return;
    }
    const next = applyAdjustment(adjOriginalRef.current, adjId, adjParams);
    ctx.putImageData(next, 0, 0);
    renderComposite();
  }, [adjId, adjParams, getActiveCanvas, docW, docH, renderComposite]);

  const cancelAdjustment = () => {
    const c = getActiveCanvas();
    if (c && adjOriginalRef.current) {
      c.getContext('2d')!.putImageData(adjOriginalRef.current, 0, 0);
      renderComposite();
    }
    adjOriginalRef.current = null;
    setAdjId(null);
  };

  const applyAdjustmentConfirm = () => {
    if (!adjId) return;
    if (adjId === 'drop-shadow') {
      const c = getActiveCanvas();
      const idx = layers.findIndex((l) => l.id === activeLayerId);
      if (c && idx >= 0) {
        const sh = makeCanvas(docW, docH);
        const sctx = sh.getContext('2d')!;
        sctx.shadowColor = 'rgba(0,0,0,0.75)';
        sctx.shadowBlur = adjParams.shadowBlur;
        sctx.shadowOffsetX = adjParams.shadowOffsetX;
        sctx.shadowOffsetY = adjParams.shadowOffsetY;
        sctx.drawImage(c, 0, 0);
        // Keep only the shadow by clearing original alpha on shadow layer? Simple crisp offset silhouette looks great
        const shId = `layer-shadow-${Date.now()}`;
        layerCanvasesRef.current.set(shId, sh);
        const next = [...layers];
        next.splice(idx + 1, 0, {
          id: shId,
          name: `${layers[idx].name} Shadow`,
          visible: true,
          opacity: 75,
          blendMode: 'multiply',
          lockAlpha: false,
        });
        setLayers(next);
        pushHistory('Drop Shadow', next, activeLayerId);
      }
      adjOriginalRef.current = null;
      setAdjId(null);
      setThumbTick((v) => v + 1);
      onShowToast('Drop Shadow layer created');
      return;
    }
    const label = ADJUSTMENT_TITLES[adjId];
    adjOriginalRef.current = null;
    setAdjId(null);
    pushHistory(label);
    setThumbTick((v) => v + 1);
    onShowToast(`Applied ${label}`);
  };

  // Document I/O
  const handleCreateNew = () => {
    const w = Math.max(64, Math.min(2400, Math.round(newW)));
    const h = Math.max(64, Math.min(2400, Math.round(newH)));
    const c = makeCanvas(w, h);
    const ctx = c.getContext('2d')!;
    if (newBg === 'white') {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, w, h);
    } else if (newBg === 'black') {
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, w, h);
    }
    const id = `layer-${Date.now()}`;
    layerCanvasesRef.current = new Map([[id, c]]);
    const nextLayers: LayerMeta[] = [
      { id, name: 'Background', visible: true, opacity: 100, blendMode: 'source-over', lockAlpha: false },
    ];
    setDocName('Untitled.xcf');
    setDocW(w);
    setDocH(h);
    setScaleW(w);
    setScaleH(h);
    setLayers(nextLayers);
    setActiveLayerId(id);
    setSelection(null);
    setCropRect(null);
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setNewModalOpen(false);
    pushHistory('New Image', nextLayers, id, w, h);
    setThumbTick((v) => v + 1);
  };

  const loadImageSrc = (src: string, name: string, asLayer: boolean) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (asLayer) {
        const c = makeCanvas(docW, docH);
        const scale = Math.min(docW / img.width, docH / img.height, 1);
        const dw = img.width * scale;
        const dh = img.height * scale;
        c.getContext('2d')!.drawImage(img, (docW - dw) / 2, (docH - dh) / 2, dw, dh);
        const id = `layer-${Date.now()}`;
        layerCanvasesRef.current.set(id, c);
        const next: LayerMeta[] = [
          { id, name, visible: true, opacity: 100, blendMode: 'source-over', lockAlpha: false },
          ...layers,
        ];
        setLayers(next);
        setActiveLayerId(id);
        pushHistory(`Open Layer: ${name}`, next, id);
      } else {
        const scale = Math.min(1400 / img.width, 900 / img.height, 1);
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const c = makeCanvas(w, h);
        c.getContext('2d')!.drawImage(img, 0, 0, w, h);
        const id = `layer-${Date.now()}`;
        layerCanvasesRef.current = new Map([[id, c]]);
        const next: LayerMeta[] = [
          { id, name, visible: true, opacity: 100, blendMode: 'source-over', lockAlpha: false },
        ];
        setDocName(name);
        setDocW(w);
        setDocH(h);
        setScaleW(w);
        setScaleH(h);
        setLayers(next);
        setActiveLayerId(id);
        setZoom(1);
        setPan({ x: 0, y: 0 });
        pushHistory(`Open ${name}`, next, id, w, h);
        setSavedHistoryIdx(historyIdxRef.current);
      }
      setThumbTick((v) => v + 1);
      onShowToast(`Loaded ${name}`);
    };
    img.src = src;
  };

  // Automatically load an image file opened from Desktop / Finder / Spotlight / Terminal
  const lastOpenedKeyRef = useRef<string | null>(null);
  const openedFileIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (!openFileId) return;
    const reqKey = `${openFileId}:${openFileSeq ?? 0}`;
    if (lastOpenedKeyRef.current === reqKey) return;
    const target = files.find((f) => f.id === openFileId);
    if (!target || !target.imageSrc) return;
    lastOpenedKeyRef.current = reqKey;
    openedFileIdRef.current = target.id;
    loadImageSrc(target.imageSrc, target.name, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openFileId, openFileSeq, files]);

  const openComputerImageFile = useCallback(
    (file: File, asLayer: boolean) => {
      const reader = new FileReader();
      reader.onload = () => loadImageSrc(reader.result as string, file.name, asLayer);
      reader.readAsDataURL(file);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  const requestGimpOpen = useCallback(
    (mode: 'open' | 'layer') => {
      fileModeRef.current = mode;
      if (onOpenFinderDialog) {
        onOpenFinderDialog({
          title: mode === 'layer' ? 'Open Image as Layer' : 'Open Image',
          initialFolder: 'pictures',
          accept: 'image/*',
          filterLabel: 'Images',
          fileFilter: (f) => f.kind === 'image' || /\.(png|jpe?g|gif|webp|svg|bmp)$/i.test(f.name),
          onSelectFinderFile: (f) => {
            if (f.imageSrc) {
              if (mode === 'open') openedFileIdRef.current = f.id;
              loadImageSrc(f.imageSrc, f.name, mode === 'layer');
            } else if (f.content && /\.svg$/i.test(f.name)) {
              const svgUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(f.content)}`;
              if (mode === 'open') openedFileIdRef.current = f.id;
              loadImageSrc(svgUrl, f.name, mode === 'layer');
            } else {
              onShowToast(`No image preview data found for "${f.name}"`);
            }
          },
          onSelectComputerFiles: (picked) => {
            if (picked[0]) openComputerImageFile(picked[0], mode === 'layer');
          },
        });
      } else {
        fileInputRef.current?.click();
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [onOpenFinderDialog, onShowToast]
  );

  const handleFileInput = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    openComputerImageFile(file, fileModeRef.current === 'layer');
    e.target.value = '';
  };

  const handleExport = () => {
    renderComposite();
    const comp = displayCanvasRef.current;
    if (!comp) return;
    const mime = exportFormat === 'jpeg' ? 'image/jpeg' : exportFormat === 'webp' ? 'image/webp' : 'image/png';
    const outC = makeCanvas(docW, docH);
    const octx = outC.getContext('2d')!;
    if (exportFormat === 'jpeg') {
      octx.fillStyle = '#ffffff';
      octx.fillRect(0, 0, docW, docH);
    }
    octx.drawImage(comp, 0, 0);
    const dataUrl = outC.toDataURL(mime, exportQuality / 100);
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `${exportName.trim() || 'artwork'}.${exportFormat}`;
    a.click();
    setExportModalOpen(false);
    onShowToast(`Exported ${a.download}`);
  };

  const handleSaveToFinder = () => {
    renderComposite();
    const comp = displayCanvasRef.current;
    if (!comp) return;
    const dataUrl = comp.toDataURL('image/png');
    const clean = (docName.replace(/\.[^.]+$/, '') || 'gimp-export') + '.png';
    if (openedFileIdRef.current && onUpdateFile) {
      onUpdateFile(openedFileIdRef.current, {
        imageSrc: dataUrl,
        size: `${Math.max(1, Math.round((dataUrl.length * 0.75) / 1024))} KB`,
        modified: 'Just now',
      });
      setSavedHistoryIdx(historyIdxRef.current);
      onShowToast(`Saved ${docName}`);
      return;
    }
    onCreateFile('pictures', clean, `[GIMP PNG Export — ${docW}×${docH}px, ${layers.length} layers]`);
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = clean;
    a.click();
    setSavedHistoryIdx(historyIdxRef.current);
    onShowToast(`Saved ${clean} to Downloads & Pictures`);
  };

  const saveGimpRef = useRef(handleSaveToFinder);
  saveGimpRef.current = handleSaveToFinder;

  useEffect(() => {
    const dirty = historyIdxRef.current > savedHistoryIdx;
    onUnsavedStateChange?.(
      dirty
        ? {
            dirty: true,
            docName,
            onSave: () => saveGimpRef.current(),
          }
        : { dirty: false }
    );
  }, [historyTick, savedHistoryIdx, docName, onUnsavedStateChange]);

  const handleScaleImage = () => {
    const nw = Math.max(32, Math.min(2400, Math.round(scaleW)));
    const nh = Math.max(32, Math.min(2400, Math.round(scaleH)));
    const nextMap = new Map<string, HTMLCanvasElement>();
    layers.forEach((l) => {
      const oldC = layerCanvasesRef.current.get(l.id);
      if (!oldC) return;
      const newC = makeCanvas(nw, nh);
      newC.getContext('2d')!.drawImage(oldC, 0, 0, nw, nh);
      nextMap.set(l.id, newC);
    });
    layerCanvasesRef.current = nextMap;
    setDocW(nw);
    setDocH(nh);
    setScaleModalOpen(false);
    pushHistory(`Scale to ${nw}×${nh}`, layers, activeLayerId, nw, nh);
    setThumbTick((v) => v + 1);
  };

  // Keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'o') {
        e.preventDefault();
        requestGimpOpen('open');
        return;
      }
      const k = e.key.toLowerCase();
      if (k === 'x') {
        setFgColor(bgColor);
        setBgColor(fgColor);
      } else if (k === 'd') {
        setFgColor('#000000');
        setBgColor('#ffffff');
      } else if (k === '[') setBrushSize((s) => Math.max(1, s - 3));
      else if (k === ']') setBrushSize((s) => Math.min(180, s + 3));
      else if (k === 'v') setTool('move');
      else if (k === 'r') setTool('rect-select');
      else if (k === 'e' && e.shiftKey) setTool('eraser');
      else if (k === 'e') setTool('ellipse-select');
      else if (k === 'f') setTool('lasso');
      else if (k === 'u' && e.shiftKey) setTool('blur-brush');
      else if (k === 'u') setTool('fuzzy');
      else if (k === 'c' && e.shiftKey) setTool('crop');
      else if (k === 'c') setTool('clone');
      else if (k === 'o') setTool('picker');
      else if (k === 'z') setTool('zoom');
      else if (k === 'h') setTool('hand');
      else if (k === 't') setTool('text');
      else if (k === 'b' && e.shiftKey) setTool('bucket');
      else if (k === 'g') setTool('gradient');
      else if (k === 'n') setTool('pencil');
      else if (k === 'p') setTool('brush');
      else if (k === 's') setTool('smudge');
      else if (k === 'delete' || k === 'backspace') deleteSelectionPixels();
      else if (k === 'escape') {
        setCropRect(null);
        setTextDraft(null);
        setSelection(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [fgColor, bgColor, handleUndo, handleRedo, deleteSelectionPixels, requestGimpOpen]);

  const toolItems: { id: ToolId; label: string; key: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { id: 'move', label: 'Move Layer', key: 'V', icon: Move },
    { id: 'rect-select', label: 'Rectangle Select', key: 'R', icon: Square },
    { id: 'ellipse-select', label: 'Ellipse Select', key: 'E', icon: Circle },
    { id: 'lasso', label: 'Free Select (Lasso)', key: 'F', icon: Lasso },
    { id: 'fuzzy', label: 'Fuzzy Select (Magic Wand)', key: 'U', icon: Wand2 },
    { id: 'crop', label: 'Crop Tool', key: '⇧C', icon: Crop },
    { id: 'picker', label: 'Color Picker', key: 'O', icon: Pipette },
    { id: 'zoom', label: 'Zoom Tool', key: 'Z', icon: ZoomIn },
    { id: 'hand', label: 'Pan / Hand', key: 'H', icon: Hand },
    { id: 'text', label: 'Text Tool', key: 'T', icon: Type },
    { id: 'bucket', label: 'Bucket Fill', key: '⇧B', icon: PaintBucket },
    { id: 'gradient', label: 'Gradient Blend', key: 'G', icon: Blend },
    { id: 'pencil', label: 'Pencil (Hard Pixel)', key: 'N', icon: Pencil },
    { id: 'brush', label: 'Paintbrush', key: 'P', icon: Brush },
    { id: 'eraser', label: 'Eraser', key: '⇧E', icon: Eraser },
    { id: 'clone', label: 'Clone Stamp (Alt+Click src)', key: 'C', icon: Stamp },
    { id: 'blur-brush', label: 'Blur / Sharpen Brush', key: '⇧U', icon: Droplets },
    { id: 'dodge-burn', label: 'Dodge / Burn', key: '⇧D', icon: Sun },
    { id: 'smudge', label: 'Smudge Brush', key: 'S', icon: Sparkles },
    { id: 'shape', label: 'Shape Tool', key: '', icon: Shapes },
  ];

  const menuDefs: Record<string, { label?: string; shortcut?: string; divider?: boolean; action?: () => void }[]> = {
    File: [
      { label: 'New…', shortcut: '⌘N', action: () => setNewModalOpen(true) },
      { label: 'Open…', shortcut: '⌘O', action: () => requestGimpOpen('open') },
      { label: 'Open as Layer…', action: () => requestGimpOpen('layer') },
      { divider: true },
      { label: 'Save to Finder / Download PNG', shortcut: '⌘S', action: handleSaveToFinder },
      { label: 'Export As (PNG / JPEG / WebP)…', shortcut: '⇧⌘E', action: () => setExportModalOpen(true) },
    ],
    Edit: [
      { label: 'Undo', shortcut: '⌘Z', action: handleUndo },
      { label: 'Redo', shortcut: '⇧⌘Z', action: handleRedo },
      { divider: true },
      { label: 'Clear Selection / Layer', shortcut: 'Del', action: deleteSelectionPixels },
      { label: 'Fill with FG Color', action: () => {
        const c = getActiveCanvas();
        if (!c) return;
        const ctx = c.getContext('2d')!;
        ctx.save();
        clipToSelection(ctx);
        ctx.fillStyle = fgColor;
        ctx.fillRect(0, 0, docW, docH);
        ctx.restore();
        renderComposite();
        pushHistory('Fill FG');
        setThumbTick((v) => v + 1);
      }},
      { label: 'Fill with BG Color', action: () => {
        const c = getActiveCanvas();
        if (!c) return;
        const ctx = c.getContext('2d')!;
        ctx.save();
        clipToSelection(ctx);
        ctx.fillStyle = bgColor;
        ctx.fillRect(0, 0, docW, docH);
        ctx.restore();
        renderComposite();
        pushHistory('Fill BG');
        setThumbTick((v) => v + 1);
      }},
      { divider: true },
      { label: 'Copy Canvas to Clipboard', action: () => {
        displayCanvasRef.current?.toBlob((blob) => {
          if (blob && typeof ClipboardItem !== 'undefined') {
            navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]).then(
              () => onShowToast('Copied image to clipboard'),
              () => onShowToast('Clipboard blocked by browser')
            );
          } else onShowToast('Clipboard image copy unavailable');
        });
      }},
    ],
    Select: [
      { label: 'All', shortcut: '⌘A', action: () => setSelection({ kind: 'rect', x: 0, y: 0, w: docW, h: docH }) },
      { label: 'None', shortcut: '⇧⌘A', action: () => setSelection(null) },
      { label: 'Delete Selected Pixels', shortcut: 'Del', action: deleteSelectionPixels },
    ],
    View: [
      { label: 'Zoom In (125%)', action: () => setZoom((z) => Math.min(8, Number((z * 1.25).toFixed(2)))) },
      { label: 'Zoom Out (80%)', action: () => setZoom((z) => Math.max(0.2, Number((z / 1.25).toFixed(2)))) },
      { label: 'Actual Size (100%)', action: () => { setZoom(1); setPan({ x: 0, y: 0 }); } },
      { label: 'Fit in Viewport', action: () => { setZoom(0.85); setPan({ x: 0, y: 0 }); } },
      { divider: true },
      { label: `${showGrid ? '✓ ' : ''}Show Grid`, action: () => setShowGrid((v) => !v) },
      { label: `${showGuides ? '✓ ' : ''}Show Center Guides`, action: () => setShowGuides((v) => !v) },
      { label: `${showRulers ? '✓ ' : ''}Show Rulers`, action: () => setShowRulers((v) => !v) },
    ],
    Image: [
      { label: 'Scale Image…', action: () => { setScaleW(docW); setScaleH(docH); setScaleModalOpen(true); } },
      { divider: true },
      { label: 'Flatten Image', action: flattenImage },
      { divider: true },
      { label: 'Flip Layer Horizontally', action: () => transformActiveLayer('flip-h') },
      { label: 'Flip Layer Vertically', action: () => transformActiveLayer('flip-v') },
      { label: 'Rotate 90° Clockwise', action: () => transformActiveLayer('rot-90') },
      { label: 'Rotate 90° Counter-Clockwise', action: () => transformActiveLayer('rot-270') },
      { label: 'Rotate Arbitrary Angle…', action: () => openAdjustment('rotate-arbitrary') },
    ],
    Layer: [
      { label: 'New Layer', action: addLayer },
      { label: 'Duplicate Layer', action: duplicateLayer },
      { label: 'Merge Down', action: mergeDown },
      { label: 'Delete Layer', action: () => deleteLayer(activeLayerId) },
    ],
    Colors: [
      { label: 'Color Balance…', action: () => openAdjustment('color-balance') },
      { label: 'Hue-Saturation…', action: () => openAdjustment('hue-saturation') },
      { label: 'Brightness-Contrast…', action: () => openAdjustment('brightness-contrast') },
      { label: 'Levels…', action: () => openAdjustment('levels') },
      { label: 'Curves…', action: () => openAdjustment('curves') },
      { label: 'Threshold…', action: () => openAdjustment('threshold') },
      { label: 'Posterize…', action: () => openAdjustment('posterize') },
      { label: 'Colorize…', action: () => openAdjustment('colorize') },
      { divider: true },
      { label: 'Desaturate (Grayscale)', action: () => runInstantFilter('Desaturate', applyDesaturate) },
      { label: 'Invert Colors', action: () => runInstantFilter('Invert', applyInvert) },
      { label: 'Sepia Tone', action: () => runInstantFilter('Sepia', applySepia) },
      { label: 'Auto White Balance / Stretch', action: () => runInstantFilter('Auto Stretch', applyAutoStretchContrast) },
    ],
    Filters: [
      { label: 'Gaussian Blur…', action: () => openAdjustment('gaussian-blur') },
      { label: 'Sharpen (Unsharp Mask)…', action: () => openAdjustment('sharpen') },
      { label: 'Edge Detect (Sobel)', action: () => runInstantFilter('Edge Detect', applySobelEdges) },
      { label: 'Emboss', action: () => runInstantFilter('Emboss', applyEmboss) },
      { divider: true },
      { label: 'Pixelate / Mosaic…', action: () => openAdjustment('pixelate') },
      { label: 'Vignette…', action: () => openAdjustment('vignette') },
      { label: 'Noise / Film Grain…', action: () => openAdjustment('noise') },
      { label: 'Drop Shadow…', action: () => openAdjustment('drop-shadow') },
      { divider: true },
      { label: 'Chromatic Aberration (RGB)…', action: () => openAdjustment('chromatic') },
      { label: 'Soft Glow / Bloom…', action: () => openAdjustment('glow') },
      { label: 'CRT Scanlines…', action: () => openAdjustment('scanlines') },
    ],
  };

  const activeLayer = layers.find((l) => l.id === activeLayerId);

  return (
    <div className="flex flex-col flex-1 min-h-0 bg-[#323232] text-[#e5e5e5] text-[12px] select-none overflow-hidden">
      <input ref={fileInputRef} type="file" accept="image/*" onChange={handleFileInput} className="hidden" />

      {/* GIMP Classic Top Menu Bar */}
      <div
        ref={menuRef}
        className="h-[26px] shrink-0 bg-[#2b2b2b] border-b border-black/50 px-2 flex items-center justify-between"
      >
        <div className="flex items-center gap-0.5">
          {Object.keys(menuDefs).map((menuKey) => (
            <div key={menuKey} className="relative">
              <button
                type="button"
                onClick={() => setOpenMenu(openMenu === menuKey ? null : menuKey)}
                onMouseEnter={() => openMenu && setOpenMenu(menuKey)}
                className={`px-2 py-0.5 rounded-[3px] text-[11.5px] ${
                  openMenu === menuKey ? 'bg-[#4f7ab6] text-white' : 'hover:bg-white/10'
                }`}
              >
                {menuKey}
              </button>
              {openMenu === menuKey && (
                <div className="absolute left-0 top-[24px] z-[200] min-w-[235px] bg-[#2f2f2f] border border-white/15 rounded-[5px] shadow-2xl p-1">
                  {menuDefs[menuKey].map((item, i) =>
                    item.divider ? (
                      <div key={i} className="my-1 mx-2 border-t border-white/10" />
                    ) : (
                      <button
                        key={i}
                        type="button"
                        onClick={() => {
                          setOpenMenu(null);
                          item.action?.();
                        }}
                        className="w-full px-2.5 py-1 rounded-[3px] text-left flex items-center justify-between gap-4 hover:bg-[#4f7ab6] hover:text-white text-[11.5px]"
                      >
                        <span>{item.label}</span>
                        {item.shortcut && <span className="text-[10.5px] opacity-60">{item.shortcut}</span>}
                      </button>
                    )
                  )}
                </div>
              )}
            </div>
          ))}
        </div>

        {/* Quick Action Strip */}
        <div className="flex items-center gap-1.5 text-[11px]">
          <button
            type="button"
            onClick={handleUndo}
            title="Undo (⌘Z)"
            className="p-1 rounded hover:bg-white/10 disabled:opacity-35"
            disabled={historyIdxRef.current <= 0}
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={handleRedo}
            title="Redo (⇧⌘Z)"
            className="p-1 rounded hover:bg-white/10 disabled:opacity-35"
            disabled={historyIdxRef.current >= history.length - 1}
          >
            <Redo2 className="w-3.5 h-3.5" />
          </button>
          <div className="w-[1px] h-3.5 bg-white/15 mx-0.5" />
          <button
            type="button"
            onClick={() => requestGimpOpen('open')}
            className="px-1.5 py-0.5 rounded bg-white/10 hover:bg-white/20 flex items-center gap-1"
          >
            <FolderOpen className="w-3 h-3" /> Open
          </button>
          <button
            type="button"
            onClick={() => setExportModalOpen(true)}
            className="px-1.5 py-0.5 rounded bg-[#4f7ab6] hover:bg-[#5c89c9] text-white flex items-center gap-1"
          >
            <Download className="w-3 h-3" /> Export
          </button>
        </div>
      </div>

      {/* Main 3-column GIMP Workbench */}
      <div className="flex flex-1 min-h-0">
        {/* LEFT: Toolbox + FG/BG + Tool Options */}
        <aside className="w-[210px] shrink-0 bg-[#3a3a3a] border-r border-black/50 flex flex-col min-h-0 overflow-hidden">
          <div className="p-2 border-b border-black/40">
            <div className="grid grid-cols-5 gap-1">
              {toolItems.map((it) => {
                const Icon = it.icon;
                const active = tool === it.id;
                return (
                  <button
                    key={it.id}
                    type="button"
                    title={`${it.label}${it.key ? ` (${it.key})` : ''}`}
                    onClick={() => {
                      setTool(it.id);
                      if (it.id !== 'crop') setCropRect(null);
                    }}
                    className={`h-[30px] rounded-[4px] flex items-center justify-center border transition-colors ${
                      active
                        ? 'bg-[#212121] border-[#4f7ab6] text-[#60a5fa] shadow-inner'
                        : 'bg-[#454545] border-black/30 hover:bg-[#525252] text-[#e5e5e5]'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                  </button>
                );
              })}
            </div>

            {/* Active FG / BG Swatches */}
            <div className="mt-2.5 flex items-center justify-between px-1">
              <div className="relative w-12 h-10">
                <label
                  title="Background Color"
                  className="absolute right-0 bottom-0 w-7 h-7 rounded-[3px] border border-white/40 shadow cursor-pointer"
                  style={{ backgroundColor: bgColor }}
                >
                  <input type="color" value={bgColor} onChange={(e) => setBgColor(e.target.value)} className="sr-only" />
                </label>
                <label
                  title="Foreground Color"
                  className="absolute left-0 top-0 w-7 h-7 rounded-[3px] border border-white/80 shadow-md cursor-pointer"
                  style={{ backgroundColor: fgColor }}
                >
                  <input type="color" value={fgColor} onChange={(e) => setFgColor(e.target.value)} className="sr-only" />
                </label>
              </div>
              <div className="flex flex-col gap-1 text-[10px]">
                <button
                  type="button"
                  onClick={() => {
                    setFgColor(bgColor);
                    setBgColor(fgColor);
                  }}
                  className="px-2 py-0.5 rounded bg-[#4a4a4a] hover:bg-[#595959] flex items-center gap-1"
                >
                  <ArrowUpDown className="w-2.5 h-2.5" /> Swap (X)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setFgColor('#000000');
                    setBgColor('#ffffff');
                  }}
                  className="px-2 py-0.5 rounded bg-[#4a4a4a] hover:bg-[#595959]"
                >
                  B/W (D)
                </button>
              </div>
            </div>
          </div>

          {/* Tool Options */}
          <div className="flex-1 overflow-y-auto mac-scrollbar p-2.5 space-y-2.5 text-[11px]">
            <div className="font-semibold text-[#93c5fd] uppercase tracking-wider text-[10px]">
              {toolItems.find((x) => x.id === tool)?.label}
            </div>

            {['brush', 'pencil', 'eraser', 'clone', 'blur-brush', 'dodge-burn', 'smudge'].includes(tool) && (
              <>
                <label className="block space-y-0.5">
                  <div className="flex justify-between">
                    <span>Size</span>
                    <span className="tabular-nums opacity-75">{brushSize}px</span>
                  </div>
                  <input type="range" min={1} max={140} value={brushSize} onChange={(e) => setBrushSize(Number(e.target.value))} className="w-full accent-[#4f7ab6]" />
                </label>
                <label className="block space-y-0.5">
                  <div className="flex justify-between">
                    <span>Opacity</span>
                    <span className="tabular-nums opacity-75">{brushOpacity}%</span>
                  </div>
                  <input type="range" min={5} max={100} value={brushOpacity} onChange={(e) => setBrushOpacity(Number(e.target.value))} className="w-full accent-[#4f7ab6]" />
                </label>
                {['brush', 'eraser'].includes(tool) && (
                  <label className="block space-y-0.5">
                    <div className="flex justify-between">
                      <span>Hardness</span>
                      <span className="tabular-nums opacity-75">{brushHardness}%</span>
                    </div>
                    <input type="range" min={0} max={100} value={brushHardness} onChange={(e) => setBrushHardness(Number(e.target.value))} className="w-full accent-[#4f7ab6]" />
                  </label>
                )}
              </>
            )}

            {tool === 'brush' && (
              <div className="space-y-1">
                <span>Brush Tip</span>
                <div className="grid grid-cols-3 gap-1">
                  {(['round', 'soft', 'square', 'calligraphy', 'spray'] as BrushShape[]).map((b) => (
                    <button
                      key={b}
                      type="button"
                      onClick={() => setBrushShape(b)}
                      className={`px-1 py-1 rounded text-[10px] capitalize border ${
                        brushShape === b ? 'bg-[#4f7ab6] border-[#60a5fa] text-white' : 'bg-[#464646] border-white/10'
                      }`}
                    >
                      {b}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {['bucket', 'fuzzy'].includes(tool) && (
              <label className="block space-y-0.5">
                <div className="flex justify-between">
                  <span>Threshold / Tolerance</span>
                  <span className="tabular-nums opacity-75">{tolerance}</span>
                </div>
                <input type="range" min={0} max={160} value={tolerance} onChange={(e) => setTolerance(Number(e.target.value))} className="w-full accent-[#4f7ab6]" />
              </label>
            )}

            {tool === 'gradient' && (
              <div className="flex gap-1">
                {(['linear', 'radial'] as const).map((g) => (
                  <button
                    key={g}
                    type="button"
                    onClick={() => setGradientType(g)}
                    className={`flex-1 py-1 rounded capitalize border ${
                      gradientType === g ? 'bg-[#4f7ab6] border-[#60a5fa]' : 'bg-[#464646] border-white/10'
                    }`}
                  >
                    {g}
                  </button>
                ))}
              </div>
            )}

            {tool === 'dodge-burn' && (
              <div className="flex gap-1">
                {(['dodge', 'burn'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setDodgeMode(m)}
                    className={`flex-1 py-1 rounded capitalize border ${
                      dodgeMode === m ? 'bg-[#4f7ab6] border-[#60a5fa]' : 'bg-[#464646] border-white/10'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
            )}

            {tool === 'blur-brush' && (
              <div className="flex gap-1">
                {(['blur', 'sharpen'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setBlurBrushMode(m)}
                    className={`flex-1 py-1 rounded capitalize border ${
                      blurBrushMode === m ? 'bg-[#4f7ab6] border-[#60a5fa]' : 'bg-[#464646] border-white/10'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
            )}

            {tool === 'shape' && (
              <div className="space-y-2">
                <div className="grid grid-cols-3 gap-1">
                  {(['rect', 'round-rect', 'ellipse', 'line', 'arrow', 'star'] as ShapeKind[]).map((sk) => (
                    <button
                      key={sk}
                      type="button"
                      onClick={() => setShapeKind(sk)}
                      className={`py-1 rounded text-[10px] capitalize border ${
                        shapeKind === sk ? 'bg-[#4f7ab6] border-[#60a5fa]' : 'bg-[#464646] border-white/10'
                      }`}
                    >
                      {sk.replace('-', ' ')}
                    </button>
                  ))}
                </div>
                <div className="flex gap-1">
                  {(['fill', 'stroke', 'both'] as const).map((sm) => (
                    <button
                      key={sm}
                      type="button"
                      onClick={() => setShapeMode(sm)}
                      className={`flex-1 py-0.5 rounded capitalize text-[10px] border ${
                        shapeMode === sm ? 'bg-[#4f7ab6] border-[#60a5fa]' : 'bg-[#464646] border-white/10'
                      }`}
                    >
                      {sm}
                    </button>
                  ))}
                </div>
                <label className="block space-y-0.5">
                  <div className="flex justify-between">
                    <span>Stroke Width</span>
                    <span>{strokeWidth}px</span>
                  </div>
                  <input type="range" min={1} max={32} value={strokeWidth} onChange={(e) => setStrokeWidth(Number(e.target.value))} className="w-full accent-[#4f7ab6]" />
                </label>
              </div>
            )}

            {tool === 'text' && (
              <div className="space-y-2">
                <select
                  value={textFont}
                  onChange={(e) => setTextFont(e.target.value)}
                  className="w-full bg-[#2a2a2a] border border-white/15 rounded px-1.5 py-1 outline-none"
                >
                  {['Helvetica Neue', 'Arial', 'Georgia', 'Courier New', 'Impact', 'Times New Roman'].map((f) => (
                    <option key={f} value={f}>{f}</option>
                  ))}
                </select>
                <label className="block space-y-0.5">
                  <div className="flex justify-between">
                    <span>Font Size</span>
                    <span>{textSize}px</span>
                  </div>
                  <input type="range" min={10} max={140} value={textSize} onChange={(e) => setTextSize(Number(e.target.value))} className="w-full accent-[#4f7ab6]" />
                </label>
                <div className="flex gap-1">
                  <button
                    type="button"
                    onClick={() => setTextBold((v) => !v)}
                    className={`flex-1 py-1 rounded font-bold border ${textBold ? 'bg-[#4f7ab6] border-[#60a5fa]' : 'bg-[#464646] border-white/10'}`}
                  >
                    B
                  </button>
                  <button
                    type="button"
                    onClick={() => setTextItalic((v) => !v)}
                    className={`flex-1 py-1 rounded italic border ${textItalic ? 'bg-[#4f7ab6] border-[#60a5fa]' : 'bg-[#464646] border-white/10'}`}
                  >
                    I
                  </button>
                </div>
                <div className="text-[10px] opacity-70">Click anywhere on the canvas to place text.</div>
              </div>
            )}

            {tool === 'crop' && cropRect && (
              <div className="space-y-1.5 pt-1">
                <div className="text-[10.5px] opacity-80">
                  {Math.round(cropRect.w)} × {Math.round(cropRect.h)} px
                </div>
                <div className="flex gap-1">
                  <button type="button" onClick={applyCrop} className="flex-1 py-1 rounded bg-[#4f7ab6] text-white font-medium">
                    Apply Crop
                  </button>
                  <button type="button" onClick={() => setCropRect(null)} className="px-2 py-1 rounded bg-[#4a4a4a]">
                    Cancel
                  </button>
                </div>
              </div>
            )}

            {tool === 'clone' && (
              <div className="text-[10.5px] opacity-75">
                {cloneSource
                  ? `Source: (${Math.round(cloneSource.x)}, ${Math.round(cloneSource.y)})`
                  : 'Hold Alt + Click canvas to set clone source.'}
              </div>
            )}

            {/* Quick transform buttons */}
            <div className="pt-2 border-t border-white/10 space-y-1.5">
              <div className="text-[10px] uppercase tracking-wider opacity-60">Quick Transform</div>
              <div className="grid grid-cols-4 gap-1">
                <button type="button" title="Flip Horizontal" onClick={() => transformActiveLayer('flip-h')} className="p-1.5 rounded bg-[#464646] hover:bg-[#555] flex justify-center"><FlipHorizontal className="w-3.5 h-3.5" /></button>
                <button type="button" title="Flip Vertical" onClick={() => transformActiveLayer('flip-v')} className="p-1.5 rounded bg-[#464646] hover:bg-[#555] flex justify-center"><FlipVertical className="w-3.5 h-3.5" /></button>
                <button type="button" title="Rotate 90° CCW" onClick={() => transformActiveLayer('rot-270')} className="p-1.5 rounded bg-[#464646] hover:bg-[#555] flex justify-center"><RotateCcw className="w-3.5 h-3.5" /></button>
                <button type="button" title="Rotate 90° CW" onClick={() => transformActiveLayer('rot-90')} className="p-1.5 rounded bg-[#464646] hover:bg-[#555] flex justify-center"><RotateCw className="w-3.5 h-3.5" /></button>
              </div>
            </div>
          </div>
        </aside>

        {/* CENTER: Canvas Viewport with Rulers */}
        <section className="flex-1 min-w-0 flex flex-col bg-[#242424] overflow-hidden relative">
          {/* Document Tab Strip */}
          <div className="h-[26px] shrink-0 bg-[#2e2e2e] border-b border-black/50 px-2 flex items-center justify-between text-[11px]">
            <div className="flex items-center gap-2">
              <span className="px-2 py-0.5 rounded bg-[#3f3f3f] border border-white/10 font-medium truncate max-w-[200px]">
                {docName} ({docW}×{docH})
              </span>
              {selection && (
                <button
                  type="button"
                  onClick={() => setSelection(null)}
                  className="px-1.5 py-0.5 rounded bg-sky-600/30 text-sky-300 hover:bg-sky-600/50 text-[10px]"
                >
                  Clear Selection
                </button>
              )}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowGrid((v) => !v)}
                className={`p-1 rounded ${showGrid ? 'bg-[#4f7ab6] text-white' : 'hover:bg-white/10'}`}
                title="Toggle Grid"
              >
                <Grid3x3 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={handleSaveToFinder}
                className="px-1.5 py-0.5 rounded bg-white/10 hover:bg-white/20 flex items-center gap-1"
              >
                <Save className="w-3 h-3" /> Save
              </button>
            </div>
          </div>

          {/* Interactive Canvas Area */}
          <div
            className="flex-1 min-h-0 overflow-hidden relative flex items-center justify-center"
            onWheel={(e) => {
              if (e.ctrlKey || e.metaKey) {
                e.preventDefault();
                setZoom((z) => Math.max(0.2, Math.min(8, Number((z * (e.deltaY < 0 ? 1.1 : 0.9)).toFixed(2)))));
              }
            }}
            onMouseLeave={() => setCursorDoc(null)}
          >
            {/* Top & Left Rulers */}
            {showRulers && (
              <>
                <div className="absolute top-0 left-[18px] right-0 h-[18px] bg-[#2f2f2f] border-b border-black/50 flex items-end overflow-hidden pointer-events-none z-10 text-[8.5px] text-neutral-400">
                  {Array.from({ length: 24 }).map((_, i) => (
                    <div key={i} className="shrink-0 w-[64px] border-l border-white/20 pl-0.5 leading-none pb-0.5">
                      {Math.round((i * 64) / zoom)}
                    </div>
                  ))}
                </div>
                <div className="absolute top-[18px] left-0 bottom-0 w-[18px] bg-[#2f2f2f] border-r border-black/50 flex flex-col overflow-hidden pointer-events-none z-10 text-[8.5px] text-neutral-400">
                  {Array.from({ length: 18 }).map((_, i) => (
                    <div key={i} className="shrink-0 h-[64px] border-t border-white/20 pt-0.5 text-center leading-none">
                      {Math.round((i * 64) / zoom)}
                    </div>
                  ))}
                </div>
                <div className="absolute top-0 left-0 w-[18px] h-[18px] bg-[#2f2f2f] border-r border-b border-black/50 z-20" />
              </>
            )}

            {/* Canvas Container with Transparency Checkerboard */}
            <div
              className="relative shadow-[0_12px_40px_rgba(0,0,0,0.65)] ring-1 ring-white/15"
              style={{
                width: `${docW * zoom}px`,
                height: `${docH * zoom}px`,
                transform: `translate(${pan.x}px, ${pan.y}px)`,
                backgroundImage:
                  'linear-gradient(45deg, #52525b 25%, transparent 25%), linear-gradient(-45deg, #52525b 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #52525b 75%), linear-gradient(-45deg, transparent 75%, #52525b 75%)',
                backgroundSize: '16px 16px',
                backgroundPosition: '0 0, 0 8px, 8px -8px, -8px 0px',
                backgroundColor: '#3f3f46',
                cursor:
                  tool === 'hand'
                    ? 'grab'
                    : tool === 'zoom'
                    ? 'zoom-in'
                    : tool === 'text'
                    ? 'text'
                    : tool === 'move'
                    ? 'move'
                    : 'crosshair',
              }}
              onMouseDown={handleCanvasMouseDown}
              onMouseMove={handleCanvasMouseMove}
              onMouseUp={handleCanvasMouseUp}
            >
              <canvas ref={displayCanvasRef} className="absolute inset-0 w-full h-full pointer-events-none" />
              <canvas ref={overlayCanvasRef} className="absolute inset-0 w-full h-full pointer-events-none" />

              {/* Inline Text Entry */}
              {textDraft && (
                <div
                  onMouseDown={(e) => e.stopPropagation()}
                  className="absolute z-30 flex flex-col gap-1"
                  style={{ left: `${textDraft.x * zoom}px`, top: `${textDraft.y * zoom}px` }}
                >
                  <textarea
                    autoFocus
                    value={textDraft.value}
                    onChange={(e) => setTextDraft({ ...textDraft, value: e.target.value })}
                    placeholder="Type text…"
                    rows={2}
                    className="bg-black/45 border border-sky-400 rounded px-1.5 py-0.5 outline-none min-w-[160px]"
                    style={{
                      color: fgColor,
                      fontFamily: textFont,
                      fontSize: `${Math.max(12, textSize * zoom)}px`,
                      fontWeight: textBold ? 700 : 400,
                      fontStyle: textItalic ? 'italic' : 'normal',
                      lineHeight: 1.15,
                    }}
                  />
                  <div className="flex gap-1">
                    <button type="button" onClick={commitText} className="px-2 py-0.5 rounded bg-[#4f7ab6] text-white text-[10.5px]">
                      Commit
                    </button>
                    <button type="button" onClick={() => setTextDraft(null)} className="px-2 py-0.5 rounded bg-neutral-700 text-white text-[10.5px]">
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Bottom Status Bar */}
          <div className="h-[24px] shrink-0 bg-[#2b2b2b] border-t border-black/50 px-2.5 flex items-center justify-between text-[10.5px] text-neutral-300">
            <div className="flex items-center gap-3 tabular-nums">
              <span>{cursorDoc ? `${Math.round(cursorDoc.x)}, ${Math.round(cursorDoc.y)} px` : '—'}</span>
              <span>Layer: {activeLayer?.name || 'None'}</span>
              {selection && <span className="text-sky-300">Selection active</span>}
            </div>
            <div className="flex items-center gap-2">
              <button type="button" onClick={() => setZoom((z) => Math.max(0.2, Number((z - 0.15).toFixed(2))))} className="px-1 hover:bg-white/10 rounded">−</button>
              <select
                value={Math.round(zoom * 100)}
                onChange={(e) => setZoom(Number(e.target.value) / 100)}
                className="bg-[#3a3a3a] border border-white/15 rounded px-1 py-0 text-[10.5px] tabular-nums outline-none"
              >
                {[25, 50, 75, 100, 125, 150, 200, 300, 400, 600].map((p) => (
                  <option key={p} value={p}>{p}%</option>
                ))}
                {![25, 50, 75, 100, 125, 150, 200, 300, 400, 600].includes(Math.round(zoom * 100)) && (
                  <option value={Math.round(zoom * 100)}>{Math.round(zoom * 100)}%</option>
                )}
              </select>
              <button type="button" onClick={() => setZoom((z) => Math.min(8, Number((z + 0.15).toFixed(2))))} className="px-1 hover:bg-white/10 rounded">+</button>
            </div>
          </div>
        </section>

        {/* RIGHT: Dockable Dialogs (Layers / History+Histogram / Brushes+Swatches) */}
        <aside className="w-[244px] shrink-0 bg-[#3a3a3a] border-l border-black/50 flex flex-col min-h-0">
          <div className="grid grid-cols-3 border-b border-black/40 bg-[#303030] text-[10.5px]">
            {([
              ['layers', 'Layers', Layers],
              ['history', 'History', Undo2],
              ['brushes', 'Colors', ImageIcon],
            ] as const).map(([id, label, Icon]) => (
              <button
                key={id}
                type="button"
                onClick={() => setRightTab(id)}
                className={`py-1.5 flex items-center justify-center gap-1 border-b-2 ${
                  rightTab === id ? 'bg-[#3a3a3a] border-[#4f7ab6] text-white font-medium' : 'border-transparent text-neutral-400 hover:text-white'
                }`}
              >
                <Icon className="w-3 h-3" /> {label}
              </button>
            ))}
          </div>

          {rightTab === 'layers' && (
            <div className="flex-1 flex flex-col min-h-0 p-2 gap-2">
              {activeLayer && (
                <div className="space-y-1.5 pb-2 border-b border-white/10 text-[11px]">
                  <label className="flex items-center gap-2">
                    <span className="w-12 opacity-75">Mode:</span>
                    <select
                      value={activeLayer.blendMode}
                      onChange={(e) => {
                        setLayers((prev) =>
                          prev.map((l) => (l.id === activeLayerId ? { ...l, blendMode: e.target.value as BlendMode } : l))
                        );
                        setThumbTick((v) => v + 1);
                      }}
                      className="flex-1 bg-[#2a2a2a] border border-white/15 rounded px-1.5 py-0.5 text-[11px] outline-none"
                    >
                      {BLEND_MODE_OPTIONS.map((bm) => (
                        <option key={bm.value} value={bm.value}>{bm.label}</option>
                      ))}
                    </select>
                  </label>
                  <label className="block space-y-0.5">
                    <div className="flex justify-between">
                      <span>Opacity</span>
                      <span className="tabular-nums opacity-75">{activeLayer.opacity}%</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={activeLayer.opacity}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        setLayers((prev) => prev.map((l) => (l.id === activeLayerId ? { ...l, opacity: val } : l)));
                      }}
                      className="w-full accent-[#4f7ab6]"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      setLayers((prev) =>
                        prev.map((l) => (l.id === activeLayerId ? { ...l, lockAlpha: !l.lockAlpha } : l))
                      )
                    }
                    className={`px-2 py-0.5 rounded text-[10.5px] flex items-center gap-1 border ${
                      activeLayer.lockAlpha ? 'bg-[#4f7ab6] border-[#60a5fa] text-white' : 'bg-[#464646] border-white/10'
                    }`}
                  >
                    <Lock className="w-2.5 h-2.5" /> Lock Alpha Channel
                  </button>
                </div>
              )}

              {/* Layer Stack List */}
              <div className="flex-1 overflow-y-auto mac-scrollbar space-y-1">
                {layers.map((layer, idx) => {
                  const active = layer.id === activeLayerId;
                  const lCanvas = layerCanvasesRef.current.get(layer.id);
                  return (
                    <div
                      key={`${layer.id}-${thumbTick}`}
                      onClick={() => setActiveLayerId(layer.id)}
                      className={`flex items-center gap-2 p-1.5 rounded-[4px] border cursor-default ${
                        active ? 'bg-[#4f7ab6]/45 border-[#60a5fa]' : 'bg-[#2f2f2f] border-transparent hover:bg-[#444]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setLayers((prev) =>
                            prev.map((l) => (l.id === layer.id ? { ...l, visible: !l.visible } : l))
                          );
                        }}
                        className="p-0.5 opacity-80 hover:opacity-100"
                      >
                        {layer.visible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5 opacity-40" />}
                      </button>
                      <div className="w-8 h-6 rounded-[2px] border border-white/20 overflow-hidden bg-neutral-700 shrink-0">
                        {lCanvas && (
                          <img
                            src={lCanvas.toDataURL('image/png')}
                            alt={layer.name}
                            className="w-full h-full object-contain"
                          />
                        )}
                      </div>
                      <div className="flex-1 min-w-0">
                        {renamingLayerId === layer.id ? (
                          <input
                            autoFocus
                            value={renameLayerVal}
                            onChange={(e) => setRenameLayerVal(e.target.value)}
                            onBlur={() => {
                              if (renameLayerVal.trim()) {
                                setLayers((prev) =>
                                  prev.map((l) => (l.id === layer.id ? { ...l, name: renameLayerVal.trim() } : l))
                                );
                              }
                              setRenamingLayerId(null);
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                            }}
                            className="w-full bg-[#1e1e1e] border border-sky-400 rounded px-1 text-[11px] outline-none"
                          />
                        ) : (
                          <div
                            onDoubleClick={(e) => {
                              e.stopPropagation();
                              setRenamingLayerId(layer.id);
                              setRenameLayerVal(layer.name);
                            }}
                            className="text-[11px] font-medium truncate"
                          >
                            {layer.name}
                          </div>
                        )}
                        <div className="text-[9.5px] opacity-60 truncate">
                          {BLEND_MODE_OPTIONS.find((b) => b.value === layer.blendMode)?.label} · {layer.opacity}%
                        </div>
                      </div>
                      <div className="flex flex-col gap-0.5">
                        <button
                          type="button"
                          onClick={(e) => { e.stopPropagation(); moveLayer(idx, -1); }}
                          disabled={idx === 0}
                          className="opacity-60 hover:opacity-100 disabled:opacity-20"
                        >
                          <ArrowUp className="w-2.5 h-2.5" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => { e.stopPropagation(); moveLayer(idx, 1); }}
                          disabled={idx === layers.length - 1}
                          className="opacity-60 hover:opacity-100 disabled:opacity-20"
                        >
                          <ArrowDown className="w-2.5 h-2.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Layer Action Buttons */}
              <div className="pt-1.5 border-t border-white/10 flex items-center justify-between gap-1">
                <button type="button" onClick={addLayer} title="New Layer" className="flex-1 py-1 rounded bg-[#464646] hover:bg-[#555] flex justify-center"><Plus className="w-3.5 h-3.5" /></button>
                <button type="button" onClick={duplicateLayer} title="Duplicate Layer" className="flex-1 py-1 rounded bg-[#464646] hover:bg-[#555] flex justify-center"><Copy className="w-3.5 h-3.5" /></button>
                <button type="button" onClick={mergeDown} title="Merge Down" className="flex-1 py-1 rounded bg-[#464646] hover:bg-[#555] text-[10px]">Merge</button>
                <button type="button" onClick={() => deleteLayer(activeLayerId)} title="Delete Layer" className="flex-1 py-1 rounded bg-[#464646] hover:bg-red-600/70 flex justify-center"><Trash2 className="w-3.5 h-3.5" /></button>
              </div>
            </div>
          )}

          {rightTab === 'history' && (
            <div className="flex-1 flex flex-col min-h-0 p-2 gap-2.5">
              <div>
                <div className="text-[10px] uppercase tracking-wider opacity-65 mb-1">RGB Histogram</div>
                <canvas ref={histogramRef} width={224} height={76} className="w-full rounded border border-white/15 bg-[#18181b]" />
              </div>
              <div className="flex-1 overflow-y-auto mac-scrollbar space-y-1">
                <div className="text-[10px] uppercase tracking-wider opacity-65 mb-1">Undo History</div>
                {history.map((h) => (
                  <button
                    key={h.idx}
                    type="button"
                    onClick={() => restoreHistory(h.idx)}
                    className={`w-full px-2 py-1 rounded text-left text-[11px] truncate ${
                      historyIdxRef.current === h.idx
                        ? 'bg-[#4f7ab6] text-white font-medium'
                        : h.idx > historyIdxRef.current
                        ? 'bg-[#2a2a2a] opacity-45 hover:opacity-80'
                        : 'bg-[#2f2f2f] hover:bg-[#464646]'
                    }`}
                  >
                    {h.idx + 1}. {h.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {rightTab === 'brushes' && (
            <div className="flex-1 overflow-y-auto mac-scrollbar p-2.5 space-y-3">
              <div>
                <div className="text-[10px] uppercase tracking-wider opacity-65 mb-1.5">Color Palette</div>
                <div className="grid grid-cols-6 gap-1">
                  {SWATCHES.map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      onClick={() => setFgColor(hex)}
                      title={hex}
                      className={`h-6 rounded-[3px] border ${
                        fgColor.toLowerCase() === hex ? 'border-white ring-1 ring-sky-400' : 'border-black/40'
                      }`}
                      style={{ backgroundColor: hex }}
                    />
                  ))}
                </div>
              </div>
              <div>
                <div className="text-[10px] uppercase tracking-wider opacity-65 mb-1.5">Quick Filters</div>
                <div className="grid grid-cols-2 gap-1 text-[10.5px]">
                  <button type="button" onClick={() => openAdjustment('brightness-contrast')} className="px-2 py-1.5 rounded bg-[#464646] hover:bg-[#565656]">Brightness</button>
                  <button type="button" onClick={() => openAdjustment('hue-saturation')} className="px-2 py-1.5 rounded bg-[#464646] hover:bg-[#565656]">Hue / Sat</button>
                  <button type="button" onClick={() => openAdjustment('curves')} className="px-2 py-1.5 rounded bg-[#464646] hover:bg-[#565656]">Curves</button>
                  <button type="button" onClick={() => openAdjustment('gaussian-blur')} className="px-2 py-1.5 rounded bg-[#464646] hover:bg-[#565656]">Blur</button>
                  <button type="button" onClick={() => openAdjustment('chromatic')} className="px-2 py-1.5 rounded bg-[#464646] hover:bg-[#565656]">RGB Split</button>
                  <button type="button" onClick={() => openAdjustment('vignette')} className="px-2 py-1.5 rounded bg-[#464646] hover:bg-[#565656]">Vignette</button>
                  <button type="button" onClick={() => runInstantFilter('Grayscale', applyDesaturate)} className="px-2 py-1.5 rounded bg-[#464646] hover:bg-[#565656]">Grayscale</button>
                  <button type="button" onClick={() => runInstantFilter('Sepia', applySepia)} className="px-2 py-1.5 rounded bg-[#464646] hover:bg-[#565656]">Sepia</button>
                </div>
              </div>
            </div>
          )}
        </aside>
      </div>

      {/* Live Adjustment / Filter Dialog */}
      {adjId && (
        <div className="fixed inset-0 z-[1000] pointer-events-none flex items-center justify-end pr-8">
          <div className="pointer-events-auto w-[300px] rounded-[8px] bg-[#2e2e2e] border border-white/20 shadow-2xl p-3.5 space-y-3 text-[11.5px]">
            <div className="flex items-center justify-between border-b border-white/10 pb-2">
              <span className="font-semibold text-white">{ADJUSTMENT_TITLES[adjId]}</span>
              <button type="button" onClick={() => setAdjParams(DEFAULT_ADJUSTMENT_PARAMS)} className="text-[10.5px] text-sky-400 hover:underline">
                Reset
              </button>
            </div>

            {adjId === 'brightness-contrast' && (
              <>
                <Slider label="Brightness" value={adjParams.brightness} min={-100} max={100} onChange={(v) => setAdjParams((p) => ({ ...p, brightness: v }))} />
                <Slider label="Contrast" value={adjParams.contrast} min={-100} max={100} onChange={(v) => setAdjParams((p) => ({ ...p, contrast: v }))} />
              </>
            )}
            {adjId === 'hue-saturation' && (
              <>
                <Slider label="Hue" value={adjParams.hue} min={-180} max={180} onChange={(v) => setAdjParams((p) => ({ ...p, hue: v }))} />
                <Slider label="Saturation" value={adjParams.saturation} min={-100} max={100} onChange={(v) => setAdjParams((p) => ({ ...p, saturation: v }))} />
                <Slider label="Lightness" value={adjParams.lightness} min={-100} max={100} onChange={(v) => setAdjParams((p) => ({ ...p, lightness: v }))} />
              </>
            )}
            {adjId === 'levels' && (
              <>
                <Slider label="Input Black" value={adjParams.inBlack} min={0} max={240} onChange={(v) => setAdjParams((p) => ({ ...p, inBlack: v }))} />
                <Slider label="Gamma" value={adjParams.gamma} min={0.2} max={3} step={0.05} onChange={(v) => setAdjParams((p) => ({ ...p, gamma: v }))} />
                <Slider label="Input White" value={adjParams.inWhite} min={15} max={255} onChange={(v) => setAdjParams((p) => ({ ...p, inWhite: v }))} />
              </>
            )}
            {adjId === 'color-balance' && (
              <>
                <Slider label="Cyan ↔ Red" value={adjParams.cbRed} min={-100} max={100} onChange={(v) => setAdjParams((p) => ({ ...p, cbRed: v }))} />
                <Slider label="Magenta ↔ Green" value={adjParams.cbGreen} min={-100} max={100} onChange={(v) => setAdjParams((p) => ({ ...p, cbGreen: v }))} />
                <Slider label="Yellow ↔ Blue" value={adjParams.cbBlue} min={-100} max={100} onChange={(v) => setAdjParams((p) => ({ ...p, cbBlue: v }))} />
              </>
            )}
            {adjId === 'curves' && (
              <div className="space-y-2">
                <CurvePreview low={adjParams.curveLow} mid={adjParams.curveMid} high={adjParams.curveHigh} />
                <Slider label="Shadows" value={adjParams.curveLow} min={0} max={255} onChange={(v) => setAdjParams((p) => ({ ...p, curveLow: v }))} />
                <Slider label="Midtones" value={adjParams.curveMid} min={0} max={255} onChange={(v) => setAdjParams((p) => ({ ...p, curveMid: v }))} />
                <Slider label="Highlights" value={adjParams.curveHigh} min={0} max={255} onChange={(v) => setAdjParams((p) => ({ ...p, curveHigh: v }))} />
              </div>
            )}
            {adjId === 'threshold' && (
              <Slider label="Threshold" value={adjParams.threshold} min={0} max={255} onChange={(v) => setAdjParams((p) => ({ ...p, threshold: v }))} />
            )}
            {adjId === 'posterize' && (
              <Slider label="Levels" value={adjParams.posterize} min={2} max={16} onChange={(v) => setAdjParams((p) => ({ ...p, posterize: v }))} />
            )}
            {adjId === 'colorize' && (
              <>
                <Slider label="Hue" value={adjParams.colorizeHue} min={0} max={360} onChange={(v) => setAdjParams((p) => ({ ...p, colorizeHue: v }))} />
                <Slider label="Saturation" value={adjParams.colorizeSat} min={0} max={100} onChange={(v) => setAdjParams((p) => ({ ...p, colorizeSat: v }))} />
              </>
            )}
            {adjId === 'gaussian-blur' && (
              <Slider label="Blur Radius (px)" value={adjParams.blurRadius} min={1} max={24} onChange={(v) => setAdjParams((p) => ({ ...p, blurRadius: v }))} />
            )}
            {adjId === 'sharpen' && (
              <Slider label="Amount" value={adjParams.sharpenAmount} min={0.2} max={4} step={0.1} onChange={(v) => setAdjParams((p) => ({ ...p, sharpenAmount: v }))} />
            )}
            {adjId === 'pixelate' && (
              <Slider label="Tile Size (px)" value={adjParams.pixelSize} min={2} max={48} onChange={(v) => setAdjParams((p) => ({ ...p, pixelSize: v }))} />
            )}
            {adjId === 'vignette' && (
              <Slider label="Strength (%)" value={adjParams.vignetteStrength} min={0} max={100} onChange={(v) => setAdjParams((p) => ({ ...p, vignetteStrength: v }))} />
            )}
            {adjId === 'noise' && (
              <Slider label="Grain Amount" value={adjParams.noiseAmount} min={1} max={100} onChange={(v) => setAdjParams((p) => ({ ...p, noiseAmount: v }))} />
            )}
            {adjId === 'chromatic' && (
              <Slider label="RGB Shift (px)" value={adjParams.chromaticShift} min={1} max={24} onChange={(v) => setAdjParams((p) => ({ ...p, chromaticShift: v }))} />
            )}
            {adjId === 'glow' && (
              <Slider label="Bloom Strength (%)" value={adjParams.glowStrength} min={5} max={100} onChange={(v) => setAdjParams((p) => ({ ...p, glowStrength: v }))} />
            )}
            {adjId === 'scanlines' && (
              <Slider label="Line Gap (px)" value={adjParams.scanlineGap} min={2} max={8} onChange={(v) => setAdjParams((p) => ({ ...p, scanlineGap: v }))} />
            )}
            {adjId === 'drop-shadow' && (
              <>
                <Slider label="Offset X" value={adjParams.shadowOffsetX} min={-40} max={40} onChange={(v) => setAdjParams((p) => ({ ...p, shadowOffsetX: v }))} />
                <Slider label="Offset Y" value={adjParams.shadowOffsetY} min={-40} max={40} onChange={(v) => setAdjParams((p) => ({ ...p, shadowOffsetY: v }))} />
                <Slider label="Blur" value={adjParams.shadowBlur} min={0} max={40} onChange={(v) => setAdjParams((p) => ({ ...p, shadowBlur: v }))} />
              </>
            )}
            {adjId === 'rotate-arbitrary' && (
              <Slider label="Angle (°)" value={adjParams.rotateAngle} min={-180} max={180} onChange={(v) => setAdjParams((p) => ({ ...p, rotateAngle: v }))} />
            )}

            <div className="flex justify-end gap-2 pt-2 border-t border-white/10">
              <button type="button" onClick={cancelAdjustment} className="px-3 py-1 rounded bg-[#4a4a4a] hover:bg-[#5a5a5a]">Cancel</button>
              <button type="button" onClick={applyAdjustmentConfirm} className="px-3 py-1 rounded bg-[#4f7ab6] hover:bg-[#5d89c8] text-white font-medium">OK</button>
            </div>
          </div>
        </div>
      )}

      {/* New Image Modal */}
      {newModalOpen && (
        <div className="fixed inset-0 z-[1000] bg-black/50 flex items-center justify-center">
          <div className="w-[340px] rounded-[8px] bg-[#2e2e2e] border border-white/20 p-4 space-y-3 shadow-2xl">
            <div className="font-semibold text-[13px]">Create a New Image</div>
            <div className="flex gap-1.5 flex-wrap">
              {[
                ['800×600', 800, 600],
                ['1280×720', 1280, 720],
                ['1920×1080', 1920, 1080],
                ['1080×1080', 1080, 1080],
              ].map(([lbl, w, h]) => (
                <button
                  key={lbl as string}
                  type="button"
                  onClick={() => { setNewW(w as number); setNewH(h as number); }}
                  className="px-2 py-0.5 rounded bg-[#454545] hover:bg-[#4f7ab6] text-[10.5px]"
                >
                  {lbl as string}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-0.5">
                <span className="opacity-75">Width (px)</span>
                <input type="number" value={newW} onChange={(e) => setNewW(Number(e.target.value))} className="w-full bg-[#1f1f1f] border border-white/15 rounded px-2 py-1" />
              </label>
              <label className="space-y-0.5">
                <span className="opacity-75">Height (px)</span>
                <input type="number" value={newH} onChange={(e) => setNewH(Number(e.target.value))} className="w-full bg-[#1f1f1f] border border-white/15 rounded px-2 py-1" />
              </label>
            </div>
            <label className="block space-y-0.5">
              <span className="opacity-75">Fill With</span>
              <select value={newBg} onChange={(e) => setNewBg(e.target.value as 'white' | 'black' | 'transparent')} className="w-full bg-[#1f1f1f] border border-white/15 rounded px-2 py-1">
                <option value="white">White</option>
                <option value="black">Black</option>
                <option value="transparent">Transparency</option>
              </select>
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setNewModalOpen(false)} className="px-3 py-1 rounded bg-[#4a4a4a]">Cancel</button>
              <button type="button" onClick={handleCreateNew} className="px-3 py-1 rounded bg-[#4f7ab6] text-white font-medium">Create</button>
            </div>
          </div>
        </div>
      )}

      {/* Export Image Modal */}
      {exportModalOpen && (
        <div className="fixed inset-0 z-[1000] bg-black/50 flex items-center justify-center">
          <div className="w-[340px] rounded-[8px] bg-[#2e2e2e] border border-white/20 p-4 space-y-3 shadow-2xl">
            <div className="font-semibold text-[13px]">Export Image</div>
            <label className="block space-y-0.5">
              <span className="opacity-75">File Name</span>
              <input type="text" value={exportName} onChange={(e) => setExportName(e.target.value)} className="w-full bg-[#1f1f1f] border border-white/15 rounded px-2 py-1" />
            </label>
            <div className="flex gap-1.5">
              {(['png', 'jpeg', 'webp'] as const).map((fmt) => (
                <button
                  key={fmt}
                  type="button"
                  onClick={() => setExportFormat(fmt)}
                  className={`flex-1 py-1 rounded uppercase font-medium border ${
                    exportFormat === fmt ? 'bg-[#4f7ab6] border-[#60a5fa] text-white' : 'bg-[#454545] border-white/10'
                  }`}
                >
                  {fmt}
                </button>
              ))}
            </div>
            {exportFormat !== 'png' && (
              <Slider label="Quality (%)" value={exportQuality} min={10} max={100} onChange={setExportQuality} />
            )}
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setExportModalOpen(false)} className="px-3 py-1 rounded bg-[#4a4a4a]">Cancel</button>
              <button type="button" onClick={handleExport} className="px-3 py-1 rounded bg-[#4f7ab6] text-white font-medium">Export</button>
            </div>
          </div>
        </div>
      )}

      {/* Scale Image Modal */}
      {scaleModalOpen && (
        <div className="fixed inset-0 z-[1000] bg-black/50 flex items-center justify-center">
          <div className="w-[300px] rounded-[8px] bg-[#2e2e2e] border border-white/20 p-4 space-y-3 shadow-2xl">
            <div className="font-semibold text-[13px]">Scale Image</div>
            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-0.5">
                <span className="opacity-75">Width (px)</span>
                <input type="number" value={scaleW} onChange={(e) => setScaleW(Number(e.target.value))} className="w-full bg-[#1f1f1f] border border-white/15 rounded px-2 py-1" />
              </label>
              <label className="space-y-0.5">
                <span className="opacity-75">Height (px)</span>
                <input type="number" value={scaleH} onChange={(e) => setScaleH(Number(e.target.value))} className="w-full bg-[#1f1f1f] border border-white/15 rounded px-2 py-1" />
              </label>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setScaleModalOpen(false)} className="px-3 py-1 rounded bg-[#4a4a4a]">Cancel</button>
              <button type="button" onClick={handleScaleImage} className="px-3 py-1 rounded bg-[#4f7ab6] text-white font-medium">Scale</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

function drawShapeOnCtx(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  kind: ShapeKind,
  mode: 'fill' | 'stroke' | 'both',
  fg: string,
  bg: string,
  lineWidth: number
) {
  ctx.save();
  ctx.fillStyle = bg;
  ctx.strokeStyle = fg;
  ctx.lineWidth = lineWidth;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const x = Math.min(x1, x2);
  const y = Math.min(y1, y2);
  const w = Math.abs(x2 - x1);
  const h = Math.abs(y2 - y1);

  if (kind === 'line') {
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  } else if (kind === 'arrow') {
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    const ang = Math.atan2(y2 - y1, x2 - x1);
    const len = Math.max(12, lineWidth * 3.2);
    ctx.beginPath();
    ctx.moveTo(x2, y2);
    ctx.lineTo(x2 - len * Math.cos(ang - Math.PI / 6), y2 - len * Math.sin(ang - Math.PI / 6));
    ctx.lineTo(x2 - len * Math.cos(ang + Math.PI / 6), y2 - len * Math.sin(ang + Math.PI / 6));
    ctx.closePath();
    ctx.fillStyle = fg;
    ctx.fill();
  } else {
    ctx.beginPath();
    if (kind === 'rect') ctx.rect(x, y, w, h);
    else if (kind === 'round-rect') ctx.roundRect(x, y, w, h, Math.min(24, w / 4, h / 4));
    else if (kind === 'ellipse') ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
    else if (kind === 'star') drawStarPath(ctx, x + w / 2, y + h / 2, Math.min(w, h) / 2, 5);
    if (mode === 'fill' || mode === 'both') ctx.fill();
    if (mode === 'stroke' || mode === 'both') ctx.stroke();
  }
  ctx.restore();
}

const Slider: React.FC<{
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (v: number) => void;
}> = ({ label, value, min, max, step = 1, onChange }) => (
  <label className="block space-y-0.5">
    <div className="flex justify-between text-[11px]">
      <span>{label}</span>
      <span className="tabular-nums opacity-75">{Number.isInteger(step) ? Math.round(value) : value.toFixed(2)}</span>
    </div>
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={(e) => onChange(Number(e.target.value))}
      className="w-full accent-[#4f7ab6]"
    />
  </label>
);

const CurvePreview: React.FC<{ low: number; mid: number; high: number }> = ({ low, mid, high }) => {
  const lut = useMemo(() => buildCurveLUT(low, mid, high), [low, mid, high]);
  const pts = Array.from({ length: 64 })
    .map((_, i) => {
      const x = (i / 63) * 180;
      const y = 110 - (lut[i * 4] / 255) * 110;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  return (
    <svg viewBox="0 0 180 110" className="w-full h-[110px] bg-[#1a1a1a] border border-white/15 rounded">
      {[27.5, 55, 82.5].map((y) => (
        <line key={y} x1="0" y1={y} x2="180" y2={y} stroke="rgba(255,255,255,0.08)" />
      ))}
      {[45, 90, 135].map((x) => (
        <line key={x} x1={x} y1="0" x2={x} y2="110" stroke="rgba(255,255,255,0.08)" />
      ))}
      <line x1="0" y1="110" x2="180" y2="0" stroke="rgba(255,255,255,0.22)" strokeDasharray="3 3" />
      <polyline points={pts} fill="none" stroke="#60a5fa" strokeWidth="2" />
    </svg>
  );
};
