import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { PDFDocument, StandardFonts, rgb, degrees } from 'pdf-lib';

// Configure Vite-bundled worker so PDF.js works reliably offline & in production
pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export { pdfjsLib };

export type PdfTool =
  | 'select'
  | 'hand'
  | 'snapshot'
  | 'sticky'
  | 'highlight'
  | 'underline'
  | 'strikethrough'
  | 'freetext'
  | 'callout'
  | 'ink'
  | 'eraser'
  | 'line'
  | 'arrow'
  | 'rect'
  | 'oval'
  | 'stamp'
  | 'check'
  | 'cross'
  | 'dot'
  | 'signature'
  | 'initials'
  | 'date';

export type AnnotationType =
  | 'sticky'
  | 'highlight'
  | 'underline'
  | 'strikethrough'
  | 'freetext'
  | 'callout'
  | 'ink'
  | 'line'
  | 'arrow'
  | 'rect'
  | 'oval'
  | 'stamp'
  | 'check'
  | 'cross'
  | 'dot'
  | 'signature'
  | 'initials'
  | 'date';

export type StampPreset =
  | 'APPROVED'
  | 'REJECTED'
  | 'DRAFT'
  | 'CONFIDENTIAL'
  | 'FINAL'
  | 'REVIEWED'
  | 'COMPLETED';

export type CommentStatus = 'none' | 'accepted' | 'rejected' | 'completed';

export interface PdfReply {
  id: string;
  author: string;
  text: string;
  timestamp: string;
}

export interface PdfAnnotation {
  id: string;
  page: number; // 1-indexed logical page number (in current non-deleted order)
  type: AnnotationType;
  // Normalized coordinates (0..1 relative to displayed page width/height)
  x: number;
  y: number;
  w: number;
  h: number;
  x2?: number;
  y2?: number;
  points?: { x: number; y: number }[];
  color: string;
  opacity?: number;
  strokeWidth?: number;
  fontSize?: number;
  text?: string;
  stampLabel?: StampPreset;
  imageDataUrl?: string; // PNG data URL for signatures & initials
  author: string;
  createdAt: string;
  status: CommentStatus;
  replies: PdfReply[];
  open?: boolean;
}

export interface PdfBookmark {
  id: string;
  title: string;
  page: number;
  level: number;
  custom?: boolean;
}

export interface PdfAttachment {
  id: string;
  name: string;
  size: number;
  dataUrl: string;
  addedAt: string;
}

export interface PdfDocMeta {
  title: string;
  author: string;
  subject: string;
  keywords: string;
  creator: string;
  producer: string;
  pdfVersion: string;
  pageCount: number;
  fileSize: number;
  fileName: string;
  encrypted: boolean;
}

export interface StampStyle {
  label: StampPreset;
  color: string;
  bg: string;
  border: string;
}

export const STAMP_PRESETS: StampStyle[] = [
  { label: 'APPROVED', color: '#15803d', bg: 'rgba(220,252,231,0.88)', border: '#16a34a' },
  { label: 'REJECTED', color: '#b91c1c', bg: 'rgba(254,226,226,0.88)', border: '#dc2626' },
  { label: 'DRAFT', color: '#1d4ed8', bg: 'rgba(219,234,254,0.88)', border: '#2563eb' },
  { label: 'CONFIDENTIAL', color: '#991b1b', bg: 'rgba(254,226,226,0.9)', border: '#991b1b' },
  { label: 'FINAL', color: '#0f766e', bg: 'rgba(204,251,241,0.88)', border: '#0d9488' },
  { label: 'REVIEWED', color: '#6d28d9', bg: 'rgba(237,233,254,0.88)', border: '#7c3aed' },
  { label: 'COMPLETED', color: '#166534', bg: 'rgba(220,252,231,0.9)', border: '#15803d' },
];

export const ANNOTATION_COLORS = [
  '#facc15', // classic Acrobat highlight yellow
  '#22c55e', // green
  '#38bdf8', // sky blue
  '#f472b6', // pink
  '#ef4444', // Acrobat red
  '#2563eb', // ink blue
  '#111827', // black
  '#a855f7', // purple
];

export function uid(prefix = 'ann'): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

export function hexToRgbNorm(hex: string): { r: number; g: number; b: number } {
  const clean = hex.replace('#', '').trim();
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean.padEnd(6, '0').slice(0, 6);
  const num = parseInt(full, 16);
  if (Number.isNaN(num)) return { r: 0.98, g: 0.8, b: 0.08 };
  return {
    r: ((num >> 16) & 255) / 255,
    g: ((num >> 8) & 255) / 255,
    b: (num & 255) / 255,
  };
}

export function uint8ToDataUrl(bytes: Uint8Array, mime = 'application/pdf'): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return `data:${mime};base64,${btoa(binary)}`;
}

