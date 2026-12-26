import { inflateRawSync } from "node:zlib";

export type ReportSourceType = "google-docs" | "word-online" | "github" | "upload";

export interface FetchedReport {
  sourceType: ReportSourceType;
  sourceUrl?: string;
  text: string;
  wordCount: number;
  charCount: number;
  fetchedAt: string;
}

export class ReportFetchError extends Error {
  statusCode: number;

  constructor(message: string, statusCode = 422) {
    super(message);
    this.name = "ReportFetchError";
    this.statusCode = statusCode;
  }
}

const MAX_REPORT_BYTES = 15 * 1024 * 1024;
const MAX_REPORT_CHARS = 30_000;
const FETCH_TIMEOUT_MS = 15_000;

function decodeXmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, dec) => {
      const code = Number(dec);
      return Number.isFinite(code) ? String.fromCodePoint(code) : "";
    })
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : "";
    });
}

/**
 * Extracts readable plain text from a `.docx` ZIP buffer by reading `word/document.xml`.
 */
export function extractDocxTextFromBuffer(buffer: Buffer): string {
  if (!Buffer.isBuffer(buffer) || buffer.length < 22) {
    throw new ReportFetchError("Invalid .docx file (file too small).");
  }
  if (buffer[0] !== 0x50 || buffer[1] !== 0x4b) {
    throw new ReportFetchError("Invalid .docx file (missing ZIP signature).");
  }

  // Locate End of Central Directory (0x06054b50)
  const minOffset = Math.max(0, buffer.length - 65_558);
  let eocdOffset = -1;
  for (let i = buffer.length - 22; i >= minOffset; i -= 1) {
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new ReportFetchError("Invalid .docx archive (central directory not found).");
  }

  const totalEntries = buffer.readUInt16LE(eocdOffset + 10);
  const centralDirOffset = buffer.readUInt32LE(eocdOffset + 16);
  if (centralDirOffset >= buffer.length) {
    throw new ReportFetchError("Invalid .docx archive (corrupt central directory offset).");
  }

  let cursor = centralDirOffset;
  let documentXml: string | null = null;

  for (let idx = 0; idx < totalEntries && cursor + 46 <= buffer.length; idx += 1) {
    if (buffer.readUInt32LE(cursor) !== 0x02014b50) {
      break;
    }
    const compressionMethod = buffer.readUInt16LE(cursor + 10);
    const compressedSize = buffer.readUInt32LE(cursor + 20);
    const fileNameLen = buffer.readUInt16LE(cursor + 28);
    const extraLen = buffer.readUInt16LE(cursor + 30);
    const commentLen = buffer.readUInt16LE(cursor + 32);
    const localHeaderOffset = buffer.readUInt32LE(cursor + 42);

    const fileNameStart = cursor + 46;
    const fileName = buffer.toString("utf8", fileNameStart, fileNameStart + fileNameLen);
    cursor = fileNameStart + fileNameLen + extraLen + commentLen;

    if (fileName === "word/document.xml") {
      if (
        localHeaderOffset + 30 > buffer.length ||
        buffer.readUInt32LE(localHeaderOffset) !== 0x04034b50
      ) {
        throw new ReportFetchError("Corrupt word/document.xml entry in .docx file.");
      }
      const localNameLen = buffer.readUInt16LE(localHeaderOffset + 26);
      const localExtraLen = buffer.readUInt16LE(localHeaderOffset + 28);
      const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
      const dataEnd = dataStart + compressedSize;
      if (dataEnd > buffer.length) {
        throw new ReportFetchError("Truncated word/document.xml payload in .docx file.");
      }

      const slice = buffer.subarray(dataStart, dataEnd);
      if (compressionMethod === 0) {
        if (slice.length > 20 * 1024 * 1024) {
          throw new ReportFetchError("The .docx XML payload exceeds the 20 MB safety limit.");
        }
        documentXml = slice.toString("utf8");
      } else if (compressionMethod === 8) {
        try {
          documentXml = inflateRawSync(slice, {
            maxOutputLength: 20 * 1024 * 1024,
          }).toString("utf8");
        } catch {
          throw new ReportFetchError("The .docx XML payload is corrupt or exceeds the 20 MB safety limit.");
        }
      } else {
        throw new ReportFetchError(
          `Unsupported .docx compression method (${compressionMethod}).`
        );
      }
      break;
    }
  }

  if (documentXml === null) {
    throw new ReportFetchError("Could not find word/document.xml inside the .docx file.");
  }

  const withBreaks = documentXml
    .replace(/<\/w:p>/gi, "\n")
    .replace(/<w:(?:br|cr)\b[^>]*\/?>/gi, "\n")
    .replace(/<w:tab\b[^>]*\/?>/gi, "\t")
    .replace(/<[^>]+>/g, "");

  const decoded = decodeXmlEntities(withBreaks)
    .replace(/\r\n/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  if (!decoded) {
    throw new ReportFetchError("The .docx document appears to be empty.");
  }
  return decoded;
}

export interface ClassifiedPublicUrl {
  sourceType: Exclude<ReportSourceType, "upload">;
  candidateUrls: string[];
}

/**
 * Validates and rewrites a public Google Docs, Microsoft OneDrive/SharePoint, or GitHub URL
 * into direct-download/raw-text URLs. Rejects non-HTTPS or non-allowlisted hosts (SSRF guard).
 */
export function classifyAndRewritePublicUrl(rawUrl: string): ClassifiedPublicUrl {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new ReportFetchError("Please enter a valid https:// URL.");
  }

  if (parsed.protocol !== "https:") {
    throw new ReportFetchError("Only https:// links are supported.");
  }

  const host = parsed.hostname.toLowerCase();

  // 1. Google Docs
  if (host === "docs.google.com") {
    const match = /\/document\/d\/([a-zA-Z0-9_-]+)/.exec(parsed.pathname);
    if (!match) {
      throw new ReportFetchError(
        "Unrecognized Google Docs URL. Paste the link from Share -> Copy link (https://docs.google.com/document/d/...)."
      );
    }
    return {
      sourceType: "google-docs",
      candidateUrls: [
        `https://docs.google.com/document/d/${match[1]}/export?format=txt`,
      ],
    };
  }

  // 2. Microsoft Word Online / OneDrive / SharePoint
  if (
    host === "1drv.ms" ||
    host === "onedrive.live.com" ||
    host.endsWith(".onedrive.live.com")
  ) {
    const shareToken = Buffer.from(parsed.toString(), "utf8").toString("base64url");
    const downloadUrl = new URL(parsed.toString());
    downloadUrl.searchParams.set("download", "1");
    return {
      sourceType: "word-online",
      candidateUrls: [
        `https://api.onedrive.com/v1.0/shares/u!${shareToken}/root/content`,
        downloadUrl.toString(),
      ],
    };
  }

  if (host.endsWith(".sharepoint.com")) {
    const downloadUrl = new URL(parsed.toString());
    downloadUrl.searchParams.set("download", "1");
    const candidateUrls: string[] = [];

    const shareMatch =
      /^\/:[a-z]:\/[a-z]\/((?:personal|sites|teams)\/[^/]+)\/([A-Za-z0-9_-]+)\/?$/i.exec(
        parsed.pathname
      ) ??
      /^\/:[a-z]:\/[a-z]\/(.+)\/([A-Za-z0-9_-]+)\/?$/i.exec(parsed.pathname);

    if (shareMatch) {
      const [, sitePath, shareToken] = shareMatch;
      candidateUrls.push(
        `https://${parsed.host}/${sitePath}/_layouts/15/download.aspx?share=${encodeURIComponent(
          shareToken
        )}`
      );
    }
    candidateUrls.push(downloadUrl.toString());

    return {
      sourceType: "word-online",
      candidateUrls,
    };
  }

  // 3. GitHub
  if (host === "raw.githubusercontent.com") {
    return {
      sourceType: "github",
      candidateUrls: [parsed.toString()],
    };
  }

  if (host === "github.com" || host === "www.github.com") {
    const blobMatch = /^\/([^/]+)\/([^/]+)\/blob\/([^/]+)\/(.+)$/.exec(parsed.pathname);
    if (blobMatch) {
      const [, owner, repo, branch, filePath] = blobMatch;
      return {
        sourceType: "github",
        candidateUrls: [
          `https://raw.githubusercontent.com/${owner}/${repo}/${branch}/${filePath}`,
        ],
      };
    }

    const repoMatch = /^\/([^/]+)\/([^/]+?)(?:\.git)?\/?$/.exec(parsed.pathname);
    if (repoMatch) {
      const [, owner, repo] = repoMatch;
      return {
        sourceType: "github",
        candidateUrls: [
          `https://raw.githubusercontent.com/${owner}/${repo}/HEAD/README.md`,
          `https://raw.githubusercontent.com/${owner}/${repo}/main/README.md`,
          `https://raw.githubusercontent.com/${owner}/${repo}/master/README.md`,
        ],
      };
    }

    throw new ReportFetchError(
      "Paste a public GitHub repository URL or a direct file URL (github.com/owner/repo/blob/...)."
    );
  }

  throw new ReportFetchError(
    "Unsupported link. Paste a public Google Docs, Microsoft Word/OneDrive, or GitHub URL (or upload a .docx/.txt draft)."
  );
}

