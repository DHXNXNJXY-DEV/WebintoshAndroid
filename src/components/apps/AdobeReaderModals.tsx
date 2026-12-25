import React, { useEffect, useRef, useState } from 'react';
import { Lock, PenTool, Trash2, Type, Upload, X } from 'lucide-react';
import { PdfDocMeta, createSignatureDataUrlFromText, formatBytes } from './pdfEngine';
import { AdobeReaderIcon } from '../icons/CatalinaIcons';

interface SignatureModalProps {
  mode: 'signature' | 'initials';
  onSave: (dataUrl: string) => void;
  onClose: () => void;
}

export const SignatureModal: React.FC<SignatureModalProps> = ({ mode, onSave, onClose }) => {
  const [tab, setTab] = useState<'draw' | 'type' | 'upload'>('draw');
  const [inkColor, setInkColor] = useState('#111827');
  const [typedText, setTypedText] = useState(mode === 'initials' ? 'W.U.' : 'Alex Morgan');
  const [uploadedUrl, setUploadedUrl] = useState<string | null>(null);
  const [hasStroke, setHasStroke] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawingRef = useRef(false);
  const lastRef = useRef<{ x: number; y: number } | null>(null);

  const getPos = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * e.currentTarget.width,
      y: ((e.clientY - rect.top) / rect.height) * e.currentTarget.height,
    };
  };

  const clearCanvas = () => {
    const c = canvasRef.current;
    if (!c) return;
    const ctx = c.getContext('2d');
    ctx?.clearRect(0, 0, c.width, c.height);
    setHasStroke(false);
  };

  const handleApply = () => {
    if (tab === 'draw') {
      const c = canvasRef.current;
      if (!c || !hasStroke) return;
      onSave(c.toDataURL('image/png'));
    } else if (tab === 'type') {
      if (!typedText.trim()) return;
      onSave(createSignatureDataUrlFromText(typedText.trim(), inkColor));
    } else if (uploadedUrl) {
      onSave(uploadedUrl);
    }
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[1050] bg-black/45 backdrop-blur-[2px] flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-[500px] max-w-full rounded-lg bg-[#f2f2f3] text-[#1f2937] shadow-2xl border border-[#b0b3b8] overflow-hidden"
      >
        <div className="h-9 px-3 bg-gradient-to-b from-[#e9e9eb] to-[#d5d6d9] border-b border-[#b0b3b8] flex items-center justify-between">
          <span className="text-[12.5px] font-semibold">
            {mode === 'initials' ? 'Create Initials' : 'Create Digital Signature'}
          </span>
          <button type="button" onClick={onClose} className="p-1 rounded hover:bg-black/10">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="p-4 space-y-3">
          {/* Tabs */}
          <div className="flex items-center gap-1 p-0.5 rounded bg-[#dfe1e5] border border-[#c2c5ca]">
            {([
              ['draw', 'Draw', PenTool],
              ['type', 'Type', Type],
              ['upload', 'Image', Upload],
            ] as const).map(([key, label, Icon]) => (
              <button
                key={key}
                type="button"
                onClick={() => setTab(key)}
                className={`flex-1 py-1.5 px-2 rounded text-[12px] font-medium flex items-center justify-center gap-1.5 transition-colors ${
                  tab === key ? 'bg-white text-[#b91c1c] shadow-sm' : 'text-[#4b5563] hover:text-black'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {label}
              </button>
            ))}
          </div>

          {/* Ink color */}
          <div className="flex items-center justify-between text-[11.5px]">
            <span className="text-[#4b5563] font-medium">Ink Color:</span>
            <div className="flex items-center gap-1.5">
              {['#111827', '#1d4ed8', '#b91c1c', '#0f766e'].map((col) => (
                <button
                  key={col}
                  type="button"
                  onClick={() => setInkColor(col)}
                  className={`w-5 h-5 rounded-full border-2 ${
                    inkColor === col ? 'border-[#d91e18] scale-110' : 'border-white shadow'
                  }`}
                  style={{ backgroundColor: col }}
                  aria-label={col}
                />
              ))}
            </div>
          </div>

          {tab === 'draw' && (
            <div className="space-y-1.5">
              <div className="relative bg-white border border-[#b0b3b8] rounded overflow-hidden">
                <canvas
                  ref={canvasRef}
                  width={460}
                  height={150}
                  className="w-full h-[150px] cursor-crosshair block touch-none"
                  onMouseDown={(e) => {
                    drawingRef.current = true;
                    lastRef.current = getPos(e);
                  }}
                  onMouseMove={(e) => {
                    if (!drawingRef.current || !lastRef.current) return;
                    const c = canvasRef.current;
                    const ctx = c?.getContext('2d');
                    if (!ctx) return;
                    const p = getPos(e);
                    ctx.strokeStyle = inkColor;
                    ctx.lineWidth = 3;
                    ctx.lineCap = 'round';
                    ctx.lineJoin = 'round';
                    ctx.beginPath();
                    ctx.moveTo(lastRef.current.x, lastRef.current.y);
                    ctx.lineTo(p.x, p.y);
                    ctx.stroke();
                    lastRef.current = p;
                    setHasStroke(true);
                  }}
                  onMouseUp={() => {
                    drawingRef.current = false;
                    lastRef.current = null;
                  }}
                  onMouseLeave={() => {
                    drawingRef.current = false;
                    lastRef.current = null;
                  }}
                />
                <div className="pointer-events-none absolute left-6 right-6 bottom-6 border-b border-dashed border-[#cbd5e1]" />
                {!hasStroke && (
                  <span className="pointer-events-none absolute inset-0 flex items-center justify-center text-[12px] text-[#9ca3af]">
                    Sign here with your mouse or trackpad
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={clearCanvas}
                className="text-[11.5px] text-[#4b5563] hover:text-[#b91c1c] flex items-center gap-1"
              >
                <Trash2 className="w-3 h-3" /> Clear
              </button>
            </div>
          )}

          {tab === 'type' && (
            <div className="space-y-2.5">
              <input
                type="text"
                value={typedText}
                onChange={(e) => setTypedText(e.target.value)}
                placeholder={mode === 'initials' ? 'Your initials' : 'Your full name'}
                className="w-full px-3 py-1.5 rounded border border-[#b0b3b8] bg-white text-[13px] outline-none focus:border-[#d91e18]"
              />
              <div className="h-[110px] rounded border border-[#b0b3b8] bg-white flex items-center justify-center px-4 overflow-hidden">
                <span
                  style={{
                    color: inkColor,
                    fontFamily: '"Snell Roundhand", "Brush Script MT", "Apple Chancery", Georgia, serif',
                    fontStyle: 'italic',
                    fontSize: mode === 'initials' ? '52px' : '42px',
                  }}
                >
                  {typedText || 'Preview'}
                </span>
              </div>
            </div>
          )}

          {tab === 'upload' && (
            <div className="h-[150px] rounded border border-dashed border-[#9ca3af] bg-white flex flex-col items-center justify-center gap-2 p-4">
              {uploadedUrl ? (
                <img src={uploadedUrl} alt="Uploaded signature" className="max-h-[96px] object-contain" />
              ) : (
                <span className="text-[12px] text-[#6b7280]">Choose a PNG or JPG signature image</span>
              )}
              <label className="px-3 py-1 rounded bg-[#e5e7eb] hover:bg-[#d1d5db] text-[12px] font-medium cursor-pointer border border-[#c0c4ca]">
                Browse Image…
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    const reader = new FileReader();
                    reader.onload = () => setUploadedUrl(reader.result as string);
                    reader.readAsDataURL(f);
                  }}
                />
              </label>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2 border-t border-[#d1d5db]">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 rounded text-[12px] border border-[#b0b3b8] bg-white hover:bg-[#f3f4f6]"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleApply}
              disabled={(tab === 'draw' && !hasStroke) || (tab === 'type' && !typedText.trim()) || (tab === 'upload' && !uploadedUrl)}
              className="px-4 py-1.5 rounded text-[12px] font-semibold text-white bg-[#d91e18] hover:bg-[#b91c1c] disabled:opacity-45"
            >
              Apply
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

interface PropertiesModalProps {
  meta: PdfDocMeta;
  pageSizeLabel: string;
  annotationCount: number;
  onClose: () => void;
}

export const PropertiesModal: React.FC<PropertiesModalProps> = ({
  meta,
  pageSizeLabel,
  annotationCount,
  onClose,
}) => {
  const [tab, setTab] = useState<'description' | 'security' | 'advanced'>('description');
  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[1050] bg-black/40 flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-[500px] max-w-full rounded-lg bg-[#f2f2f3] text-[#1f2937] shadow-2xl border border-[#b0b3b8] overflow-hidden text-[12px]"
      >
        <div className="h-9 px-3 bg-gradient-to-b from-[#e9e9eb] to-[#d5d6d9] border-b border-[#b0b3b8] flex items-center justify-between">
          <span className="font-semibold">Document Properties</span>
          <button type="button" onClick={onClose} className="p-1 rounded hover:bg-black/10">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="p-4 space-y-3">
          <div className="flex gap-1 border-b border-[#c7c9ce] pb-1">
            {([
              ['description', 'Description'],
              ['security', 'Security'],
              ['advanced', 'Advanced'],
            ] as const).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setTab(key)}
                className={`px-3 py-1 rounded-t text-[12px] font-medium ${
                  tab === key
                    ? 'bg-white border border-b-0 border-[#c7c9ce] text-[#b91c1c]'
                    : 'text-[#4b5563] hover:text-black'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {tab === 'description' && (
            <div className="bg-white border border-[#d1d5db] rounded p-3 space-y-1.5">
              <div className="grid grid-cols-[120px_1fr] gap-y-1.5">
                <span className="text-[#6b7280] font-medium">File:</span>
                <span className="truncate font-semibold">{meta.fileName}</span>
                <span className="text-[#6b7280] font-medium">Title:</span>
                <span className="truncate">{meta.title || '—'}</span>
                <span className="text-[#6b7280] font-medium">Author:</span>
                <span>{meta.author || '—'}</span>
                <span className="text-[#6b7280] font-medium">Subject:</span>
                <span>{meta.subject || '—'}</span>
                <span className="text-[#6b7280] font-medium">Keywords:</span>
                <span>{meta.keywords || '—'}</span>
                <span className="text-[#6b7280] font-medium">Application:</span>
                <span>{meta.creator || 'Adobe Reader XI'}</span>
                <span className="text-[#6b7280] font-medium">PDF Producer:</span>
                <span className="truncate">{meta.producer || 'pdf-lib / PDF.js'}</span>
                <span className="text-[#6b7280] font-medium">PDF Version:</span>
                <span className="tabular-nums">{meta.pdfVersion}</span>
                <span className="text-[#6b7280] font-medium">File Size:</span>
                <span className="tabular-nums">{formatBytes(meta.fileSize)}</span>
                <span className="text-[#6b7280] font-medium">Page Size:</span>
                <span className="tabular-nums">{pageSizeLabel}</span>
                <span className="text-[#6b7280] font-medium">Number of Pages:</span>
                <span className="tabular-nums">{meta.pageCount}</span>
                <span className="text-[#6b7280] font-medium">Annotations:</span>
                <span className="tabular-nums">{annotationCount}</span>
              </div>
            </div>
          )}

          {tab === 'security' && (
            <div className="bg-white border border-[#d1d5db] rounded p-3 space-y-2">
              <div className="font-semibold flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5 text-[#4b5563]" />
                {meta.encrypted ? 'Password Security Enabled' : 'No Security'}
              </div>
              <div className="grid grid-cols-[150px_1fr] gap-y-1 text-[#374151]">
                <span>Printing:</span><span>Allowed</span>
                <span>Document Assembly:</span><span>Allowed</span>
                <span>Content Copying:</span><span>Allowed</span>
                <span>Commenting:</span><span>Allowed</span>
                <span>Filling of form fields:</span><span>Allowed</span>
                <span>Signing:</span><span>Allowed</span>
              </div>
            </div>
          )}

          {tab === 'advanced' && (
            <div className="bg-white border border-[#d1d5db] rounded p-3 space-y-1.5 text-[#374151]">
              <div><span className="font-medium">Rendering Engine:</span> PDF.js High-DPI Canvas + Text Layer</div>
              <div><span className="font-medium">Export Engine:</span> pdf-lib Binary PDF Writer</div>
              <div><span className="font-medium">Tagged PDF:</span> No</div>
              <div><span className="font-medium">Fast Web View:</span> Yes</div>
              <div><span className="font-medium">Language:</span> en-US / ja-JP</div>
            </div>
          )}

          <div className="flex justify-end pt-1">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-1.5 rounded text-[12px] font-medium text-white bg-[#d91e18] hover:bg-[#b91c1c]"
            >
              OK
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export const AboutReaderModal: React.FC<{ onClose: () => void }> = ({ onClose }) => (
  <div
    onClick={onClose}
    className="fixed inset-0 z-[1050] bg-black/45 flex items-center justify-center p-4"
  >
    <div
      onClick={(e) => e.stopPropagation()}
      className="w-[420px] max-w-full rounded-lg overflow-hidden bg-white text-[#1f2937] shadow-2xl border border-[#999]"
    >
      <div className="bg-gradient-to-br from-[#d91e18] to-[#8d0c09] p-6 text-white flex items-center gap-4">
        <div className="shrink-0">
          <AdobeReaderIcon size={58} />
        </div>
        <div>
          <div className="text-[22px] font-bold tracking-tight leading-tight">Adobe Reader XI</div>
          <div className="text-[12px] text-white/85 mt-0.5">Version 11.0.23 (11.0.23.22)</div>
        </div>
      </div>
      <div className="p-5 space-y-2 text-[12px] text-[#4b5563]">
        <p>
          Full-featured PDF reader with real PDF.js rendering, text search, bookmarks, thumbnails,
          commenting &amp; markups, stamps, Fill &amp; Sign digital signatures, Read Out Loud TTS,
          and genuine PDF binary export via pdf-lib.
        </p>
        <div className="pt-2 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded text-[12px] font-semibold bg-[#d91e18] text-white hover:bg-[#b91c1c]"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  </div>
);

interface PasswordModalProps {
  fileName: string;
  error?: string;
  onSubmit: (password: string) => void;
  onClose: () => void;
}

export const PasswordModal: React.FC<PasswordModalProps> = ({ fileName, error, onSubmit, onClose }) => {
  const [pw, setPw] = useState('');
  return (
    <div className="fixed inset-0 z-[1060] bg-black/50 flex items-center justify-center p-4">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit(pw);
        }}
        className="w-[380px] max-w-full rounded-lg bg-[#f2f2f3] text-[#1f2937] shadow-2xl border border-[#b0b3b8] overflow-hidden text-[12.5px]"
      >
        <div className="h-9 px-3 bg-gradient-to-b from-[#e9e9eb] to-[#d5d6d9] border-b border-[#b0b3b8] flex items-center gap-2 font-semibold">
          <Lock className="w-3.5 h-3.5 text-[#b91c1c]" />
          <span>Password Required</span>
        </div>
        <div className="p-4 space-y-3">
          <p className="text-[#374151]">
            <span className="font-semibold">{fileName}</span> is protected. Enter the document password to open it.
          </p>
          <input
            autoFocus
            type="password"
            value={pw}
            onChange={(e) => setPw(e.target.value)}
            placeholder="Enter password"
            className="w-full px-3 py-1.5 rounded border border-[#b0b3b8] bg-white outline-none focus:border-[#d91e18]"
          />
          {error && <div className="text-[11.5px] text-[#b91c1c] font-medium">{error}</div>}
          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 rounded border border-[#b0b3b8] bg-white hover:bg-[#f3f4f6]"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-1.5 rounded font-semibold text-white bg-[#d91e18] hover:bg-[#b91c1c]"
            >
              Unlock PDF
            </button>
          </div>
        </div>
      </form>
    </div>
  );
};
