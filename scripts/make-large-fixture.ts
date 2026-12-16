// Generates a large synthetic CBZ for the performance checks (features 04 and 07).
// Run with: pnpm fixtures:large [size-in-MB]
// Writes .fixtures-large/large-<size>mb.cbz (default 200 MB) at the repo root.
// Built-ins only, erasable TypeScript (Node runs it with type stripping).

import { randomFillSync } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(SCRIPT_DIR, '..');
const OUT_DIR = path.join(REPO_ROOT, '.fixtures-large');

const DEFAULT_SIZE_MB = 200;
const PAGE_WIDTH = 1600;
const PAGE_HEIGHT = 2400;

const DOS_TIME = 0;
const DOS_DATE = ((2024 - 1980) << 9) | (1 << 5) | 1;
const ZIP_FLAG_UTF8 = 0x0800;

const LOCAL_HEADER_SIZE = 30;
const CENTRAL_HEADER_SIZE = 46;
const EOCD_SIZE = 22;

const rawSize = process.argv[2];
const sizeMb = rawSize === undefined ? DEFAULT_SIZE_MB : Number(rawSize);
if (!Number.isFinite(sizeMb) || sizeMb <= 0) {
  console.error(`Invalid size in MB: ${rawSize}`);
  process.exit(1);
}
const targetBytes = Math.ceil(sizeMb * 1024 * 1024);
const outPath = path.join(OUT_DIR, `large-${sizeMb}mb.cbz`);

// --- PNG page (noise, 1600x2400 RGB) ---

function pngChunk(type: string, data: Buffer): Buffer {
  const typeBytes = Buffer.from(type, 'ascii');
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(zlib.crc32(Buffer.concat([typeBytes, data])) >>> 0, 0);
  return Buffer.concat([length, typeBytes, data, crc]);
}