function isLoginOrHtmlResponse(contentType: string, finalUrl: string, textSample: string): boolean {
  const lowerType = contentType.toLowerCase();
  const lowerUrl = finalUrl.toLowerCase();
  const trimmed = textSample.trimStart().toLowerCase();

  if (
    lowerUrl.includes("accounts.google.com") ||
    lowerUrl.includes("login.microsoftonline.com") ||
    lowerUrl.includes("login.live.com")
  ) {
    return true;
  }

  if (
    lowerType.includes("text/html") ||
    trimmed.startsWith("<!doctype html") ||
    trimmed.startsWith("<html")
  ) {
    return true;
  }

  return false;
}

function buildPrivateError(sourceType: ClassifiedPublicUrl["sourceType"]): ReportFetchError {
  if (sourceType === "google-docs") {
    return new ReportFetchError(
      "This Google Doc appears to be private. In Google Docs, click Share -> General access -> 'Anyone with the link' (Viewer), then scan again."
    );
  }
  if (sourceType === "word-online") {
    return new ReportFetchError(
      "Microsoft requires sign-in to access this link. Set link sharing to 'Anyone with the link can view', use a public Google Doc link, or upload the .docx file."
    );
  }
  return new ReportFetchError(
    "Could not read this GitHub link. Make sure the repository is public and points to a valid file or README."
  );
}