export function dataUrlToUint8(dataUrl: string): Uint8Array {
  const idx = dataUrl.indexOf(',');
  const b64 = idx >= 0 ? dataUrl.slice(idx + 1) : dataUrl;
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function nowShort(): string {
  return new Date().toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function createSignatureDataUrlFromText(text: string, color = '#111827'): string {
  const canvas = document.createElement('canvas');
  canvas.width = 480;
  canvas.height = 140;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = color;
  ctx.font = 'italic 60px "Snell Roundhand", "Brush Script MT", "Apple Chancery", Georgia, serif';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  ctx.fillText(text || 'Signature', canvas.width / 2, canvas.height / 2 + 4);
  return canvas.toDataURL('image/png');
}

function drawHeaderFooter(
  page: ReturnType<PDFDocument['addPage']>,
  font: Awaited<ReturnType<PDFDocument['embedFont']>>,
  bold: Awaited<ReturnType<PDFDocument['embedFont']>>,
  title: string,
  pageNum: number,
  totalPages: number
) {
  const { width, height } = page.getSize();
  // Top rule
  page.drawRectangle({ x: 0, y: height - 36, width, height: 36, color: rgb(0.95, 0.95, 0.96) });
  page.drawLine({ start: { x: 0, y: height - 36 }, end: { x: width, y: height - 36 }, thickness: 0.75, color: rgb(0.82, 0.83, 0.86) });
  page.drawRectangle({ x: 48, y: height - 24, width: 10, height: 10, color: rgb(0.85, 0.12, 0.09) });
  page.drawText(title, { x: 64, y: height - 22, size: 9.5, font: bold, color: rgb(0.2, 0.22, 0.26) });
  page.drawText('Adobe Reader XI  ·  PDF 1.7', {
    x: width - 178,
    y: height - 22,
    size: 8.5,
    font,
    color: rgb(0.45, 0.47, 0.52),
  });
  // Footer
  page.drawLine({ start: { x: 48, y: 42 }, end: { x: width - 48, y: 42 }, thickness: 0.5, color: rgb(0.82, 0.83, 0.86) });
  page.drawText(`Webintosh Document Archive`, { x: 48, y: 26, size: 8, font, color: rgb(0.48, 0.5, 0.55) });
  page.drawText(`Page ${pageNum} of ${totalPages}`, { x: width - 102, y: 26, size: 8, font: bold, color: rgb(0.32, 0.34, 0.38) });
}

export async function generateSamplePdfBytes(
  kind: 'welcome' | 'invoice' | 'contract'
): Promise<{ fileName: string; bytes: Uint8Array; bookmarks: PdfBookmark[] }> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const italic = await doc.embedFont(StandardFonts.HelveticaOblique);

  if (kind === 'invoice') {
    doc.setTitle('Enterprise Invoice #INV-2026-1042');
    doc.setAuthor('Webintosh Finance');
    doc.setSubject('Billing Statement & Approval');
    doc.setKeywords(['invoice', 'billing', 'finance', 'approval', 'pdf']);
    doc.setCreator('Adobe Reader XI');

    const p1 = doc.addPage([612, 792]);
    drawHeaderFooter(p1, font, bold, 'Enterprise Invoice #INV-2026-1042', 1, 2);
    p1.drawText('INVOICE', { x: 48, y: 710, size: 28, font: bold, color: rgb(0.12, 0.14, 0.18) });
    p1.drawText('Invoice No: INV-2026-1042', { x: 400, y: 722, size: 10, font: bold, color: rgb(0.2, 0.22, 0.26) });
    p1.drawText('Issue Date: December 20, 2026', { x: 400, y: 706, size: 9.5, font, color: rgb(0.35, 0.37, 0.42) });
    p1.drawText('Due Date: January 19, 2027', { x: 400, y: 691, size: 9.5, font, color: rgb(0.35, 0.37, 0.42) });

    p1.drawText('Bill To:', { x: 48, y: 656, size: 9.5, font: bold, color: rgb(0.45, 0.47, 0.52) });
    p1.drawText('Webintosh Systems Corporation', { x: 48, y: 640, size: 11.5, font: bold, color: rgb(0.12, 0.14, 0.18) });
    p1.drawText('1400 Infinite Way, Suite 400', { x: 48, y: 624, size: 9.5, font, color: rgb(0.35, 0.37, 0.42) });
    p1.drawText('San Francisco, CA 94107', { x: 48, y: 610, size: 9.5, font, color: rgb(0.35, 0.37, 0.42) });

    // Table header
    p1.drawRectangle({ x: 48, y: 548, width: 516, height: 24, color: rgb(0.14, 0.16, 0.2) });
    p1.drawText('Description', { x: 60, y: 556, size: 9.5, font: bold, color: rgb(1, 1, 1) });
    p1.drawText('Qty', { x: 350, y: 556, size: 9.5, font: bold, color: rgb(1, 1, 1) });
    p1.drawText('Rate', { x: 410, y: 556, size: 9.5, font: bold, color: rgb(1, 1, 1) });
    p1.drawText('Amount', { x: 492, y: 556, size: 9.5, font: bold, color: rgb(1, 1, 1) });

    const rows = [
      ['Workstation Software Suite License (Annual)', '12', '$240.00', '$2,880.00'],
      ['Document Management & PDF Security Pack', '1', '$1,250.00', '$1,250.00'],
      ['Priority Enterprise Deployment Support', '8 hrs', '$165.00', '$1,320.00'],
      ['Cloud Backup & Verification Add-on', '12', '$85.00', '$1,020.00'],
    ];
    let ry = 524;
    rows.forEach((r, idx) => {
      if (idx % 2 === 1) {
        p1.drawRectangle({ x: 48, y: ry - 6, width: 516, height: 24, color: rgb(0.96, 0.97, 0.98) });
      }
      p1.drawText(r[0], { x: 60, y: ry + 2, size: 9.5, font, color: rgb(0.15, 0.17, 0.2) });
      p1.drawText(r[1], { x: 350, y: ry + 2, size: 9.5, font, color: rgb(0.25, 0.27, 0.3) });
      p1.drawText(r[2], { x: 410, y: ry + 2, size: 9.5, font, color: rgb(0.25, 0.27, 0.3) });
      p1.drawText(r[3], { x: 492, y: ry + 2, size: 9.5, font: bold, color: rgb(0.15, 0.17, 0.2) });
      ry -= 26;
    });

    p1.drawLine({ start: { x: 350, y: ry - 6 }, end: { x: 564, y: ry - 6 }, thickness: 1, color: rgb(0.75, 0.77, 0.8) });
    p1.drawText('Subtotal:', { x: 408, y: ry - 26, size: 10, font, color: rgb(0.3, 0.32, 0.36) });
    p1.drawText('$6,470.00', { x: 492, y: ry - 26, size: 10, font: bold, color: rgb(0.12, 0.14, 0.18) });
    p1.drawText('Tax (8.5%):', { x: 408, y: ry - 44, size: 10, font, color: rgb(0.3, 0.32, 0.36) });
    p1.drawText('$549.95', { x: 492, y: ry - 44, size: 10, font: bold, color: rgb(0.12, 0.14, 0.18) });
    p1.drawRectangle({ x: 392, y: ry - 76, width: 172, height: 26, color: rgb(0.85, 0.12, 0.09) });
    p1.drawText('TOTAL DUE', { x: 406, y: ry - 67, size: 10, font: bold, color: rgb(1, 1, 1) });
    p1.drawText('$7,019.95', { x: 492, y: ry - 67, size: 10.5, font: bold, color: rgb(1, 1, 1) });

    p1.drawText('Tip: Use Fill & Sign or Stamps on the right panel to mark this invoice APPROVED and add your signature.', {
      x: 48,
      y: 260,
      size: 9.5,
      font: italic,
      color: rgb(0.4, 0.42, 0.46),
    });

    p1.drawText('Approval Signature:', { x: 48, y: 178, size: 9.5, font: bold, color: rgb(0.25, 0.27, 0.32) });
    p1.drawLine({ start: { x: 48, y: 126 }, end: { x: 300, y: 126 }, thickness: 1, color: rgb(0.4, 0.42, 0.46) });
    p1.drawText('Date:', { x: 350, y: 178, size: 9.5, font: bold, color: rgb(0.25, 0.27, 0.32) });
    p1.drawLine({ start: { x: 350, y: 126 }, end: { x: 540, y: 126 }, thickness: 1, color: rgb(0.4, 0.42, 0.46) });

    const p2 = doc.addPage([612, 792]);
    drawHeaderFooter(p2, font, bold, 'Enterprise Invoice #INV-2026-1042', 2, 2);
    p2.drawText('Payment Instructions & Terms', { x: 48, y: 706, size: 18, font: bold, color: rgb(0.12, 0.14, 0.18) });
    const terms = [
      '1. Payment is due within 30 calendar days from the issue date (Net 30).',
      '2. Reference Invoice #INV-2026-1042 on all bank wire or ACH remittance advices.',
      '3. Late balances beyond 30 days may accrue a 1.5% monthly administrative fee.',
      '4. For billing inquiries contact accounting@webintosh.example.',
      '5. Keep a digitally signed and stamped PDF copy for your internal audit records.',
    ];
    let ty = 668;
    terms.forEach((line) => {
      p2.drawText(line, { x: 48, y: ty, size: 10.5, font, color: rgb(0.22, 0.24, 0.28) });
      ty -= 24;
    });

    const bytes = await doc.save();
    return {
      fileName: 'Enterprise_Invoice_2026.pdf',
      bytes,
      bookmarks: [
        { id: 'bm-1', title: 'Invoice Summary', page: 1, level: 0 },
        { id: 'bm-2', title: 'Payment Terms', page: 2, level: 0 },
      ],
    };
  }

  if (kind === 'contract') {
    doc.setTitle('Master Service Agreement v3');
    doc.setAuthor('Webintosh Legal');
    doc.setSubject('Service Terms and Execution Copy');
    doc.setKeywords(['contract', 'agreement', 'legal', 'signature', 'pdf']);
    doc.setCreator('Adobe Reader XI');

    const sections = [
      {
        heading: '1. Scope of Services',
        body: [
          'This Master Service Agreement ("Agreement") establishes the terms governing software',
          'consulting, technical architecture review, and ongoing platform operations delivered',
          'to the Client organization during the active contract period.',
          '',
          'All deliverables shall conform to documented acceptance criteria and be submitted as',
          'versioned PDF artifacts signed by authorized representatives of both parties.',
        ],
      },
      {
        heading: '2. Confidentiality & Data Security',
        body: [
          'Both parties agree to protect confidential technical documentation, source code,',
          'pricing schedules, and customer datasets with commercially reasonable safeguards.',
          '',
          'Upon expiration or termination, each party shall promptly return or securely destroy',
          'confidential records except where archival retention is mandated by law.',
        ],
      },
      {
        heading: '3. Execution & Signatures',
        body: [
          'Use the Fill & Sign pane inside Adobe Reader XI to place your drawn, typed, or',
          'uploaded signature, initials, and execution date directly on the signature lines below.',
          'When you click Save PDF, every annotation and signature is embedded into the real PDF.',
        ],
      },
    ];

    sections.forEach((sec, idx) => {
      const p = doc.addPage([612, 792]);
      drawHeaderFooter(p, font, bold, 'Master Service Agreement v3', idx + 1, 3);
      if (idx === 0) {
        p.drawText('MASTER SERVICE AGREEMENT', { x: 48, y: 706, size: 22, font: bold, color: rgb(0.1, 0.12, 0.16) });
        p.drawText('Effective Date: January 1, 2027   ·   Version 3.0', { x: 48, y: 684, size: 10, font: italic, color: rgb(0.4, 0.42, 0.48) });
      }
      const startY = idx === 0 ? 632 : 700;
      p.drawText(sec.heading, { x: 48, y: startY, size: 15, font: bold, color: rgb(0.75, 0.12, 0.1) });
      let y = startY - 30;
      sec.body.forEach((line) => {
        p.drawText(line, { x: 48, y, size: 11, font, color: rgb(0.2, 0.22, 0.26) });
        y -= 19;
      });

      if (idx === 2) {
        p.drawText('CLIENT AUTHORIZED SIGNATURE', { x: 48, y: 310, size: 9.5, font: bold, color: rgb(0.3, 0.32, 0.36) });
        p.drawLine({ start: { x: 48, y: 248 }, end: { x: 300, y: 248 }, thickness: 1, color: rgb(0.2, 0.22, 0.26) });
        p.drawText('Date:', { x: 350, y: 266, size: 9.5, font: bold, color: rgb(0.3, 0.32, 0.36) });
        p.drawLine({ start: { x: 350, y: 248 }, end: { x: 540, y: 248 }, thickness: 1, color: rgb(0.2, 0.22, 0.26) });

        p.drawText('PROVIDER AUTHORIZED SIGNATURE', { x: 48, y: 175, size: 9.5, font: bold, color: rgb(0.3, 0.32, 0.36) });
        p.drawLine({ start: { x: 48, y: 114 }, end: { x: 300, y: 114 }, thickness: 1, color: rgb(0.2, 0.22, 0.26) });
        p.drawText('Initials:', { x: 350, y: 132, size: 9.5, font: bold, color: rgb(0.3, 0.32, 0.36) });
        p.drawLine({ start: { x: 350, y: 114 }, end: { x: 460, y: 114 }, thickness: 1, color: rgb(0.2, 0.22, 0.26) });
      }
    });

    const bytes = await doc.save();
    return {
      fileName: 'Service_Agreement_v3.pdf',
      bytes,
      bookmarks: [
        { id: 'bm-1', title: '1. Scope of Services', page: 1, level: 0 },
        { id: 'bm-2', title: '2. Confidentiality & Security', page: 2, level: 0 },
        { id: 'bm-3', title: '3. Execution & Signatures', page: 3, level: 0 },
      ],
    };
  }

  // Default: 4-page Adobe Reader XI Quick Start Guide
  doc.setTitle('Adobe Reader XI — Quick Start Guide');
  doc.setAuthor('Adobe Systems Incorporated');
  doc.setSubject('PDF Viewing, Commenting, and Signing Reference');
  doc.setKeywords(['adobe', 'reader', 'xi', 'pdf', 'annotations', 'signatures', 'forms', 'guide']);
  doc.setCreator('Adobe Reader XI 11.0.23');

  // Page 1: Cover
  const p1 = doc.addPage([612, 792]);
  p1.drawRectangle({ x: 0, y: 500, width: 612, height: 292, color: rgb(0.76, 0.1, 0.08) });
  p1.drawRectangle({ x: 0, y: 492, width: 612, height: 8, color: rgb(0.52, 0.06, 0.05) });
  p1.drawText('ADOBE READER XI', { x: 54, y: 710, size: 13, font: bold, color: rgb(1, 0.88, 0.86) });
  p1.drawText('Quick Start Guide', { x: 54, y: 636, size: 40, font: bold, color: rgb(1, 1, 1) });
  p1.drawText('Version 11.0.23  ·  Real PDF Rendering, Annotation & Signing', { x: 54, y: 598, size: 14, font, color: rgb(1, 0.92, 0.91) });
  p1.drawText('Open, inspect, annotate, fill, digitally sign, search, and export genuine PDF documents.', {
    x: 54,
    y: 556,
    size: 11,
    font: italic,
    color: rgb(1, 0.88, 0.86),
  });

  p1.drawText('Key Capabilities Inside This Workspace', { x: 54, y: 432, size: 18, font: bold, color: rgb(0.14, 0.16, 0.2) });
  const features = [
    ['Real PDF.js Rendering Engine', 'Drop any real PDF from your computer or Finder to view crisp high-DPI pages with selectable text, outlines, and thumbnails.'],
    ['Full Review & Comment Suite', 'Highlight, underline, strikethrough, sticky notes, free text boxes, callouts, freehand ink, arrows, rectangles, ovals, and stamps.'],
    ['Fill & Sign with Saved Signatures', 'Draw, type, or upload your signature and initials. Place checkmarks, crosses, dots, text fields, and dynamic date stamps.'],
    ['Real PDF Export via pdf-lib', 'Save your changes directly back into genuine PDF bytes — annotations, rotations, deleted pages, and signatures preserved.'],
  ];
  let fy = 390;
  features.forEach(([title, desc]) => {
    p1.drawRectangle({ x: 54, y: fy - 18, width: 6, height: 34, color: rgb(0.82, 0.12, 0.1) });
    p1.drawText(title, { x: 72, y: fy + 2, size: 12, font: bold, color: rgb(0.12, 0.14, 0.18) });
    p1.drawText(desc, { x: 72, y: fy - 14, size: 9.2, font, color: rgb(0.32, 0.34, 0.38) });
    fy -= 58;
  });
  p1.drawLine({ start: { x: 54, y: 52 }, end: { x: 558, y: 52 }, thickness: 0.5, color: rgb(0.8, 0.82, 0.85) });
  p1.drawText('Page 1 of 4  ·  Adobe Reader XI 11.0.23', { x: 54, y: 32, size: 8.5, font, color: rgb(0.45, 0.47, 0.52) });

  // Page 2: Commenting & Review
  const p2 = doc.addPage([612, 792]);
  drawHeaderFooter(p2, font, bold, 'Adobe Reader XI — Quick Start Guide', 2, 4);
  p2.drawText('Commenting & Markup Tools', { x: 48, y: 706, size: 22, font: bold, color: rgb(0.12, 0.14, 0.18) });
  p2.drawText('Try highlighting this paragraph or adding a sticky note directly on the page.', {
    x: 48,
    y: 676,
    size: 11.5,
    font: italic,
    color: rgb(0.36, 0.38, 0.42),
  });
  p2.drawRectangle({ x: 48, y: 526, width: 516, height: 122, color: rgb(0.97, 0.97, 0.98), borderColor: rgb(0.82, 0.83, 0.86), borderWidth: 1 });
  p2.drawText('Available Review Annotations', { x: 64, y: 622, size: 12, font: bold, color: rgb(0.76, 0.1, 0.08) });
  const annList = [
    '• Sticky Note — Click anywhere to drop an expandable comment with reply threads.',
    '• Highlight, Underline, Strikethrough — Drag across any text or region in 8 colors.',
    '• Text Box & Callout — Place editable notes with custom font size and crisp borders.',
    '• Drawing Markups — Freehand pencil ink, eraser, line, arrow, rectangle, and oval.',
    '• Dynamic Stamps — APPROVED, REJECTED, DRAFT, CONFIDENTIAL, FINAL, REVIEWED.',
  ];
  let ay = 598;
  annList.forEach((l) => {
    p2.drawText(l, { x: 64, y: ay, size: 10, font, color: rgb(0.2, 0.22, 0.26) });
    ay -= 17;
  });

  p2.drawText('Sample Text for Search & Selection', { x: 48, y: 484, size: 14, font: bold, color: rgb(0.12, 0.14, 0.18) });
  const samplePara = [
    'Press Cmd+F (or Ctrl+F) to test full-document PDF text search. Type words such as',
    '"signature", "annotations", "export", or "Webintosh" to jump straight to matching',
    'text across every page with live highlighted hit markers and match counters.',
    '',
    'Switch between Select Tool (to copy real PDF text), Hand Tool (to smoothly pan',
    'zoomed pages), and Snapshot Tool (to drag a rectangle and export a crisp PNG crop).',
  ];
  let py = 456;
  samplePara.forEach((l) => {
    p2.drawText(l, { x: 48, y: py, size: 11, font, color: rgb(0.22, 0.24, 0.28) });
    py -= 18;
  });

  // Page 3: Fill & Sign
  const p3 = doc.addPage([612, 792]);
  drawHeaderFooter(p3, font, bold, 'Adobe Reader XI — Quick Start Guide', 3, 4);
  p3.drawText('Fill & Sign Practice Sheet', { x: 48, y: 706, size: 22, font: bold, color: rgb(0.12, 0.14, 0.18) });
  p3.drawText('Open the Fill & Sign pane on the right to complete this sample form.', { x: 48, y: 678, size: 11, font, color: rgb(0.35, 0.37, 0.42) });

  p3.drawText('Full Name:', { x: 48, y: 622, size: 10.5, font: bold, color: rgb(0.2, 0.22, 0.26) });
  p3.drawLine({ start: { x: 140, y: 618 }, end: { x: 540, y: 618 }, thickness: 1, color: rgb(0.55, 0.57, 0.62) });

  p3.drawText('Department:', { x: 48, y: 576, size: 10.5, font: bold, color: rgb(0.2, 0.22, 0.26) });
  p3.drawLine({ start: { x: 140, y: 572 }, end: { x: 540, y: 572 }, thickness: 1, color: rgb(0.55, 0.57, 0.62) });

  p3.drawText('Confirmation:', { x: 48, y: 526, size: 10.5, font: bold, color: rgb(0.2, 0.22, 0.26) });
  p3.drawRectangle({ x: 140, y: 522, width: 14, height: 14, borderColor: rgb(0.3, 0.32, 0.36), borderWidth: 1 });
  p3.drawText('I have reviewed the document annotations', { x: 162, y: 525, size: 10.5, font, color: rgb(0.22, 0.24, 0.28) });
  p3.drawRectangle({ x: 140, y: 494, width: 14, height: 14, borderColor: rgb(0.3, 0.32, 0.36), borderWidth: 1 });
  p3.drawText('Ready for final archival export', { x: 162, y: 497, size: 10.5, font, color: rgb(0.22, 0.24, 0.28) });

  p3.drawText('Signature:', { x: 48, y: 382, size: 10.5, font: bold, color: rgb(0.2, 0.22, 0.26) });
  p3.drawLine({ start: { x: 48, y: 320 }, end: { x: 320, y: 320 }, thickness: 1, color: rgb(0.25, 0.27, 0.32) });
  p3.drawText('Date:', { x: 360, y: 382, size: 10.5, font: bold, color: rgb(0.2, 0.22, 0.26) });
  p3.drawLine({ start: { x: 360, y: 320 }, end: { x: 540, y: 320 }, thickness: 1, color: rgb(0.25, 0.27, 0.32) });

  // Page 4: Shortcuts & Specs
  const p4 = doc.addPage([612, 792]);
  drawHeaderFooter(p4, font, bold, 'Adobe Reader XI — Quick Start Guide', 4, 4);
  p4.drawText('Keyboard Shortcuts & Reference', { x: 48, y: 706, size: 22, font: bold, color: rgb(0.12, 0.14, 0.18) });

  const shortcuts = [
    ['Cmd / Ctrl + O', 'Open a real PDF file from your computer'],
    ['Cmd / Ctrl + S', 'Save / Export annotated PDF with embedded changes'],
    ['Cmd / Ctrl + F', 'Open live full-text Find bar across all pages'],
    ['Cmd / Ctrl + D', 'Inspect Document Properties & Metadata'],
    ['Cmd / Ctrl + Z', 'Undo last annotation or edit (Shift+Z to Redo)'],
    ['Cmd / Ctrl + + / -', 'Zoom in and out across 25% to 400%'],
    ['Page Up / Page Down', 'Navigate between PDF pages quickly'],
    ['Read Out Loud', 'Use the Tools pane to hear real PDF text spoken aloud'],
  ];
  let sy = 656;
  shortcuts.forEach(([k, v], i) => {
    if (i % 2 === 0) {
      p4.drawRectangle({ x: 48, y: sy - 8, width: 516, height: 28, color: rgb(0.96, 0.97, 0.98) });
    }
    p4.drawText(k, { x: 60, y: sy + 2, size: 10.5, font: bold, color: rgb(0.76, 0.1, 0.08) });
    p4.drawText(v, { x: 224, y: sy + 2, size: 10.5, font, color: rgb(0.2, 0.22, 0.26) });
    sy -= 32;
  });

  const bytes = await doc.save();
  return {
    fileName: 'Adobe_Reader_XI_Quick_Start.pdf',
    bytes,
    bookmarks: [
      { id: 'bm-1', title: 'Cover & Overview', page: 1, level: 0 },
      { id: 'bm-2', title: 'Commenting & Markup', page: 2, level: 0 },
      { id: 'bm-3', title: 'Fill & Sign Practice Sheet', page: 3, level: 0 },
      { id: 'bm-4', title: 'Keyboard Shortcuts', page: 4, level: 0 },
    ],
  };
}

function wrapText(text: string, maxChars: number): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    if ((line + ' ' + w).trim().length > maxChars) {
      if (line) lines.push(line);
      line = w;
    } else {
      line = (line + ' ' + w).trim();
    }
  }
  if (line) lines.push(line);
  return lines;
}