function noisePng(width: number, height: number): Buffer {
  const rowBytes = width * 3;
  const stride = 1 + rowBytes;
  const raw = Buffer.allocUnsafe(height * stride);
  for (let y = 0; y < height; y++) {
    const rowStart = y * stride;
    raw[rowStart] = 0; // filter: None
    randomFillSync(raw, rowStart + 1, rowBytes);
  }
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // color type: RGB
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace
  // Level 0 = stored blocks, so every page is ~11.5 MB incompressible noise.
  const idat = zlib.deflateSync(raw, { level: 0 });
  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

// --- Streaming STORE ZIP writer ---

interface CentralRecord {
  name: Buffer;
  crc: number;
  size: number;
  offset: number;
}

function writeAll(fd: number, data: Buffer): void {
  let written = 0;
  while (written < data.length) {
    written += fs.writeSync(fd, data, written, data.length - written);
  }
}

function writeLocalEntry(fd: number, offset: number, name: string, data: Buffer): CentralRecord {
  const nameBytes = Buffer.from(name, 'utf8');
  const crc = zlib.crc32(data) >>> 0;
  const header = Buffer.alloc(LOCAL_HEADER_SIZE);
  header.writeUInt32LE(0x04034b50, 0); // local file header signature
  header.writeUInt16LE(20, 4); // version needed to extract
  header.writeUInt16LE(ZIP_FLAG_UTF8, 6); // general purpose flag (bit 11)
  header.writeUInt16LE(0, 8); // method: STORE
  header.writeUInt16LE(DOS_TIME, 10);
  header.writeUInt16LE(DOS_DATE, 12);
  header.writeUInt32LE(crc, 14);
  header.writeUInt32LE(data.length, 18); // compressed size
  header.writeUInt32LE(data.length, 22); // uncompressed size
  header.writeUInt16LE(nameBytes.length, 26);
  header.writeUInt16LE(0, 28); // extra field length
  writeAll(fd, header);
  writeAll(fd, nameBytes);
  writeAll(fd, data);
  return { name: nameBytes, crc, size: data.length, offset };
}

function centralDirectorySize(records: CentralRecord[]): number {
  let size = 0;
  for (const record of records) size += CENTRAL_HEADER_SIZE + record.name.length;
  return size;
}

function projectedFinalSize(offset: number, records: CentralRecord[]): number {
  return offset + EOCD_SIZE + centralDirectorySize(records);
}

function writeCentralDirectory(fd: number, records: CentralRecord[]): number {
  for (const record of records) {
    const header = Buffer.alloc(CENTRAL_HEADER_SIZE);
    header.writeUInt32LE(0x02014b50, 0); // central directory signature
    header.writeUInt16LE(20, 4); // version made by
    header.writeUInt16LE(20, 6); // version needed
    header.writeUInt16LE(ZIP_FLAG_UTF8, 8); // general purpose flag
    header.writeUInt16LE(0, 10); // method: STORE
    header.writeUInt16LE(DOS_TIME, 12);
    header.writeUInt16LE(DOS_DATE, 14);
    header.writeUInt32LE(record.crc, 16);
    header.writeUInt32LE(record.size, 20); // compressed size
    header.writeUInt32LE(record.size, 24); // uncompressed size
    header.writeUInt16LE(record.name.length, 28);
    header.writeUInt16LE(0, 30); // extra field length
    header.writeUInt16LE(0, 32); // file comment length
    header.writeUInt16LE(0, 34); // disk number start
    header.writeUInt16LE(0, 36); // internal file attributes
    header.writeUInt32LE(0, 38); // external file attributes
    header.writeUInt32LE(record.offset, 42); // relative offset of local header
    writeAll(fd, header);
    writeAll(fd, record.name);
  }
  return centralDirectorySize(records);
}

function writeEndOfCentralDirectory(
  fd: number,
  entryCount: number,
  centralSize: number,
  centralOffset: number,
): void {
  const eocd = Buffer.alloc(EOCD_SIZE);
  eocd.writeUInt32LE(0x06054b50, 0); // end of central directory signature
  eocd.writeUInt16LE(0, 4); // number of this disk
  eocd.writeUInt16LE(0, 6); // disk where central directory starts
  eocd.writeUInt16LE(entryCount, 8); // records on this disk
  eocd.writeUInt16LE(entryCount, 10); // total records
  eocd.writeUInt32LE(centralSize, 12);
  eocd.writeUInt32LE(centralOffset, 16);
  eocd.writeUInt16LE(0, 20); // comment length
  writeAll(fd, eocd);
}

// --- Build the archive ---

const comicInfoXml = `<?xml version="1.0" encoding="utf-8"?>
<ComicInfo xmlns:xsd="http://www.w3.org/2001/XMLSchema" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <Series>Arquivo Grande</Series>
  <Title>Teste de desempenho</Title>
  <Manga>No</Manga>
</ComicInfo>
`;

fs.mkdirSync(OUT_DIR, { recursive: true });
const fd = fs.openSync(outPath, 'w');
const records: CentralRecord[] = [];
let offset = 0;
try {
  let pageNumber = 1;
  while (projectedFinalSize(offset, records) < targetBytes) {
    const page = noisePng(PAGE_WIDTH, PAGE_HEIGHT);
    const name = `page${pageNumber}.png`;
    const record = writeLocalEntry(fd, offset, name, page);
    records.push(record);
    offset += LOCAL_HEADER_SIZE + record.name.length + record.size;
    pageNumber += 1;
  }

  const comicInfo = Buffer.from(comicInfoXml, 'utf8');
  const infoRecord = writeLocalEntry(fd, offset, 'ComicInfo.xml', comicInfo);
  records.push(infoRecord);
  offset += LOCAL_HEADER_SIZE + infoRecord.name.length + infoRecord.size;

  const centralOffset = offset;
  const centralSize = writeCentralDirectory(fd, records);
  writeEndOfCentralDirectory(fd, records.length, centralSize, centralOffset);
} finally {
  fs.closeSync(fd);
}

const finalSize = fs.statSync(outPath).size;
const pages = records.length - 1;
console.log(
  `${outPath}\n${finalSize} bytes (${(finalSize / (1024 * 1024)).toFixed(1)} MB, ${pages} pages)`,
);
