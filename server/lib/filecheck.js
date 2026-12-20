import fs from 'node:fs';
import path from 'node:path';

const ZIP = [0x50, 0x4b, 0x03, 0x04];
const OLE = [0xd0, 0xcf, 0x11, 0xe0];
const PDF = [0x25, 0x50, 0x44, 0x46];
const starts = (buffer, magic) => magic.every((byte, index) => buffer[index] === byte);

const SIGNATURES = { pdf: [PDF], zip: [ZIP], docx: [ZIP], pptx: [ZIP], xlsx: [ZIP], doc: [OLE], ppt: [OLE], xls: [OLE] };

// Checks the first bytes of an uploaded file match its extension. Removes the file when it does not.
export function checkUploadedFile(file) {
  const extension = path.extname(file.originalname).slice(1).toLowerCase();
  const expected = SIGNATURES[extension];
  try {
    const handle = fs.openSync(file.path, 'r');
    const head = Buffer.alloc(8);
    fs.readSync(handle, head, 0, 8, 0);
    fs.closeSync(handle);
    if (expected?.some((magic) => starts(head, magic))) return true;
  } catch {
    // unreadable file is treated as invalid
  }
  fs.rmSync(file.path, { force: true });
  return false;
}
