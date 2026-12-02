import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import JSZip from 'jszip';
import multer from 'multer';
import { buildResourcesArsc } from './server/apk/arsc.ts';
import { buildBinaryAndroidManifest } from './server/apk/axml.ts';
import { convertZipToApk } from './server/apk/converter.ts';
import { buildWebViewClassesDex } from './server/apk/dex.ts';
import { generateDefaultLauncherIcon } from './server/apk/png.ts';
import { inspectArchiveBuffer } from './server/apk/zipAlignAndSign.ts';

interface StoredBuild {
  id: string;
  filename: string;
  buffer: Buffer;
  createdAt: string;
}

const MAX_STORED_BUILDS = 12;
const buildStore = new Map<string, StoredBuild>();

function saveBuild(filename: string, buffer: Buffer): string {
  const id = crypto.randomUUID();
  buildStore.set(id, {
    id,
    filename,
    buffer,
    createdAt: new Date().toISOString(),
  });
  while (buildStore.size > MAX_STORED_BUILDS) {
    const oldestKey = buildStore.keys().next().value;
    if (oldestKey) buildStore.delete(oldestKey);
    else break;
  }
  return id;
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 80 * 1024 * 1024, // 80 MB max
  },
});

async function createSampleWebBundleZip(): Promise<Buffer> {
  const zip = new JSZip();
  zip.file(
    'index.html',
    `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>FieldTimer Pocket</title>
  <link rel="stylesheet" href="styles.css" />
</head>
<body>
  <main class="shell">
    <h1>FieldTimer</h1>
    <p class="subtitle">Offline-ready interval stopwatch packaged via ApkPacker.</p>
    <div id="clock" class="clock">00:00.0</div>
    <div class="actions">
      <button id="toggle">Start</button>
      <button id="reset" class="secondary">Reset</button>
    </div>
  </main>
  <script src="app.js"></script>
</body>
</html>
`
  );
  zip.file(
    'styles.css',
    `body {
  margin: 0;
  font-family: system-ui, -apple-system, sans-serif;
  background: #0f172a;
  color: #f8fafc;
  display: grid;
  place-items: center;
  min-height: 100vh;
}
.shell {
  text-align: center;
  padding: 2rem;
  max-width: 340px;
}
h1 { margin: 0 0 0.5rem; font-size: 1.75rem; }
.subtitle { margin: 0 0 2rem; color: #94a3b8; font-size: 0.9rem; }
.clock {
  font-variant-numeric: tabular-nums;
  font-size: 3rem;
  font-weight: 700;
  margin-bottom: 1.5rem;
}
.actions { display: flex; gap: 0.75rem; justify-content: center; }
button {
  border: none;
  border-radius: 0.5rem;
  padding: 0.75rem 1.5rem;
  font-size: 1rem;
  font-weight: 600;
  background: #16a34a;
  color: #ffffff;
}
button.secondary { background: #334155; }
`
  );
  zip.file(
    'app.js',
    `let running = false;
let elapsed = 0;
let lastTick = 0;
const clockEl = document.getElementById('clock');
const toggleBtn = document.getElementById('toggle');
const resetBtn = document.getElementById('reset');

function render() {
  const mins = String(Math.floor(elapsed / 60000)).padStart(2, '0');
  const secs = String(Math.floor((elapsed % 60000) / 1000)).padStart(2, '0');
  const tenths = Math.floor((elapsed % 1000) / 100);
  clockEl.textContent = mins + ':' + secs + '.' + tenths;
}

function tick(now) {
  if (!running) return;
  elapsed += now - lastTick;
  lastTick = now;
  render();
  requestAnimationFrame(tick);
}

toggleBtn.addEventListener('click', () => {
  running = !running;
  toggleBtn.textContent = running ? 'Pause' : 'Start';
  if (running) {
    lastTick = performance.now();
    requestAnimationFrame(tick);
  }
});

resetBtn.addEventListener('click', () => {
  running = false;
  elapsed = 0;
  toggleBtn.textContent = 'Start';
  render();
});
`
  );
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

async function createSampleAndroidArchiveZip(): Promise<Buffer> {
  const pkg = 'com.sample.notesarchive';
  const { buffer: arscBuf, iconResId, appNameResId } = buildResourcesArsc(pkg, 'Notes Archive');
  const manifestBuf = buildBinaryAndroidManifest({
    packageName: pkg,
    versionCode: 4,
    versionName: '1.4.0',
    minSdkVersion: 24,
    targetSdkVersion: 34,
    appNameResId,
    iconResId,
    cleartextTraffic: true,
  });
  const dexBuf = buildWebViewClassesDex(pkg);
  const iconBuf = generateDefaultLauncherIcon('Notes Archive');

  const zip = new JSZip();
  const root = zip.folder('notes-archive-unpacked')!;
  root.file('AndroidManifest.xml', manifestBuf);
  root.file('classes.dex', dexBuf);
  root.file('resources.arsc', arscBuf);
  root.file('res/mipmap-xxhdpi-v4/ic_launcher.png', iconBuf);
  root.file(
    'assets/www/index.html',
    '<!doctype html><html><body><h1>Notes Archive</h1><p>Repackaged Android archive.</p></body></html>'
  );

  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.use(express.json({ limit: '2mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.get('/api/icon-preview', (req, res) => {
    const appName = typeof req.query.appName === 'string' && req.query.appName.trim()
      ? req.query.appName.trim()
      : 'My App';
    const png = generateDefaultLauncherIcon(appName);
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Cache-Control', 'no-store');
    res.send(png);
  });

  app.get('/api/samples/:kind', async (req, res) => {
    try {
      const kind = req.params.kind;
      if (kind === 'web-bundle') {
        const buf = await createSampleWebBundleZip();
        res.setHeader('Content-Type', 'application/zip');
        res.setHeader('Content-Disposition', 'attachment; filename="fieldtimer-webapp.zip"');
        res.send(buf);
        return;
      }
      if (kind === 'android-archive') {
        const buf = await createSampleAndroidArchiveZip();
        res.setHeader('Content-Type', 'application/zip');
        res.setHeader('Content-Disposition', 'attachment; filename="notes-android-archive.zip"');
        res.send(buf);
        return;
      }
      res.status(404).json({ error: 'Unknown sample type' });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to generate sample' });
    }
  });

  app.post('/api/inspect', upload.single('file'), async (req, res) => {
    try {
      if (!req.file) {
        res.status(400).json({ error: 'No archive file uploaded.' });
        return;
      }
      const report = await inspectArchiveBuffer(req.file.buffer);
      res.json({
        filename: req.file.originalname,
        fileSize: req.file.size,
        report,
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Could not parse ZIP/APK archive.',
      });
    }
  });

  app.post(
    '/api/convert',
    upload.fields([
      { name: 'file', maxCount: 1 },
      { name: 'icon', maxCount: 1 },
    ]),
    async (req, res) => {
      try {
        const files = req.files as Record<string, Express.Multer.File[]> | undefined;
        const archiveFile = files?.file?.[0];
        if (!archiveFile) {
          res.status(400).json({ error: 'No .zip archive file uploaded.' });
          return;
        }
        const iconFile = files?.icon?.[0];

        const body = req.body as Record<string, string | undefined>;
        const parseBool = (val: string | undefined, fallback: boolean): boolean => {
          if (val === undefined) return fallback;
          return val === 'true' || val === '1';
        };
        const parseNum = (val: string | undefined, fallback: number): number => {
          const n = Number(val);
          return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
        };

        const result = await convertZipToApk({
          zipBuffer: archiveFile.buffer,
          originalFilename: archiveFile.originalname,
          appName: (body.appName || 'My Android App').trim(),
          packageName: (body.packageName || 'com.example.webapp').trim(),
          versionCode: parseNum(body.versionCode, 1),
          versionName: (body.versionName || '1.0.0').trim(),
          minSdkVersion: parseNum(body.minSdkVersion, 24),
          targetSdkVersion: parseNum(body.targetSdkVersion, 34),
          zipAlign: parseBool(body.zipAlign, true),
          signV1: parseBool(body.signV1, true),
          signV2: parseBool(body.signV2, true),
          flattenRootFolder: parseBool(body.flattenRootFolder, true),
          stripMetaInf: parseBool(body.stripMetaInf, true),
          certCommonName: (body.certCommonName || 'ApkPacker Release').trim(),
          certOrganization: (body.certOrganization || 'ApkPacker').trim(),
          customCertPem: body.customCertPem,
          customKeyPem: body.customKeyPem,
          customIconPng: iconFile?.buffer,
        });

        const buildId = saveBuild(result.outputFilename, result.apkBuffer);
        const outputInspection = await inspectArchiveBuffer(result.apkBuffer);

        res.json({
          buildId,
          downloadUrl: `/api/builds/${buildId}/download`,
          outputFilename: result.outputFilename,
          mode: result.mode,
          resolvedPackageName: result.resolvedPackageName,
          resolvedAppName: result.resolvedAppName,
          resolvedVersionName: result.resolvedVersionName,
          resolvedVersionCode: result.resolvedVersionCode,
          verification: result.verification,
          outputInspection,
          warnings: result.warnings,
        });
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'APK conversion failed.',
        });
      }
    }
  );

  app.get('/api/builds/:id/download', (req, res) => {
    const item = buildStore.get(req.params.id);
    if (!item) {
      res.status(404).json({ error: 'Build artifact expired or not found.' });
      return;
    }
    const safeFilename = item.filename.replace(/["\r\n]/g, '_');
    res.setHeader('Content-Type', 'application/vnd.android.package-archive');
    res.setHeader('Content-Disposition', `attachment; filename="${safeFilename}"`);
    res.setHeader('Content-Length', String(item.buffer.length));
    res.send(item.buffer);
  });

  // Mount Vite middleware in dev or serve static dist in production
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`ApkPacker server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
