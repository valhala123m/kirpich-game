// Генерирует CycloneDX SBOM, SHA256SUMS.txt и локальный провенанс-манифест.
// Это НЕ подписанная SLSA-аттестация: доверенную аттестацию добавляет release.yml
// через actions/attest-build-provenance при наличии GitHub-репозитория и OIDC.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
const program = readFileSync(join(root, 'desktop/src/Program.cs'), 'utf8');
const versionMatch = /AssemblyInformationalVersion\("([^"]+)"\)/.exec(program);
if (!versionMatch) throw new Error('AssemblyInformationalVersion not found');
const version = versionMatch[1];
const exe = join(dist, 'Кирпич.exe');
const zip = join(dist, `Кирпич-v${version}.zip`);
const nupkg = join(root, 'desktop/vendor/webview2.nupkg');
for (const p of [exe, zip, nupkg]) if (!existsSync(p)) throw new Error('Нет файла: ' + p);

const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');
const fileSha = (p, alg = 'sha256', enc = 'hex') => createHash(alg).update(readFileSync(p)).digest(enc);
const toPosix = (p) => p.replace(/\\/g, '/');

function git(args, fallback = '') {
  try { return execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); }
  catch (e) { return fallback; }
}
// В ограниченной песочнице Node не всегда может запустить git.exe. Читаем HEAD
// напрямую из .git (это не влияет на доверенную аттестацию в GitHub Actions).
function readHeadDirect() {
  try {
    const gitDir = join(root, '.git');
    const head = readFileSync(join(gitDir, 'HEAD'), 'utf8').trim();
    if (/^[a-f0-9]{40}$/.test(head)) return head;
    if (head.startsWith('ref: ')) {
      const refPath = head.slice(5);
      try { return readFileSync(join(gitDir, refPath), 'utf8').trim(); } catch (e) { /* packed refs */ }
      try {
        const packed = readFileSync(join(gitDir, 'packed-refs'), 'utf8');
        const m = new RegExp('^([a-f0-9]{40}) ' + refPath.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$', 'm').exec(packed);
        if (m) return m[1];
      } catch (e) { /* ignore */ }
    }
  } catch (e) { /* ignore */ }
  return 'unknown';
}
let commit = git(['rev-parse', 'HEAD'], '');
if (!/^[a-f0-9]{40}$/.test(commit)) commit = readHeadDirect();
const dirtyStatus = git(['status', '--porcelain'], null);
const dirty = dirtyStatus === null ? (process.env.KIRPICH_DIRTY || 'unknown') : (dirtyStatus || 'clean');
const generatedAt = new Date().toISOString();
const exeSha = fileSha(exe);
const zipSha = fileSha(zip);
const sdkSha512 = fileSha(nupkg, 'sha512', 'base64');
const sdkSha512Hex = fileSha(nupkg, 'sha512', 'hex');
const sdkSha256 = fileSha(nupkg);

const sources = [
  'index.html', 'style.css', 'game.js', 'analytics.js', 'analytics-config.js',
  'analytics/server.mjs', 'desktop/src/Program.cs', 'desktop/build.ps1', 'desktop/make-icon.mjs',
  'tests/cdp.mjs', 'tools/release-manifest.mjs', 'release/guide.txt'
].filter((p) => existsSync(join(root, p)));
const sourceHashes = Object.fromEntries(sources.map((p) => [toPosix(p), fileSha(join(root, p))]));

const sbom = {
  bomFormat: 'CycloneDX',
  specVersion: '1.5',
  serialNumber: 'urn:uuid:' + (await import('node:crypto')).randomUUID(),
  version: 1,
  metadata: {
    timestamp: generatedAt,
    tools: [{ vendor: 'Kirpich project', name: 'tools/release-manifest.mjs', version: '1.0.0' }],
    component: {
      type: 'application',
      'bom-ref': `kirpich-game@${version}`,
      name: 'Кирпич, который научился летать',
      version,
      description: 'Браузерная аркада + Windows-обёртка WebView2. Runtime-зависимостей npm нет.',
      hashes: [{ alg: 'SHA-256', content: exeSha }],
      properties: [
        { name: 'kirpich:runtimeDependencies', value: 'none (vanilla HTML/CSS/JS + Canvas 2D + Web Audio)' },
        { name: 'kirpich:sourceCommit', value: commit }
      ]
    }
  },
  components: [
    {
      type: 'library',
      'bom-ref': 'nuget:Microsoft.Web.WebView2@1.0.4402.50',
      name: 'Microsoft.Web.WebView2',
      version: '1.0.4402.50',
      purl: 'pkg:nuget/Microsoft.Web.WebView2@1.0.4402.50',
      scope: 'required',
      description: 'SDK, встраиваемый в Кирпич.exe при сборке (managed DLL + WebView2Loader).',
      hashes: [
        { alg: 'SHA-512', content: sdkSha512Hex },
        { alg: 'SHA-256', content: sdkSha256 }
      ],
      properties: [{ name: 'kirpich:nugetSha512Base64', value: sdkSha512 }]
    },
    {
      type: 'framework',
      'bom-ref': 'system:Microsoft.Edge.WebView2.Runtime',
      name: 'Microsoft Edge WebView2 Runtime',
      version: 'system-installed (range unknown)',
      scope: 'optional',
      description: 'Системный компонент Windows; не входит в архив. При отсутствии .exe предлагает запуск в браузере.'
    },
    {
      type: 'framework',
      'bom-ref': 'system:.NETFramework',
      name: '.NET Framework 4.x (csc.exe)',
      version: '4.x (system)',
      scope: 'build',
      description: 'Компилятор, уже установленный в Windows; не распространяется в архиве.'
    }
  ],
  dependencies: [
    {
      ref: `kirpich-game@${version}`,
      dependsOn: ['nuget:Microsoft.Web.WebView2@1.0.4402.50', 'system:Microsoft.Edge.WebView2.Runtime']
    }
  ]
};

const sbomText = JSON.stringify(sbom, null, 2) + '\n';
const provenance = {
  _type: 'https://slsa.dev/provenance/v1',
  _comment: 'LOCAL UNSIGNED PROVENANCE. This file is metadata produced by tools/release-manifest.mjs, not a SLSA attestation. A signed attestation is added by .github/workflows/release.yml via actions/attest-build-provenance.',
  subject: [
    { name: 'Кирпич.exe', digest: { sha256: exeSha } },
    { name: `Кирпич-v${version}.zip`, digest: { sha256: zipSha } },
    { name: 'sbom.cdx.json', digest: { sha256: sha256(Buffer.from(sbomText, 'utf8')) } }
  ],
  buildDefinition: {
    buildType: 'https://kirpich.local/build/local-windows-powershell-v1',
    externalParameters: {
      version,
      source: { gitCommit: commit, gitDirty: dirty === 'clean' ? 'no' : dirty, repository: 'local (no remote configured at generation time)' },
      builder: { node: process.version, platform: process.platform, arch: process.arch, script: 'desktop/build.ps1 -> csc.exe' }
    },
    internalParameters: { exePath: 'dist/Кирпич.exe', exeBytes: statSync(exe).size, zipPath: `dist/Кирпич-v${version}.zip`, zipBytes: statSync(zip).size },
    resolvedDependencies: [
      { uri: 'pkg:nuget/Microsoft.Web.WebView2@1.0.4402.50', digest: { sha512: sdkSha512Hex } },
      { uri: 'system:Microsoft.Edge.WebView2.Runtime', digest: { sha256: 'not-a-file; system-installed' } }
    ]
  },
  runDetails: {
    builder: { id: 'local-windows-powershell' },
    metadata: { invocationId: (await import('node:crypto')).randomUUID(), startedOn: generatedAt }
  },
  isAttested: false
};

const provText = JSON.stringify(provenance, null, 2) + '\n';
writeFileSync(join(dist, 'sbom.cdx.json'), sbomText, 'utf8');
writeFileSync(join(dist, 'provenance.json'), provText, 'utf8');
const sums = [
  [exeSha, 'Кирпич.exe'],
  [zipSha, `Кирпич-v${version}.zip`],
  [sha256(Buffer.from(sbomText, 'utf8')), 'sbom.cdx.json'],
  [sha256(Buffer.from(provText, 'utf8')), 'provenance.json']
].map(([h, n]) => `${h}  ${n}`).join('\n') + '\n';
writeFileSync(join(dist, 'SHA256SUMS.txt'), sums, 'utf8');

console.log(`Manifest for ${version}: exe sha256=${exeSha}; zip sha256=${zipSha}`);
console.log(`Source files hashed: ${sources.length}; git commit=${commit}; dirty=${dirty}`);
console.log('Written dist/SHA256SUMS.txt, dist/sbom.cdx.json, dist/provenance.json (LOCAL, UNSIGNED).');