/**
 * Exports a real valid PDF with all annotations, signatures, stamps, drawings,
 * page rotations, and deleted pages permanently burned in using pdf-lib.
 */
export async function exportAnnotatedPdfBytes(
  rawBytes: Uint8Array,
  annotations: PdfAnnotation[],
  pageRotations: Record<number, number>, // keyed by 1-indexed logical page
  deletedOriginalPages: number[] // 1-indexed original pages removed
): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.load(rawBytes, { ignoreEncryption: true });
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const bold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  // Remove deleted pages (descending index order)
  const delSorted = [...new Set(deletedOriginalPages)]
    .map((p) => p - 1)
    .filter((i) => i >= 0 && i < pdfDoc.getPageCount())
    .sort((a, b) => b - a);
  delSorted.forEach((idx) => pdfDoc.removePage(idx));

  const pages = pdfDoc.getPages();
  for (let i = 0; i < pages.length; i++) {
    const logicalPage = i + 1;
    const page = pages[i];
    const extraRot = ((pageRotations[logicalPage] || 0) % 360 + 360) % 360;
    if (extraRot !== 0) {
      const cur = page.getRotation().angle;
      page.setRotation(degrees((cur + extraRot) % 360));
    }
    const { width, height } = page.getSize();
    const pageAnns = annotations.filter((a) => a.page === logicalPage);

    for (const ann of pageAnns) {
      const col = hexToRgbNorm(ann.color || '#facc15');
      const px = ann.x * width;
      const py = height - (ann.y + ann.h) * height;
      const pw = Math.max(1, ann.w * width);
      const ph = Math.max(1, ann.h * height);

      if (ann.type === 'highlight') {
        page.drawRectangle({
          x: px,
          y: py,
          width: pw,
          height: ph,
          color: rgb(col.r, col.g, col.b),
          opacity: ann.opacity ?? 0.35,
        });
      } else if (ann.type === 'underline') {
        const ly = height - (ann.y + ann.h) * height;
        page.drawLine({
          start: { x: px, y: ly },
          end: { x: px + pw, y: ly },
          thickness: Math.max(1.5, ann.strokeWidth || 2),
          color: rgb(col.r, col.g, col.b),
        });
      } else if (ann.type === 'strikethrough') {
        const ly = height - (ann.y + ann.h / 2) * height;
        page.drawLine({
          start: { x: px, y: ly },
          end: { x: px + pw, y: ly },
          thickness: Math.max(1.5, ann.strokeWidth || 2),
          color: rgb(col.r, col.g, col.b),
        });
      } else if (ann.type === 'rect') {
        page.drawRectangle({
          x: px,
          y: py,
          width: pw,
          height: ph,
          borderColor: rgb(col.r, col.g, col.b),
          borderWidth: Math.max(1.5, ann.strokeWidth || 2),
        });
      } else if (ann.type === 'oval') {
        page.drawEllipse({
          x: px + pw / 2,
          y: py + ph / 2,
          xScale: pw / 2,
          yScale: ph / 2,
          borderColor: rgb(col.r, col.g, col.b),
          borderWidth: Math.max(1.5, ann.strokeWidth || 2),
        });
      } else if (ann.type === 'line' || ann.type === 'arrow') {
        const sx = ann.x * width;
        const sy = height - ann.y * height;
        const ex = (ann.x2 ?? ann.x + ann.w) * width;
        const ey = height - (ann.y2 ?? ann.y + ann.h) * height;
        const th = Math.max(1.5, ann.strokeWidth || 2);
        page.drawLine({ start: { x: sx, y: sy }, end: { x: ex, y: ey }, thickness: th, color: rgb(col.r, col.g, col.b) });
        if (ann.type === 'arrow') {
          const angle = Math.atan2(ey - sy, ex - sx);
          const headLen = 10 + th * 1.5;
          page.drawLine({
            start: { x: ex, y: ey },
            end: { x: ex - headLen * Math.cos(angle - Math.PI / 6), y: ey - headLen * Math.sin(angle - Math.PI / 6) },
            thickness: th,
            color: rgb(col.r, col.g, col.b),
          });
          page.drawLine({
            start: { x: ex, y: ey },
            end: { x: ex - headLen * Math.cos(angle + Math.PI / 6), y: ey - headLen * Math.sin(angle + Math.PI / 6) },
            thickness: th,
            color: rgb(col.r, col.g, col.b),
          });
        }
      } else if (ann.type === 'ink' && ann.points && ann.points.length > 1) {
        const th = Math.max(1.5, ann.strokeWidth || 2.5);
        for (let k = 1; k < ann.points.length; k++) {
          const a = ann.points[k - 1];
          const b = ann.points[k];
          page.drawLine({
            start: { x: a.x * width, y: height - a.y * height },
            end: { x: b.x * width, y: height - b.y * height },
            thickness: th,
            color: rgb(col.r, col.g, col.b),
          });
        }
      } else if (ann.type === 'sticky') {
        const nx = ann.x * width;
        const ny = height - ann.y * height;
        page.drawRectangle({
          x: nx - 10,
          y: ny - 10,
          width: 20,
          height: 20,
          color: rgb(0.99, 0.88, 0.28),
          borderColor: rgb(0.75, 0.52, 0.05),
          borderWidth: 1,
        });
        if (ann.text) {
          const safe = ann.text.replace(/[^\x20-\x7E]/g, ' ');
          const lines = wrapText(safe, 26).slice(0, 4);
          page.drawRectangle({
            x: nx + 14,
            y: ny - (lines.length * 11 + 10),
            width: 140,
            height: lines.length * 11 + 12,
            color: rgb(1, 0.97, 0.78),
            borderColor: rgb(0.85, 0.65, 0.1),
            borderWidth: 0.75,
          });
          lines.forEach((ln, li) => {
            page.drawText(ln, { x: nx + 19, y: ny - 10 - li * 11, size: 7.5, font, color: rgb(0.2, 0.2, 0.2) });
          });
        }
      } else if (ann.type === 'freetext' || ann.type === 'callout' || ann.type === 'date') {
        const fs = ann.fontSize || 12;
        const text = (ann.text || '').replace(/[^\x20-\x7E]/g, ' ');
        if (ann.type === 'callout') {
          page.drawRectangle({
            x: px,
            y: py,
            width: Math.max(90, pw),
            height: Math.max(24, ph),
            color: rgb(1, 0.99, 0.92),
            borderColor: rgb(col.r, col.g, col.b),
            borderWidth: 1.2,
          });
        }
        const lines = text.split('\n');
        lines.forEach((ln, li) => {
          page.drawText(ln, {
            x: px + (ann.type === 'callout' ? 6 : 2),
            y: height - ann.y * height - fs - li * (fs * 1.25),
            size: fs,
            font: ann.type === 'date' ? bold : font,
            color: rgb(col.r, col.g, col.b),
          });
        });
      } else if (ann.type === 'stamp' && ann.stampLabel) {
        const preset = STAMP_PRESETS.find((s) => s.label === ann.stampLabel) || STAMP_PRESETS[0];
        const sc = hexToRgbNorm(preset.border);
        const sw = Math.max(96, pw);
        const sh = Math.max(30, ph);
        page.drawRectangle({
          x: px,
          y: py,
          width: sw,
          height: sh,
          borderColor: rgb(sc.r, sc.g, sc.b),
          borderWidth: 2.2,
          color: rgb(1, 1, 1),
          opacity: 0.78,
        });
        page.drawText(preset.label, {
          x: px + 10,
          y: py + sh / 2 - 4.5,
          size: Math.min(13, Math.max(9, sh * 0.36)),
          font: bold,
          color: rgb(sc.r, sc.g, sc.b),
        });
      } else if (ann.type === 'check') {
        const cx = ann.x * width;
        const cy = height - ann.y * height;
        page.drawLine({ start: { x: cx - 5, y: cy }, end: { x: cx - 1, y: cy - 5 }, thickness: 2, color: rgb(col.r, col.g, col.b) });
        page.drawLine({ start: { x: cx - 1, y: cy - 5 }, end: { x: cx + 7, y: cy + 6 }, thickness: 2, color: rgb(col.r, col.g, col.b) });
      } else if (ann.type === 'cross') {
        const cx = ann.x * width;
        const cy = height - ann.y * height;
        page.drawLine({ start: { x: cx - 5, y: cy - 5 }, end: { x: cx + 5, y: cy + 5 }, thickness: 2, color: rgb(col.r, col.g, col.b) });
        page.drawLine({ start: { x: cx - 5, y: cy + 5 }, end: { x: cx + 5, y: cy - 5 }, thickness: 2, color: rgb(col.r, col.g, col.b) });
      } else if (ann.type === 'dot') {
        const cx = ann.x * width;
        const cy = height - ann.y * height;
        page.drawEllipse({ x: cx, y: cy, xScale: 5, yScale: 5, color: rgb(col.r, col.g, col.b) });
      } else if ((ann.type === 'signature' || ann.type === 'initials') && ann.imageDataUrl) {
        try {
          const imgBytes = dataUrlToUint8(ann.imageDataUrl);
          const embedded = ann.imageDataUrl.includes('image/jpeg')
            ? await pdfDoc.embedJpg(imgBytes)
            : await pdfDoc.embedPng(imgBytes);
          page.drawImage(embedded, { x: px, y: py, width: pw, height: ph });
        } catch {
          // ignore malformed image bytes
        }
      }
    }
  }

  return pdfDoc.save();
}
