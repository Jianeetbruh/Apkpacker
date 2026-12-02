import { encodeStringPoolUtf16 } from './axml.ts';

const RES_TABLE_TYPE = 0x0002;
const RES_TABLE_PACKAGE_TYPE = 0x0200;
const RES_TABLE_TYPE_TYPE = 0x0201;
const RES_TABLE_TYPE_SPEC_TYPE = 0x0202;

const TYPE_STRING = 0x03;

function buildTypeSpec(typeId: number, entryCount: number): Buffer {
  const headerSize = 16;
  const totalSize = headerSize + entryCount * 4;
  const buf = Buffer.alloc(totalSize);
  buf.writeUInt16LE(RES_TABLE_TYPE_SPEC_TYPE, 0);
  buf.writeUInt16LE(headerSize, 2);
  buf.writeUInt32LE(totalSize, 4);
  buf.writeUInt8(typeId, 8);
  buf.writeUInt8(0, 9);
  buf.writeUInt16LE(0, 10);
  buf.writeUInt32LE(entryCount, 12);
  // Config flags for each entry (0 = default)
  return buf;
}

function buildTypeSingleStringEntry(
  typeId: number,
  keyIndex: number,
  globalStringIndex: number,
  density = 0
): Buffer {
  // ResTable_type header (84 bytes: 8 header + 4 id/entryCount + 4 entriesStart + 64 ResTable_config? Wait: standard minimal ResTable_config is 64 bytes -> 16 + 64 = 80? Let's verify exact size!)
  // AOSP ResTable_type:
  // header (8) + id(1)+res0(1)+res1(2) (4) + entryCount(4) + entriesStart(4) = 20 bytes + ResTable_config (64 bytes, size=64 at offset 0 of config) = 84 bytes!
  const configSize = 64;
  const headerSize = 20 + configSize; // 84 bytes

  const entryOffsetTableSize = 4; // 1 entry * 4 bytes
  const entriesStart = headerSize + entryOffsetTableSize; // 88

  // ResTable_entry (8 bytes) + Res_value (8 bytes) = 16 bytes
  const entryData = Buffer.alloc(16);
  entryData.writeUInt16LE(8, 0); // ResTable_entry.size
  entryData.writeUInt16LE(0, 2); // flags
  entryData.writeUInt32LE(keyIndex, 4); // key.index in keyStrings
  entryData.writeUInt16LE(8, 8); // Res_value.size
  entryData.writeUInt8(0, 10); // res0
  entryData.writeUInt8(TYPE_STRING, 11);
  entryData.writeUInt32LE(globalStringIndex, 12);

  const totalSize = entriesStart + entryData.length;
  const header = Buffer.alloc(headerSize);
  header.writeUInt16LE(RES_TABLE_TYPE_TYPE, 0);
  header.writeUInt16LE(headerSize, 2);
  header.writeUInt32LE(totalSize, 4);
  header.writeUInt8(typeId, 8);
  header.writeUInt8(0, 9);
  header.writeUInt16LE(0, 10);
  header.writeUInt32LE(1, 12); // entryCount
  header.writeUInt32LE(entriesStart, 16);

  // ResTable_config starts at offset 20
  header.writeUInt32LE(configSize, 20); // config.size = 64
  if (density > 0) {
    // In ResTable_config: mcc(2)+mnc(2)+language(2)+country(2)+orientation(1)+touchscreen(1)+density(2) -> density is at +10 inside ResTable_config -> offset 30
    header.writeUInt16LE(density, 20 + 10);
  }

  const offsetTable = Buffer.alloc(4);
  offsetTable.writeUInt32LE(0, 0); // entry 0 starts at offset 0 relative to entriesStart

  return Buffer.concat([header, offsetTable, entryData]);
}

/**
 * Generates a minimal valid resources.arsc defining:
 * - 0x7f010000: @mipmap/ic_launcher -> "res/mipmap-xxhdpi-v4/ic_launcher.png"
 * - 0x7f020000: @string/app_name    -> appName
 */
export function buildResourcesArsc(packageName: string, appName: string): {
  buffer: Buffer;
  iconResId: number;
  appNameResId: number;
} {
  const iconPath = 'res/mipmap-xxhdpi-v4/ic_launcher.png';
  const globalStringPool = encodeStringPoolUtf16([iconPath, appName]);
  const typeStringPool = encodeStringPoolUtf16(['mipmap', 'string']);
  const keyStringPool = encodeStringPoolUtf16(['ic_launcher', 'app_name']);

  const mipmapSpec = buildTypeSpec(1, 1);
  const mipmapType = buildTypeSingleStringEntry(1, 0, 0, 480); // 480 dpi = xxhdpi

  const stringSpec = buildTypeSpec(2, 1);
  const stringType = buildTypeSingleStringEntry(2, 1, 1, 0);

  // ResTable_package header = 288 bytes (8 header + 4 id + 256 name + 4 typeStrings + 4 lastPublicType + 4 keyStrings + 4 lastPublicKey + 4 typeIdOffset)
  const pkgHeaderSize = 288;
  const typeStringsOffset = pkgHeaderSize;
  const keyStringsOffset = typeStringsOffset + typeStringPool.length;
  const pkgBody = Buffer.concat([
    typeStringPool,
    keyStringPool,
    mipmapSpec,
    mipmapType,
    stringSpec,
    stringType,
  ]);

  const pkgTotalSize = pkgHeaderSize + pkgBody.length;
  const pkgHeader = Buffer.alloc(pkgHeaderSize);
  pkgHeader.writeUInt16LE(RES_TABLE_PACKAGE_TYPE, 0);
  pkgHeader.writeUInt16LE(pkgHeaderSize, 2);
  pkgHeader.writeUInt32LE(pkgTotalSize, 4);
  pkgHeader.writeUInt32LE(0x7f, 8); // package id 0x7f

  // 128 UTF-16LE chars (256 bytes) for package name
  const nameBuf = Buffer.from(packageName.slice(0, 127), 'utf16le');
  nameBuf.copy(pkgHeader, 12);

  pkgHeader.writeUInt32LE(typeStringsOffset, 268);
  pkgHeader.writeUInt32LE(2, 272); // lastPublicType
  pkgHeader.writeUInt32LE(keyStringsOffset, 276);
  pkgHeader.writeUInt32LE(2, 280); // lastPublicKey
  pkgHeader.writeUInt32LE(0, 284); // typeIdOffset

  const pkgChunk = Buffer.concat([pkgHeader, pkgBody]);

  // ResTable_header = 12 bytes
  const tableHeaderSize = 12;
  const tableTotalSize = tableHeaderSize + globalStringPool.length + pkgChunk.length;
  const tableHeader = Buffer.alloc(tableHeaderSize);
  tableHeader.writeUInt16LE(RES_TABLE_TYPE, 0);
  tableHeader.writeUInt16LE(tableHeaderSize, 2);
  tableHeader.writeUInt32LE(tableTotalSize, 4);
  tableHeader.writeUInt32LE(1, 8); // packageCount

  return {
    buffer: Buffer.concat([tableHeader, globalStringPool, pkgChunk]),
    iconResId: 0x7f010000,
    appNameResId: 0x7f020000,
  };
}
