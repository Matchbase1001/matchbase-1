import "server-only";
import { mkdirSync, readFileSync, unlinkSync, writeFileSync, existsSync } from "node:fs";
import path from "node:path";
import { env } from "@/config/env";
import { MAX_PHOTO_BYTES } from "@/lib/profile-photo";
import { dataMode } from "@/server/db/mode";
import { newId } from "@/server/util/ids";

/** Under the host's 4.5 MB request limit, with room for the rest of the form. */
export const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;
export { MAX_PHOTO_BYTES };

const ALLOWED = {
  "application/pdf": { ext: "pdf", magic: [0x25, 0x50, 0x44, 0x46] }, // %PDF
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": { ext: "docx", magic: [0x50, 0x4b, 0x03, 0x04] }, // zip
} as const;

export class UploadError extends Error {}

function root() {
  return path.join(env.DEMO_DATA_DIR ?? path.join(process.cwd(), ".data"), "uploads");
}

/**
 * Private document storage. In demo mode files live on local disk outside the
 * public directory; in Supabase mode this maps to a private Storage bucket.
 * Files are only served through access-checked routes, never by public URL.
 */
export async function storeDocument(file: File, scope: { orgId: string }): Promise<{ storageKey: string; mimeType: string; sizeBytes: number; fileName: string }> {
  if (file.size === 0) throw new UploadError("The uploaded file is empty.");
  if (file.size > MAX_UPLOAD_BYTES) throw new UploadError("Files must be 4 MB or smaller.");
  const spec = ALLOWED[file.type as keyof typeof ALLOWED];
  if (!spec) throw new UploadError("Upload a PDF or DOCX file.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!spec.magic.every((b, i) => bytes[i] === b)) throw new UploadError("The file content doesn't match its type.");
  const storageKey = `${scope.orgId}/${newId("doc")}.${spec.ext}`;
  const fileName = file.name.replace(/[^\w.\- ()]/g, "_").slice(0, 120) || `document.${spec.ext}`;
  await keepFile(storageKey, file.type, bytes);
  return { storageKey, mimeType: file.type, sizeBytes: file.size, fileName };
}

type PhotoMime = "image/jpeg" | "image/png" | "image/webp";
type PhotoExt = "jpg" | "png" | "webp";

const HEIF_MAJOR = new Set(["heic", "heix", "hevc", "hevx", "mif1", "msf1"]);
const NOT_AN_IMAGE = "That file isn't an image. Choose a photo from your computer.";
const UNREADABLE = "That photo couldn't be read. Try a different image.";
/** `candidate_photos.size_bytes` accepts at most 2 MB. Larger uploads are stored as a smaller JPEG. */
const PHOTO_ROW_MAX_BYTES = 2_097_152;

function isJpeg(b: Uint8Array): boolean {
  return b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
}

function isPng(b: Uint8Array): boolean {
  return b.length >= 8 && [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((x, i) => b[i] === x);
}

function isWebp(b: Uint8Array): boolean {
  return b.length >= 12 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50;
}

function isGif(b: Uint8Array): boolean {
  return b.length >= 6 && b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38 && (b[4] === 0x37 || b[4] === 0x39) && b[5] === 0x61;
}

function isTiff(b: Uint8Array): boolean {
  return b.length >= 4 && ((b[0] === 0x49 && b[1] === 0x49 && b[2] === 0x2a && b[3] === 0x00) || (b[0] === 0x4d && b[1] === 0x4d && b[2] === 0x00 && b[3] === 0x2a));
}

function isBmp(b: Uint8Array): boolean {
  return b.length >= 2 && b[0] === 0x42 && b[1] === 0x4d;
}

function ascii(bytes: Uint8Array, start: number, length: number): string {
  let out = "";
  for (let i = 0; i < length; i++) out += String.fromCharCode(bytes[start + i] ?? 0);
  return out;
}

function readU32BE(bytes: Uint8Array, offset: number): number {
  return bytes[offset] * 0x1000000 + bytes[offset + 1] * 0x10000 + bytes[offset + 2] * 0x100 + bytes[offset + 3];
}

function readU32LE(bytes: Uint8Array, offset: number): number {
  return bytes[offset] + bytes[offset + 1] * 0x100 + bytes[offset + 2] * 0x10000 + bytes[offset + 3] * 0x1000000;
}

function readI32LE(bytes: Uint8Array, offset: number): number {
  const value = readU32LE(bytes, offset);
  return value > 0x7fffffff ? value - 0x100000000 : value;
}

/** Brands inside the leading `ftyp` box, or null when this isn't an ISO BMFF image. */
function ftypBrands(bytes: Uint8Array): string[] | null {
  if (bytes.length < 12 || ascii(bytes, 4, 4) !== "ftyp") return null;
  const declared = readU32BE(bytes, 0);
  const end = Math.min(bytes.length, declared >= 16 ? declared : 32, 64);
  const brands = [ascii(bytes, 8, 4)];
  for (let i = 16; i + 4 <= end && brands.length < 8; i += 4) brands.push(ascii(bytes, i, 4));
  return brands;
}

function isAvif(bytes: Uint8Array): boolean {
  return !!ftypBrands(bytes)?.some((brand) => brand === "avif" || brand === "avis");
}

/** HEIC/HEIF stills. AVIF uses the same container and is handled separately. */
function isHeif(bytes: Uint8Array): boolean {
  const brands = ftypBrands(bytes);
  if (!brands || brands.some((brand) => brand === "avif" || brand === "avis")) return false;
  return HEIF_MAJOR.has(brands[0]);
}

function looksLikeImage(file: File): boolean {
  if (file.type.startsWith("image/")) return true;
  return /\.(jpe?g|jpe|jfif|png|webp|gif|bmp|dib|tif|tiff|avif|heic|heif|ico)$/i.test(file.name);
}

function savePhoto(ownerId: string, ext: PhotoExt, bytes: Uint8Array): { storageKey: string; mimeType: PhotoMime; sizeBytes: number } {
  const mimeType: PhotoMime = ext === "jpg" ? "image/jpeg" : ext === "png" ? "image/png" : "image/webp";
  const storageKey = `${ownerId}/${newId("photo")}.${ext}`;
  if (dataMode() !== "supabase") writeLocalFile(storageKey, bytes);
  return { storageKey, mimeType, sizeBytes: bytes.byteLength };
}

async function heifToJpeg(bytes: Uint8Array): Promise<Buffer> {
  const { default: convert } = await import("heic-convert");
  const output = await convert({ buffer: Buffer.from(bytes), format: "JPEG", quality: 0.9 });
  return Buffer.from(output);
}

/** Uncompressed 24/32-bit BMP, which is what Windows Paint and most desktops write. */
function decodeBmp(bytes: Uint8Array): { data: Buffer; width: number; height: number } {
  if (bytes.length < 54) throw new UploadError(UNREADABLE);
  const pixelOffset = readU32LE(bytes, 10);
  const headerSize = readU32LE(bytes, 14);
  const width = readI32LE(bytes, 18);
  const heightRaw = readI32LE(bytes, 22);
  const bitCount = bytes[28] + bytes[29] * 0x100;
  const compression = readU32LE(bytes, 30);
  const topDown = heightRaw < 0;
  const height = Math.abs(heightRaw);
  const uncompressed = compression === 0 && (bitCount === 24 || bitCount === 32);
  const bitfields = compression === 3 && bitCount === 32;
  if (headerSize < 40 || (!uncompressed && !bitfields)) throw new UploadError(UNREADABLE);
  if (width < 1 || height < 1 || width > 16_000 || height > 16_000 || width * height > 40_000_000) throw new UploadError(UNREADABLE);
  const bytesPerPixel = bitCount / 8;
  const rowStride = Math.floor((width * bytesPerPixel + 3) / 4) * 4;
  if (pixelOffset >= bytes.length || pixelOffset + rowStride * height > bytes.length) throw new UploadError(UNREADABLE);
  const rgb = Buffer.alloc(width * height * 3);
  for (let y = 0; y < height; y++) {
    const srcY = topDown ? y : height - 1 - y;
    const rowStart = pixelOffset + srcY * rowStride;
    for (let x = 0; x < width; x++) {
      const src = rowStart + x * bytesPerPixel;
      const dest = (y * width + x) * 3;
      rgb[dest] = bytes[src + 2];
      rgb[dest + 1] = bytes[src + 1];
      rgb[dest + 2] = bytes[src];
    }
  }
  return { data: rgb, width, height };
}

async function sharpToJpeg(input: Buffer | Uint8Array, raw?: { width: number; height: number }): Promise<Buffer> {
  const sharp = (await import("sharp")).default;
  const pipeline = raw ? sharp(input, { raw: { width: raw.width, height: raw.height, channels: 3 } }) : sharp(input, { failOn: "error", animated: false, limitInputPixels: 100_000_000 });
  return pipeline.rotate().jpeg({ quality: 90 }).toBuffer();
}

async function transcodeToJpeg(file: File, bytes: Uint8Array): Promise<Buffer> {
  if (isHeif(bytes)) {
    try {
      return await heifToJpeg(bytes);
    } catch (err) {
      if (err instanceof UploadError) throw err;
      throw new UploadError(UNREADABLE);
    }
  }
  if (isBmp(bytes)) {
    const decoded = decodeBmp(bytes);
    return sharpToJpeg(decoded.data, { width: decoded.width, height: decoded.height });
  }
  if (isGif(bytes) || isTiff(bytes) || isAvif(bytes) || looksLikeImage(file)) return sharpToJpeg(bytes);
  throw new UploadError(NOT_AN_IMAGE);
}

/**
 * Stores a profile photo. JPEG, PNG, and WEBP are kept as-is after a magic-byte
 * check (the browser MIME type is not trusted). HEIC/HEIF and other common
 * image formats are converted to JPEG. A photo over 2 MB is saved as a smaller
 * JPEG, because that is the largest size the profile photo record accepts.
 * Anything that isn't an image is rejected.
 */
export async function storeProfilePhoto(file: File, scope: { ownerId: string }): Promise<{ storageKey: string; mimeType: PhotoMime; sizeBytes: number }> {
  if (file.size === 0) throw new UploadError("The uploaded file is empty.");
  if (file.size > MAX_PHOTO_BYTES) throw new UploadError("Photos must be 8 MB or smaller.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes.byteLength === 0) throw new UploadError("The uploaded file is empty.");
  let ext: PhotoExt;
  let image: Uint8Array | Buffer;
  if (isJpeg(bytes)) {
    ext = "jpg";
    image = bytes;
  } else if (isPng(bytes)) {
    ext = "png";
    image = bytes;
  } else if (isWebp(bytes)) {
    ext = "webp";
    image = bytes;
  } else {
    try {
      image = await transcodeToJpeg(file, bytes);
    } catch (err) {
      if (err instanceof UploadError) throw err;
      throw new UploadError(UNREADABLE);
    }
    ext = "jpg";
  }
  if (!image.byteLength) throw new UploadError(UNREADABLE);
  if (image.byteLength > PHOTO_ROW_MAX_BYTES) {
    image = await shrinkToPhotoRow(image);
    ext = "jpg";
  }
  return finishPhoto(savePhoto(scope.ownerId, ext, image), image);
}

/** Saves a profile photo inside the 2 MB database limit without asking the person to resize it. */
async function shrinkToPhotoRow(bytes: Uint8Array | Buffer): Promise<Buffer> {
  let width = 2000;
  let quality = 80;
  let output: Buffer;
  try {
    output = await renderPhotoJpeg(bytes, width, quality);
    while (output.byteLength > PHOTO_ROW_MAX_BYTES && width > 480) {
      width = Math.round(width * 0.75);
      quality = Math.max(50, quality - 8);
      output = await renderPhotoJpeg(bytes, width, quality);
    }
  } catch (err) {
    if (err instanceof UploadError) throw err;
    throw new UploadError(UNREADABLE);
  }
  if (output.byteLength > PHOTO_ROW_MAX_BYTES || output.byteLength === 0 || !isJpeg(output)) throw new UploadError(UNREADABLE);
  return output;
}

async function renderPhotoJpeg(bytes: Uint8Array | Buffer, width: number, quality: number): Promise<Buffer> {
  const sharp = (await import("sharp")).default;
  return sharp(bytes, { failOn: "error", animated: false, limitInputPixels: 100_000_000 })
    .rotate()
    .resize({ width, height: width, fit: "inside", withoutEnlargement: true })
    .jpeg({ quality })
    .toBuffer();
}

const QUAL_DOC_KEY = /^[\w-]+\/(qual_[\w]+)\.(pdf|jpg|png|webp)$/;

export type QualificationFile = { storageKey: string; mimeType: "application/pdf" | "image/jpeg" | "image/png" | "image/webp"; sizeBytes: number; fileName: string };

/** PDF or a screenshot (JPEG, PNG, WEBP) stored against a candidate, not an employer. */
export async function storeQualificationEvidence(file: File, ownerId: string): Promise<QualificationFile> {
  if (!/^[\w-]+$/.test(ownerId)) throw new UploadError("That upload could not be stored.");
  if (file.size === 0) throw new UploadError("The uploaded file is empty.");
  if (file.size > MAX_UPLOAD_BYTES) throw new UploadError("Files must be 4 MB or smaller.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  let ext: "pdf" | "jpg" | "png" | "webp";
  let mimeType: QualificationFile["mimeType"];
  if (bytes.length >= 4 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46) {
    ext = "pdf";
    mimeType = "application/pdf";
  } else if (isJpeg(bytes)) {
    ext = "jpg";
    mimeType = "image/jpeg";
  } else if (isPng(bytes)) {
    ext = "png";
    mimeType = "image/png";
  } else if (isWebp(bytes)) {
    ext = "webp";
    mimeType = "image/webp";
  } else {
    throw new UploadError("Upload a PDF or a screenshot (PNG, JPEG, or WEBP).");
  }
  const storageKey = `${ownerId}/${newId("qual")}.${ext}`;
  const fileName = file.name.replace(/[^\w.\- ()]/g, "_").slice(0, 120) || `qualification.${ext}`;
  await keepFile(storageKey, mimeType, bytes);
  return { storageKey, mimeType, sizeBytes: bytes.byteLength, fileName };
}

/** `cand_x/qual_abc.pdf` → `qual_abc`, or null when the key isn't qualification evidence. */
export function qualificationDocId(storageKey: string): string | null {
  return QUAL_DOC_KEY.exec(storageKey)?.[1] ?? null;
}

const DOC_KEY = /^[\w-]+\/[\w-]+\.(pdf|docx)$/;
const FILE_KEY = /^[\w-]+\/[\w-]+\.(pdf|docx|txt|csv|jpg|png|webp)$/;

/** Returns file bytes for an access-checked download, or null if the object isn't stored locally (e.g. seeded demo documents). */
export function readDocument(storageKey: string): Buffer | null {
  if (!FILE_KEY.test(storageKey)) return null;
  const full = path.join(root(), storageKey);
  return existsSync(full) ? readFileSync(full) : null;
}

/** Local file first, then the private store used for Google accounts. */
export async function readStoredFile(storageKey: string): Promise<Buffer | null> {
  const local = readDocument(storageKey);
  if (local) return local;
  if (dataMode() !== "supabase" || !FILE_KEY.test(storageKey)) return null;
  return readRemoteFile(storageKey);
}

/** Removes a private upload from this server and, for a Google account, from the shared store. */
export async function removeStoredFile(storageKey: string): Promise<void> {
  deleteStoredDocument(storageKey);
  if (dataMode() !== "supabase" || !FILE_KEY.test(storageKey)) return;
  await removeRemoteFile(storageKey);
}

/** Copies a privately stored file into another scope (for example, onto an application). Reads the local disk, then the shared store used for Google accounts. */
export async function copyStoredDocument(fromKey: string, scope: { orgId: string }): Promise<{ storageKey: string; mimeType: string; sizeBytes: number } | null> {
  if (!DOC_KEY.test(fromKey)) return null;
  const bytes = await readStoredFile(fromKey);
  if (!bytes) return null;
  const ext = fromKey.endsWith(".docx") ? "docx" : "pdf";
  const mimeType = ext === "docx" ? "application/vnd.openxmlformats-officedocument.wordprocessingml.document" : "application/pdf";
  const storageKey = `${scope.orgId}/${newId("doc")}.${ext}`;
  try {
    await keepFile(storageKey, mimeType, bytes);
  } catch {
    deleteStoredDocument(storageKey);
    return null;
  }
  return { storageKey, mimeType, sizeBytes: bytes.length };
}

function safeUploadName(name: string, fallback: string): string {
  return name.replace(/[^\w.\- ()]/g, "_").slice(0, 120) || fallback;
}

/**
 * A photo or ordinary file for a chat message. Images go through the same
 * checks as profile photos. Other files are PDF, Word, or plain text.
 */
export async function storeChatUpload(
  file: File,
  folderId: string,
): Promise<{ storageKey: string; mimeType: string; sizeBytes: number; fileName: string; kind: "image" | "file" }> {
  if (!/^[\w-]+$/.test(folderId)) throw new UploadError("That upload could not be stored.");
  const imageLike = file.type.startsWith("image/") || /\.(jpe?g|png|webp|gif|heic|heif|bmp|tiff?|avif)$/i.test(file.name);
  if (imageLike) {
    const stored = await storeProfilePhoto(file, { ownerId: folderId });
    const ext = stored.mimeType === "image/png" ? "png" : stored.mimeType === "image/webp" ? "webp" : "jpg";
    return { ...stored, fileName: safeUploadName(file.name, `photo.${ext}`), kind: "image" };
  }
  if (file.size === 0) throw new UploadError("The uploaded file is empty.");
  if (file.size > MAX_UPLOAD_BYTES) throw new UploadError("Files must be 4 MB or smaller.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  let ext: "pdf" | "docx" | "txt" | "csv";
  let mimeType: string;
  if (bytes.length >= 4 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46) {
    ext = "pdf";
    mimeType = "application/pdf";
  } else if (
    bytes.length >= 4 &&
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    bytes[2] === 0x03 &&
    bytes[3] === 0x04 &&
    (file.type === "application/vnd.openxmlformats-officedocument.wordprocessingml.document" || /\.docx$/i.test(file.name))
  ) {
    ext = "docx";
    mimeType = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  } else if ((file.type === "text/plain" || file.type === "text/csv" || /\.(txt|csv)$/i.test(file.name)) && !bytes.slice(0, 8192).includes(0)) {
    ext = /\.csv$/i.test(file.name) || file.type === "text/csv" ? "csv" : "txt";
    mimeType = ext === "csv" ? "text/csv" : "text/plain";
  } else {
    throw new UploadError("Upload a photo, PDF, Word document, or text file.");
  }
  const storageKey = `${folderId}/${newId("file")}.${ext}`;
  if (!FILE_KEY.test(storageKey)) throw new UploadError("That upload could not be stored.");
  const full = path.join(root(), storageKey);
  mkdirSync(path.dirname(full), { recursive: true });
  writeFileSync(full, bytes);
  return { storageKey, mimeType, sizeBytes: bytes.byteLength, fileName: safeUploadName(file.name, `file.${ext}`), kind: "file" };
}

/** Copies a chat attachment into another conversation folder. */
export function copyChatFile(fromKey: string, folderId: string): { storageKey: string } | null {
  if (!FILE_KEY.test(fromKey) || !/^[\w-]+$/.test(folderId)) return null;
  const bytes = readDocument(fromKey);
  if (!bytes) return null;
  const ext = fromKey.slice(fromKey.lastIndexOf(".") + 1);
  const storageKey = `${folderId}/${newId("file")}.${ext}`;
  if (!FILE_KEY.test(storageKey)) return null;
  const full = path.join(root(), storageKey);
  mkdirSync(path.dirname(full), { recursive: true });
  writeFileSync(full, bytes);
  return { storageKey };
}

/** Deletes a locally stored upload. Ignores keys that are not in private storage. */
export function deleteStoredDocument(storageKey: string): void {
  if (!FILE_KEY.test(storageKey)) return;
  const full = path.join(root(), storageKey);
  if (existsSync(full)) unlinkSync(full);
}

async function finishPhoto(
  saved: { storageKey: string; mimeType: PhotoMime; sizeBytes: number },
  bytes: Uint8Array | Buffer,
): Promise<{ storageKey: string; mimeType: PhotoMime; sizeBytes: number }> {
  try {
    await rememberRemoteFile(saved.storageKey, saved.mimeType, bytes);
  } catch (err) {
    deleteStoredDocument(saved.storageKey);
    throw err;
  }
  return saved;
}

const DOCUMENT_BUCKET = "application-documents";
const IMAGE_BUCKET = "chat-attachments";

function writeLocalFile(storageKey: string, bytes: Uint8Array | Buffer): void {
  const full = path.join(root(), storageKey);
  mkdirSync(path.dirname(full), { recursive: true });
  writeFileSync(full, bytes);
}

/** Practice accounts keep the file on disk. Google accounts keep it in the shared store, because the live server disk cannot be written. */
async function keepFile(storageKey: string, mimeType: string, bytes: Uint8Array | Buffer): Promise<void> {
  if (dataMode() === "supabase") {
    await rememberRemoteFile(storageKey, mimeType, bytes);
    return;
  }
  writeLocalFile(storageKey, bytes);
}

/** Copies a profile or qualification file off the temporary server disk. */
async function rememberRemoteFile(storageKey: string, mimeType: string, bytes: Uint8Array | Buffer): Promise<void> {
  if (dataMode() !== "supabase") return;
  const payload = Buffer.from(bytes);
  const uploaded = await uploadRemoteFile(storageKey, mimeType, payload);
  if (!uploaded) throw new UploadError("That file could not be stored. Try again.");
}

async function uploadRemoteFile(storageKey: string, mimeType: string, bytes: Buffer): Promise<boolean> {
  try {
    const { serviceClient } = await import("@/server/supabase/clients");
    const sb = serviceClient();
    const bucket = mimeType.startsWith("image/") ? IMAGE_BUCKET : DOCUMENT_BUCKET;
    const { error } = await sb.storage.from(bucket).upload(storageKey, bytes, { contentType: mimeType, upsert: true });
    if (!error) return true;
    if (!/bucket|not found|404|mime|invalid/i.test(error.message)) return false;
    const { error: fallback } = await sb.from("chat_attachment_objects").upsert(
      {
        storage_key: storageKey,
        mime_type: mimeType,
        size_bytes: bytes.byteLength,
        content_base64: bytes.toString("base64"),
      },
      { onConflict: "storage_key" },
    );
    return !fallback;
  } catch {
    return false;
  }
}

async function readRemoteFile(storageKey: string): Promise<Buffer | null> {
  try {
    const { serviceClient } = await import("@/server/supabase/clients");
    const sb = serviceClient();
    for (const bucket of [IMAGE_BUCKET, DOCUMENT_BUCKET]) {
      const { data, error } = await sb.storage.from(bucket).download(storageKey);
      if (!error && data) return Buffer.from(await data.arrayBuffer());
    }
    const { data, error } = await sb.from("chat_attachment_objects").select("content_base64").eq("storage_key", storageKey).maybeSingle();
    if (error || !data?.content_base64) return null;
    return Buffer.from(String(data.content_base64), "base64");
  } catch {
    return null;
  }
}

async function removeRemoteFile(storageKey: string): Promise<void> {
  try {
    const { serviceClient } = await import("@/server/supabase/clients");
    const sb = serviceClient();
    await sb.storage.from(IMAGE_BUCKET).remove([storageKey]);
    await sb.storage.from(DOCUMENT_BUCKET).remove([storageKey]);
    await sb.from("chat_attachment_objects").delete().eq("storage_key", storageKey);
  } catch {
    /* The profile row is already updated. A leftover file is not shown. */
  }
}
