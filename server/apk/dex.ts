import crypto from 'node:crypto';

function encodeUleb128(value: number): Buffer {
  const bytes: number[] = [];
  let v = value >>> 0;
  do {
    let byte = v & 0x7f;
    v >>>= 7;
    if (v !== 0) byte |= 0x80;
    bytes.push(byte);
  } while (v !== 0);
  return Buffer.from(bytes);
}

function encodeMutf8StringData(str: string): Buffer {
  // For ASCII / standard BMP package & URL strings, UTF-8 length matches UTF-16 length
  const utf8 = Buffer.from(str, 'utf8');
  return Buffer.concat([encodeUleb128(str.length), utf8, Buffer.from([0])]);
}

function align4(len: number): number {
  return (len + 3) & ~3;
}

interface ProtoDef {
  shorty: string;
  returnType: string;
  params: string[];
}

interface MethodDef {
  classType: string;
  name: string;
  proto: ProtoDef;
}

/**
 * Compiles a minimal, spec-compliant Dalvik classes.dex (version 035) containing:
 * `public class <packageName>.MainActivity extends android.app.Activity`
 * which initializes an Android WebView with JavaScript & DOM storage enabled
 * and loads `file:///android_asset/www/index.html`.
 */
export function buildWebViewClassesDex(packageName: string): Buffer {
  const mainClassDescriptor = `L${packageName.replace(/\./g, '/')}/MainActivity;`;

  const protoV: ProtoDef = { shorty: 'V', returnType: 'V', params: [] };
  const protoVL: ProtoDef = { shorty: 'VL', returnType: 'V', params: ['Landroid/os/Bundle;'] };
  const protoZL: ProtoDef = { shorty: 'ZI', returnType: 'Z', params: ['I'] };
  const protoVContext: ProtoDef = { shorty: 'VL', returnType: 'V', params: ['Landroid/content/Context;'] };
  const protoSettings: ProtoDef = { shorty: 'L', returnType: 'Landroid/webkit/WebSettings;', params: [] };
  const protoVZ: ProtoDef = { shorty: 'VZ', returnType: 'V', params: ['Z'] };
  const protoVClient: ProtoDef = { shorty: 'VL', returnType: 'V', params: ['Landroid/webkit/WebViewClient;'] };
  const protoVString: ProtoDef = { shorty: 'VL', returnType: 'V', params: ['Ljava/lang/String;'] };
  const protoVView: ProtoDef = { shorty: 'VL', returnType: 'V', params: ['Landroid/view/View;'] };

  const protos: ProtoDef[] = [
    protoV,
    protoVL,
    protoZL,
    protoVContext,
    protoSettings,
    protoVZ,
    protoVClient,
    protoVString,
    protoVView,
  ];

  const methods: MethodDef[] = [
    { classType: 'Landroid/app/Activity;', name: '<init>', proto: protoV },
    { classType: 'Landroid/app/Activity;', name: 'onCreate', proto: protoVL },
    { classType: 'Landroid/app/Activity;', name: 'requestWindowFeature', proto: protoZL },
    { classType: 'Landroid/app/Activity;', name: 'setContentView', proto: protoVView },
    { classType: 'Landroid/webkit/WebSettings;', name: 'setAllowFileAccess', proto: protoVZ },
    { classType: 'Landroid/webkit/WebSettings;', name: 'setDomStorageEnabled', proto: protoVZ },
    { classType: 'Landroid/webkit/WebSettings;', name: 'setJavaScriptEnabled', proto: protoVZ },
    { classType: 'Landroid/webkit/WebView;', name: '<init>', proto: protoVContext },
    { classType: 'Landroid/webkit/WebView;', name: 'getSettings', proto: protoSettings },
    { classType: 'Landroid/webkit/WebView;', name: 'loadUrl', proto: protoVString },
    { classType: 'Landroid/webkit/WebView;', name: 'setWebViewClient', proto: protoVClient },
    { classType: 'Landroid/webkit/WebViewClient;', name: '<init>', proto: protoV },
    { classType: mainClassDescriptor, name: '<init>', proto: protoV },
    { classType: mainClassDescriptor, name: 'onCreate', proto: protoVL },
  ];

  const typesSet = new Set<string>([
    'I',
    'V',
    'Z',
    'Landroid/app/Activity;',
    'Landroid/content/Context;',
    'Landroid/os/Bundle;',
    'Landroid/view/View;',
    'Landroid/webkit/WebSettings;',
    'Landroid/webkit/WebView;',
    'Landroid/webkit/WebViewClient;',
    'Ljava/lang/String;',
    mainClassDescriptor,
  ]);

  const stringsSet = new Set<string>([
    ...typesSet,
    ...protos.map((p) => p.shorty),
    ...methods.map((m) => m.name),
    'file:///android_asset/www/index.html',
  ]);

  // Sort strings by UTF-16 code unit order (exact DEX requirement)
  const strings = Array.from(stringsSet).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const strIdx = (s: string): number => {
    const idx = strings.indexOf(s);
    if (idx === -1) throw new Error(`DEX string not found: ${s}`);
    return idx;
  };

  // Sort types by descriptor string index
  const types = Array.from(typesSet).sort((a, b) => strIdx(a) - strIdx(b));
  const typeIdx = (t: string): number => {
    const idx = types.indexOf(t);
    if (idx === -1) throw new Error(`DEX type not found: ${t}`);
    return idx;
  };

  // Deduplicate & sort protos: returnTypeIdx, then params element-wise
  const uniqueProtos: ProtoDef[] = [];
  const protoKey = (p: ProtoDef): string => `${p.shorty}|${p.returnType}|${p.params.join(',')}`;
  const seenProto = new Set<string>();
  for (const p of protos) {
    const k = protoKey(p);
    if (!seenProto.has(k)) {
      seenProto.add(k);
      uniqueProtos.push(p);
    }
  }
  uniqueProtos.sort((a, b) => {
    const retDiff = typeIdx(a.returnType) - typeIdx(b.returnType);
    if (retDiff !== 0) return retDiff;
    const minLen = Math.min(a.params.length, b.params.length);
    for (let i = 0; i < minLen; i++) {
      const pDiff = typeIdx(a.params[i]) - typeIdx(b.params[i]);
      if (pDiff !== 0) return pDiff;
    }
    return a.params.length - b.params.length;
  });
  const protoIdx = (p: ProtoDef): number => {
    const k = protoKey(p);
    const idx = uniqueProtos.findIndex((u) => protoKey(u) === k);
    if (idx === -1) throw new Error(`DEX proto not found: ${k}`);
    return idx;
  };

  // Sort methods by (class_idx, name_idx, proto_idx)
  methods.sort((a, b) => {
    const cDiff = typeIdx(a.classType) - typeIdx(b.classType);
    if (cDiff !== 0) return cDiff;
    const nDiff = strIdx(a.name) - strIdx(b.name);
    if (nDiff !== 0) return nDiff;
    return protoIdx(a.proto) - protoIdx(b.proto);
  });
  const methodIdx = (classType: string, name: string, proto: ProtoDef): number => {
    const idx = methods.findIndex(
      (m) => m.classType === classType && m.name === name && protoKey(m.proto) === protoKey(proto)
    );
    if (idx === -1) throw new Error(`DEX method not found: ${classType}->${name}`);
    return idx;
  };

  // Build Dalvik bytecode for MainActivity.<init>()V
  const initInsns = Uint16Array.from([
    0x1070,
    methodIdx('Landroid/app/Activity;', '<init>', protoV),
    0x0000, // invoke-direct {p0}, Activity.<init>()
    0x000e, // return-void
  ]);

  // Build Dalvik bytecode for MainActivity.onCreate(Bundle)V
  // registers_size = 5 (v0, v1, v2 locals; p0=v3, p1=v4), ins_size = 2, outs_size = 2
  const onCreateInsns = Uint16Array.from([
    // super.onCreate(p1)
    0x206f,
    methodIdx('Landroid/app/Activity;', 'onCreate', protoVL),
    0x0043,
    // requestWindowFeature(1)
    0x1012, // const/4 v0, 1
    0x206e,
    methodIdx('Landroid/app/Activity;', 'requestWindowFeature', protoZL),
    0x0003,
    // v0 = new WebView(p0)
    0x0022,
    typeIdx('Landroid/webkit/WebView;'),
    0x2070,
    methodIdx('Landroid/webkit/WebView;', '<init>', protoVContext),
    0x0030,
    // v1 = v0.getSettings()
    0x106e,
    methodIdx('Landroid/webkit/WebView;', 'getSettings', protoSettings),
    0x0000,
    0x010c, // move-result-object v1
    // v2 = true (1)
    0x1212, // const/4 v2, 1
    // v1.setJavaScriptEnabled(v2)
    0x206e,
    methodIdx('Landroid/webkit/WebSettings;', 'setJavaScriptEnabled', protoVZ),
    0x0021,
    // v1.setDomStorageEnabled(v2)
    0x206e,
    methodIdx('Landroid/webkit/WebSettings;', 'setDomStorageEnabled', protoVZ),
    0x0021,
    // v1.setAllowFileAccess(v2)
    0x206e,
    methodIdx('Landroid/webkit/WebSettings;', 'setAllowFileAccess', protoVZ),
    0x0021,
    // v1 = new WebViewClient()
    0x0122,
    typeIdx('Landroid/webkit/WebViewClient;'),
    0x1070,
    methodIdx('Landroid/webkit/WebViewClient;', '<init>', protoV),
    0x0001,
    // v0.setWebViewClient(v1)
    0x206e,
    methodIdx('Landroid/webkit/WebView;', 'setWebViewClient', protoVClient),
    0x0010,
    // v1 = "file:///android_asset/www/index.html"
    0x011a,
    strIdx('file:///android_asset/www/index.html'),
    // v0.loadUrl(v1)
    0x206e,
    methodIdx('Landroid/webkit/WebView;', 'loadUrl', protoVString),
    0x0010,
    // p0.setContentView(v0)
    0x206e,
    methodIdx('Landroid/app/Activity;', 'setContentView', protoVView),
    0x0003,
    // return-void
    0x000e,
  ]);

  const makeCodeItem = (
    regs: number,
    ins: number,
    outs: number,
    insns: Uint16Array
  ): Buffer => {
    const header = Buffer.alloc(16);
    header.writeUInt16LE(regs, 0);
    header.writeUInt16LE(ins, 2);
    header.writeUInt16LE(outs, 4);
    header.writeUInt16LE(0, 6); // tries_size
    header.writeUInt32LE(0, 8); // debug_info_off
    header.writeUInt32LE(insns.length, 12);
    const codeBytes = Buffer.alloc(insns.length * 2);
    for (let i = 0; i < insns.length; i++) {
      codeBytes.writeUInt16LE(insns[i], i * 2);
    }
    return Buffer.concat([header, codeBytes]);
  };

  const initCodeItem = makeCodeItem(1, 1, 1, initInsns);
  const onCreateCodeItem = makeCodeItem(5, 2, 2, onCreateInsns);

  // Compute section offsets
  const headerSize = 0x70; // 112 bytes
  const stringIdsOff = headerSize;
  const stringIdsSize = strings.length;
  const typeIdsOff = stringIdsOff + stringIdsSize * 4;
  const typeIdsSize = types.length;
  const protoIdsOff = typeIdsOff + typeIdsSize * 4;
  const protoIdsSize = uniqueProtos.length;
  const methodIdsOff = protoIdsOff + protoIdsSize * 12;
  const methodIdsSize = methods.length;
  const classDefsOff = methodIdsOff + methodIdsSize * 8;
  const classDefsSize = 1;

  const dataStartOff = align4(classDefsOff + classDefsSize * 32);
  let dataCursor = dataStartOff;

  // 1. type_list items for protos with parameters (4-byte aligned)
  const protoParamListOffs = new Map<string, number>();
  const typeListBuffers: Buffer[] = [];
  for (const p of uniqueProtos) {
    if (p.params.length === 0) continue;
    const k = protoKey(p);
    dataCursor = align4(dataCursor);
    protoParamListOffs.set(k, dataCursor);
    const tl = Buffer.alloc(4 + p.params.length * 2);
    tl.writeUInt32LE(p.params.length, 0);
    p.params.forEach((param, i) => tl.writeUInt16LE(typeIdx(param), 4 + i * 2));
    const padded = Buffer.alloc(align4(tl.length));
    tl.copy(padded);
    typeListBuffers.push(padded);
    dataCursor += padded.length;
  }

  // 2. code_items (4-byte aligned)
  dataCursor = align4(dataCursor);
  const initCodeOff = dataCursor;
  const initCodePadded = Buffer.alloc(align4(initCodeItem.length));
  initCodeItem.copy(initCodePadded);
  dataCursor += initCodePadded.length;

  dataCursor = align4(dataCursor);
  const onCreateCodeOff = dataCursor;
  const onCreateCodePadded = Buffer.alloc(align4(onCreateCodeItem.length));
  onCreateCodeItem.copy(onCreateCodePadded);
  dataCursor += onCreateCodePadded.length;

  // 3. string_data_items
  const stringDataOffs: number[] = [];
  const stringDataBuffers: Buffer[] = [];
  for (const s of strings) {
    stringDataOffs.push(dataCursor);
    const enc = encodeMutf8StringData(s);
    stringDataBuffers.push(enc);
    dataCursor += enc.length;
  }

  // 4. class_data_item (no alignment required, ULEB128)
  const classDataOff = dataCursor;
  const mainInitIdx = methodIdx(mainClassDescriptor, '<init>', protoV);
  const mainOnCreateIdx = methodIdx(mainClassDescriptor, 'onCreate', protoVL);

  const classDataBuf = Buffer.concat([
    encodeUleb128(0), // static_fields_size
    encodeUleb128(0), // instance_fields_size
    encodeUleb128(1), // direct_methods_size (<init>)
    encodeUleb128(1), // virtual_methods_size (onCreate)
    // direct method: <init>
    encodeUleb128(mainInitIdx),
    encodeUleb128(0x10001), // ACC_PUBLIC | ACC_CONSTRUCTOR
    encodeUleb128(initCodeOff),
    // virtual method: onCreate
    encodeUleb128(mainOnCreateIdx),
    encodeUleb128(0x0001), // ACC_PUBLIC
    encodeUleb128(onCreateCodeOff),
  ]);
  dataCursor += classDataBuf.length;

  // 5. map_list (4-byte aligned)
  const padBeforeMap = align4(dataCursor) - dataCursor;
  dataCursor += padBeforeMap;
  const mapOff = dataCursor;

  const mapEntries: Array<[number, number, number]> = [
    [0x0000, 1, 0], // TYPE_HEADER_ITEM
    [0x0001, stringIdsSize, stringIdsOff], // TYPE_STRING_ID_ITEM
    [0x0002, typeIdsSize, typeIdsOff], // TYPE_TYPE_ID_ITEM
    [0x0003, protoIdsSize, protoIdsOff], // TYPE_PROTO_ID_ITEM
    [0x0005, methodIdsSize, methodIdsOff], // TYPE_METHOD_ID_ITEM
    [0x0006, classDefsSize, classDefsOff], // TYPE_CLASS_DEF_ITEM
    [0x1000, 1, mapOff], // TYPE_MAP_LIST
  ];
  if (typeListBuffers.length > 0) {
    mapEntries.push([0x1001, typeListBuffers.length, dataStartOff]);
  }
  mapEntries.push(
    [0x2000, 1, classDataOff], // TYPE_CLASS_DATA_ITEM
    [0x2001, 2, initCodeOff], // TYPE_CODE_ITEM
    [0x2002, stringDataOffs.length, stringDataOffs[0]] // TYPE_STRING_DATA_ITEM
  );

  const mapListBuf = Buffer.alloc(4 + mapEntries.length * 12);
  mapListBuf.writeUInt32LE(mapEntries.length, 0);
  mapEntries.forEach(([type, count, off], i) => {
    const base = 4 + i * 12;
    mapListBuf.writeUInt16LE(type, base);
    mapListBuf.writeUInt16LE(0, base + 2);
    mapListBuf.writeUInt32LE(count, base + 4);
    mapListBuf.writeUInt32LE(off, base + 8);
  });

  const fileSize = mapOff + mapListBuf.length;
  const dataSize = fileSize - dataStartOff;

  // Assemble full DEX buffer
  const dex = Buffer.alloc(fileSize);

  // Header
  Buffer.from('dex\n035\0', 'ascii').copy(dex, 0);
  dex.writeUInt32LE(fileSize, 32);
  dex.writeUInt32LE(headerSize, 36);
  dex.writeUInt32LE(0x12345678, 40); // endian_tag
  dex.writeUInt32LE(0, 44); // link_size
  dex.writeUInt32LE(0, 48); // link_off
  dex.writeUInt32LE(mapOff, 52);
  dex.writeUInt32LE(stringIdsSize, 56);
  dex.writeUInt32LE(stringIdsOff, 60);
  dex.writeUInt32LE(typeIdsSize, 64);
  dex.writeUInt32LE(typeIdsOff, 68);
  dex.writeUInt32LE(protoIdsSize, 72);
  dex.writeUInt32LE(protoIdsOff, 76);
  dex.writeUInt32LE(0, 80); // field_ids_size
  dex.writeUInt32LE(0, 84); // field_ids_off
  dex.writeUInt32LE(methodIdsSize, 88);
  dex.writeUInt32LE(methodIdsOff, 92);
  dex.writeUInt32LE(classDefsSize, 96);
  dex.writeUInt32LE(classDefsOff, 100);
  dex.writeUInt32LE(dataSize, 104);
  dex.writeUInt32LE(dataStartOff, 108);

  // string_ids
  stringDataOffs.forEach((off, i) => dex.writeUInt32LE(off, stringIdsOff + i * 4));

  // type_ids
  types.forEach((t, i) => dex.writeUInt32LE(strIdx(t), typeIdsOff + i * 4));

  // proto_ids
  uniqueProtos.forEach((p, i) => {
    const off = protoIdsOff + i * 12;
    dex.writeUInt32LE(strIdx(p.shorty), off);
    dex.writeUInt32LE(typeIdx(p.returnType), off + 4);
    dex.writeUInt32LE(protoParamListOffs.get(protoKey(p)) ?? 0, off + 8);
  });

  // method_ids
  methods.forEach((m, i) => {
    const off = methodIdsOff + i * 8;
    dex.writeUInt16LE(typeIdx(m.classType), off);
    dex.writeUInt16LE(protoIdx(m.proto), off + 2);
    dex.writeUInt32LE(strIdx(m.name), off + 4);
  });

  // class_defs (1 class: MainActivity)
  dex.writeUInt32LE(typeIdx(mainClassDescriptor), classDefsOff);
  dex.writeUInt32LE(0x0001, classDefsOff + 4); // ACC_PUBLIC
  dex.writeUInt32LE(typeIdx('Landroid/app/Activity;'), classDefsOff + 8);
  dex.writeUInt32LE(0, classDefsOff + 12); // interfaces_off
  dex.writeUInt32LE(0xffffffff, classDefsOff + 16); // source_file_idx (NO_INDEX)
  dex.writeUInt32LE(0, classDefsOff + 20); // annotations_off
  dex.writeUInt32LE(classDataOff, classDefsOff + 24);
  dex.writeUInt32LE(0, classDefsOff + 28); // static_values_off

  // Copy data section blocks
  let writePos = dataStartOff;
  for (const b of typeListBuffers) {
    b.copy(dex, writePos);
    writePos += b.length;
  }
  initCodePadded.copy(dex, initCodeOff);
  onCreateCodePadded.copy(dex, onCreateCodeOff);
  stringDataBuffers.forEach((b, i) => b.copy(dex, stringDataOffs[i]));
  classDataBuf.copy(dex, classDataOff);
  mapListBuf.copy(dex, mapOff);

  // Compute SHA-1 signature over bytes [32..]
  const sha1 = crypto.createHash('sha1').update(dex.subarray(32)).digest();
  sha1.copy(dex, 12);

  // Compute Adler-32 checksum over bytes [12..]
  const adler32 = (buf: Buffer): number => {
    let a = 1;
    let b = 0;
    const MOD = 65521;
    for (let i = 0; i < buf.length; i++) {
      a = (a + buf[i]) % MOD;
      b = (b + a) % MOD;
    }
    return ((b << 16) | a) >>> 0;
  };
  dex.writeUInt32LE(adler32(dex.subarray(12)), 8);

  return dex;
}