function finalizeFetchedReport(
  sourceType: ReportSourceType,
  rawText: string,
  sourceUrl?: string
): FetchedReport {
  const cleaned = rawText.replace(/\r\n/g, "\n").trim();
  if (!cleaned) {
    throw new ReportFetchError("The linked report is empty.");
  }
  const text =
    cleaned.length > MAX_REPORT_CHARS ? cleaned.slice(0, MAX_REPORT_CHARS) : cleaned;
  const wordCount = cleaned.split(/\s+/).filter(Boolean).length;
  return {
    sourceType,
    sourceUrl,
    text,
    wordCount,
    charCount: cleaned.length,
    fetchedAt: new Date().toISOString(),
  };
}

export async function fetchPublicReport(
  rawUrl: string,
  fetchImpl: typeof fetch = fetch
): Promise<FetchedReport> {
  const { sourceType, candidateUrls } = classifyAndRewritePublicUrl(rawUrl);

  let lastError: ReportFetchError | null = null;

  for (const candidateUrl of candidateUrls) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

    try {
      const response = await fetchImpl(candidateUrl, {
        method: "GET",
        redirect: "follow",
        signal: controller.signal,
        headers: {
          "User-Agent": "Mozilla/5.0 (compatible; Synqronize/1.0)",
          Accept: "text/plain, text/markdown, application/vnd.openxmlformats-officedocument.wordprocessingml.document, */*",
        },
      });

      if (!response.ok) {
        if (response.status === 401 || response.status === 403) {
          lastError = buildPrivateError(sourceType);
          continue;
        }
        lastError = new ReportFetchError(
          `Could not fetch report (HTTP ${response.status}).`
        );
        continue;
      }

      const contentType = response.headers.get("content-type") ?? "";
      const arrayBuf = await response.arrayBuffer();
      if (arrayBuf.byteLength > MAX_REPORT_BYTES) {
        throw new ReportFetchError("Report exceeds the 15 MB fetch limit.");
      }

      const buf = Buffer.from(arrayBuf);
      const isZip =
        buf.length >= 4 &&
        buf[0] === 0x50 &&
        buf[1] === 0x4b &&
        buf[2] === 0x03 &&
        buf[3] === 0x04;

      if (isZip || contentType.toLowerCase().includes("wordprocessingml")) {
        const text = extractDocxTextFromBuffer(buf);
        return finalizeFetchedReport(sourceType, text, rawUrl);
      }

      const textSample = buf.toString("utf8");
      if (isLoginOrHtmlResponse(contentType, response.url || candidateUrl, textSample)) {
        lastError = buildPrivateError(sourceType);
        continue;
      }

      return finalizeFetchedReport(sourceType, textSample, rawUrl);
    } catch (err) {
      if (err instanceof ReportFetchError) {
        throw err;
      }
      if (err instanceof Error && err.name === "AbortError") {
        lastError = new ReportFetchError("Timed out while fetching the public report link.");
      } else {
        lastError = new ReportFetchError(
          err instanceof Error ? err.message : "Failed to fetch public report link."
        );
      }
    } finally {
      clearTimeout(timer);
    }
  }

  throw lastError ?? buildPrivateError(sourceType);
}

export function extractUploadedReport(input: {
  fileBase64?: string;
  fileName?: string;
  reportText?: string;
}): FetchedReport {
  if (input.reportText && input.reportText.trim()) {
    return finalizeFetchedReport("upload", input.reportText);
  }
  if (!input.fileBase64) {
    throw new ReportFetchError("Provide a public report URL, file upload, or pasted draft.", 400);
  }

  const rawBase64 = input.fileBase64.includes(",")
    ? input.fileBase64.slice(input.fileBase64.indexOf(",") + 1)
    : input.fileBase64;
  const buf = Buffer.from(rawBase64, "base64");
  if (buf.byteLength > MAX_REPORT_BYTES) {
    throw new ReportFetchError("Uploaded draft exceeds the 15 MB limit.");
  }

  const lowerName = (input.fileName ?? "").toLowerCase();
  const isZip =
    buf.length >= 4 &&
    buf[0] === 0x50 &&
    buf[1] === 0x4b &&
    buf[2] === 0x03 &&
    buf[3] === 0x04;

  if (lowerName.endsWith(".docx") || isZip) {
    const text = extractDocxTextFromBuffer(buf);
    return finalizeFetchedReport("upload", text);
  }

  return finalizeFetchedReport("upload", buf.toString("utf8"));
}
