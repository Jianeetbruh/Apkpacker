export function BuildGuideView() {
  return (
    <div className="max-w-4xl space-y-8">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl [text-wrap:balance]">
          How ZIP to APK Conversion Works
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-slate-600">
          An Android APK is a specialized ZIP container with strict binary manifest formatting,
          4-byte boundary alignment on uncompressed assets, and cryptographic signature blocks.
        </p>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white divide-y divide-slate-200">
        <section className="p-6">
          <h2 className="font-display text-base font-semibold text-slate-900">
            01. Web App Bundles (index.html ZIPs)
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-slate-600">
            When you upload a <span className="font-mono text-xs">.zip</span> containing an{' '}
            <span className="font-mono text-xs">index.html</span> entry point (at root or inside{' '}
            <span className="font-mono text-xs">dist/</span>,{' '}
            <span className="font-mono text-xs">build/</span>, or{' '}
            <span className="font-mono text-xs">www/</span>), ApkPacker packages your files into{' '}
            <span className="font-mono text-xs">assets/www/</span> and generates:
          </p>
          <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm text-slate-600">
            <li>
              A compiled binary <span className="font-mono text-xs">AndroidManifest.xml</span>{' '}
              (AXML format) with your Package ID, version numbers, SDK levels, and{' '}
              <span className="font-mono text-xs">INTERNET</span> permission.
            </li>
            <li>
              A Dalvik <span className="font-mono text-xs">classes.dex</span> bytecode launcher
              activity hosting a fullscreen Android <span className="font-mono text-xs">WebView</span>{' '}
              with JavaScript and DOM Storage enabled.
            </li>
            <li>
              A compiled <span className="font-mono text-xs">resources.arsc</span> resource table
              mapping your application title and launcher icon.
            </li>
          </ul>
        </section>

        <section className="p-6">
          <h2 className="font-display text-base font-semibold text-slate-900">
            02. Unpacked Android Archives & Split Bundles
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-slate-600">
            If your archive already contains compiled Android files (binary{' '}
            <span className="font-mono text-xs">AndroidManifest.xml</span>,{' '}
            <span className="font-mono text-xs">classes.dex</span>,{' '}
            <span className="font-mono text-xs">resources.arsc</span>) or split APKs inside a{' '}
            <span className="font-mono text-xs">.xapk</span> /{' '}
            <span className="font-mono text-xs">.apks</span> container, ApkPacker flattens any
            wrapper folder, stores <span className="font-mono text-xs">resources.arsc</span> and
            media uncompressed at 4-byte aligned offsets (4096-byte for native{' '}
            <span className="font-mono text-xs">.so</span> libraries), and re-signs with both JAR v1
            and APK Signature Scheme v2.
          </p>
        </section>

        <section className="p-6">
          <h2 className="font-display text-base font-semibold text-slate-900">
            03. Installing Your Signed APK via ADB
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-slate-600">
            Verify the signature and install directly onto an Android device or emulator with
            Android Debug Bridge:
          </p>
          <pre className="mt-3 overflow-x-auto rounded-lg border border-slate-200 bg-slate-50 p-4 font-mono text-xs text-slate-800">
            {`apksigner verify --verbose your-app.apk\nadb install -r your-app.apk`}
          </pre>
        </section>

        <section className="p-6">
          <h2 className="font-display text-base font-semibold text-slate-900">
            04. Raw Android Studio / Gradle Source Projects
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-slate-600">
            Archives containing only uncompiled <span className="font-mono text-xs">.java</span>,{' '}
            <span className="font-mono text-xs">.kt</span>, or{' '}
            <span className="font-mono text-xs">build.gradle</span> files cannot be converted
            without compiling Dalvik bytecode via Android SDK (<span className="font-mono text-xs">./gradlew assembleRelease</span>).
            Export a compiled APK archive or build your web frontend into a{' '}
            <span className="font-mono text-xs">dist/</span> bundle before uploading.
          </p>
        </section>
      </div>
    </div>
  );
}
