/**
 * 100% Client-Side PDF, DOCX, and image pre-processor (ported from Lapang).
 * Extracts text locally so large binary PDFs/DOCX files don't stall or time out server routes.
 */

export const MAX_DOC_BYTES = 10 * 1024 * 1024;
export const BRIEF_MAX_CHARS = 12_000;
const MAX_PDF_PAGES = 50;
const MAX_DOCX_XML_CHARS = 5 * 1024 * 1024;
const MAX_IMAGE_WIDTH = 1600;
const COMPRESS_THRESHOLD_BYTES = 600 * 1024;

export interface ExtractedDocResult {
  text: string;
  pageCount: number;
  looksScanned: boolean;
}

export interface ExtractedBriefFile {
  extractedText?: string;
  fileBase64?: string;
  mimeType?: string;
  fileName: string;
  pageCount?: number;
}

export function normalizeExtractedText(raw: string): string {
  return raw
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export async function extractPdfTextClient(file: File): Promise<ExtractedDocResult> {
  if (file.size > MAX_DOC_BYTES) {
    throw new Error("PDF exceeds the 10 MB limit. Trim or compress it first.");
  }

  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";

  const buf = await file.arrayBuffer();
  const doc = await pdfjs.getDocument({ data: new Uint8Array(buf) }).promise;

  const pageTexts: string[] = [];
  let totalChars = 0;
  const pagesToRead = Math.min(doc.numPages, MAX_PDF_PAGES);

  for (let p = 1; p <= pagesToRead; p++) {
    const page = await doc.getPage(p);
    const content = await page.getTextContent();

    const rows = new Map<number, Array<{ x: number; str: string }>>();
    for (const item of content.items) {
      if (!("str" in item) || !item.str.trim()) continue;
      const tx = Array.isArray(item.transform) ? item.transform[4] : 0;
      const ty = Array.isArray(item.transform)
        ? Math.round(item.transform[5] / 4) * 4
        : 0;
      const list = rows.get(ty) ?? [];
      list.push({ x: tx, str: item.str });
      rows.set(ty, list);
    }

    const sortedYs = [...rows.keys()].sort((a, b) => b - a);
    const lines = sortedYs.map((y) => {
      const cells = (rows.get(y) ?? []).sort((a, b) => a.x - b.x);
      return cells.map((c) => c.str).join("  ");
    });

    const pageStr = lines.join("\n").trim();
    totalChars += pageStr.length;
    if (pageStr) pageTexts.push(pageStr);
  }

  const fullText = normalizeExtractedText(pageTexts.join("\n\n"));
  const looksScanned = doc.numPages > 0 && totalChars < 40;

  return {
    text: fullText,
    pageCount: doc.numPages,
    looksScanned,
  };
}

export async function extractDocxTextClient(file: File): Promise<ExtractedDocResult> {
  if (file.size > MAX_DOC_BYTES) {
    throw new Error("DOCX exceeds the 10 MB limit. Trim or compress it first.");
  }

  const JSZip = (await import("jszip")).default;
  const zip = await JSZip.loadAsync(await file.arrayBuffer());
  const docXmlFile = zip.file("word/document.xml");
  if (!docXmlFile) {
    throw new Error("Invalid .docx file (missing word/document.xml).");
  }

  const xml = await docXmlFile.async("string");
  if (xml.length > MAX_DOCX_XML_CHARS) {
    throw new Error("DOCX document content is too large to process safely.");
  }

  const withBreaks = xml
    .replace(/<\/w:tc>/g, " | ")
    .replace(/<\/w:tr>/g, "\n")
    .replace(/<\/w:p>/g, "\n")
    .replace(/<w:tab\/>/g, "\t");

  const plain = withBreaks
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");

  const normalized = normalizeExtractedText(plain);
  return {
    text: normalized,
    pageCount: 1,
    looksScanned: normalized.length < 20,
  };
}

async function fileToBase64Raw(file: File): Promise<string> {
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

export async function compressImageToBase64(
  file: File
): Promise<{ fileBase64: string; mimeType: string }> {
  const fallbackMime = file.type || "image/png";
  if (file.size <= COMPRESS_THRESHOLD_BYTES || typeof document === "undefined") {
    return {
      fileBase64: await fileToBase64Raw(file),
      mimeType: fallbackMime,
    };
  }

  try {
    const objectUrl = URL.createObjectURL(file);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error("Image load failed"));
        el.src = objectUrl;
      });
      const scale = img.width > MAX_IMAGE_WIDTH ? MAX_IMAGE_WIDTH / img.width : 1;
      const width = Math.max(1, Math.round(img.width * scale));
      const height = Math.max(1, Math.round(img.height * scale));
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        return { fileBase64: await fileToBase64Raw(file), mimeType: fallbackMime };
      }
      ctx.drawImage(img, 0, 0, width, height);
      const dataUrl = canvas.toDataURL("image/jpeg", 0.82);
      const base64 = dataUrl.includes(",") ? dataUrl.split(",")[1] : dataUrl;
      return { fileBase64: base64, mimeType: "image/jpeg" };
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  } catch {
    return {
      fileBase64: await fileToBase64Raw(file),
      mimeType: fallbackMime,
    };
  }
}

export async function extractBriefFileClient(file: File): Promise<ExtractedBriefFile> {
  const lower = file.name.toLowerCase();

  if (lower.endsWith(".pdf") || file.type === "application/pdf") {
    try {
      const res = await extractPdfTextClient(file);
      if (!res.looksScanned && res.text.length >= 40) {
        return {
          extractedText: res.text.slice(0, BRIEF_MAX_CHARS),
          fileName: file.name,
          pageCount: res.pageCount,
        };
      }
    } catch {
      // fall through to binary fallback for scanned/encrypted PDFs
    }
    return {
      fileBase64: await fileToBase64Raw(file),
      mimeType: "application/pdf",
      fileName: file.name,
    };
  }

  if (
    lower.endsWith(".docx") ||
    file.type === "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
  ) {
    const res = await extractDocxTextClient(file);
    return {
      extractedText: res.text.slice(0, BRIEF_MAX_CHARS),
      fileName: file.name,
      pageCount: res.pageCount,
    };
  }

  if (
    lower.endsWith(".txt") ||
    lower.endsWith(".md") ||
    file.type.startsWith("text/")
  ) {
    const text = normalizeExtractedText(await file.text()).slice(0, BRIEF_MAX_CHARS);
    return {
      extractedText: text,
      fileName: file.name,
    };
  }

  if (file.type.startsWith("image/")) {
    const { fileBase64, mimeType } = await compressImageToBase64(file);
    return {
      fileBase64,
      mimeType,
      fileName: file.name,
    };
  }

  return {
    fileBase64: await fileToBase64Raw(file),
    mimeType: file.type || "application/octet-stream",
    fileName: file.name,
  };
}
