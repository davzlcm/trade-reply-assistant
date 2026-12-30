import { spawnSync } from 'node:child_process'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const releaseDir = path.join(projectRoot, 'release')
const targetTriple = process.env.TRADE_REPLY_TARGET_TRIPLE || ''
const tauriReleaseDir = targetTriple
  ? path.join(projectRoot, 'src-tauri', 'target', targetTriple, 'release')
  : path.join(projectRoot, 'src-tauri', 'target', 'release')
const packageJson = JSON.parse(fs.readFileSync(path.join(projectRoot, 'package.json'), 'utf8'))
const version = packageJson.version
const sourceExe = path.join(tauriReleaseDir, 'TradeReplyAssistant.exe')
const webviewLoader = path.join(tauriReleaseDir, 'WebView2Loader.dll')
const nsisDir = path.join(tauriReleaseDir, 'bundle', 'nsis')

assert.ok(fs.existsSync(sourceExe), `Tauri release executable not found: ${sourceExe}`)
assert.equal(
  JSON.parse(fs.readFileSync(path.join(projectRoot, 'src-tauri', 'tauri.conf.json'), 'utf8')).version,
  version,
  'package.json and src-tauri/tauri.conf.json versions must match',
)

let installerCandidates = []
if (fs.existsSync(nsisDir)) {
  installerCandidates = fs
    .readdirSync(nsisDir)
    .filter((name) => name.toLowerCase().endsWith('.exe') && !/uninstall/i.test(name))
    .map((name) => path.join(nsisDir, name))
    .sort((left, right) => fs.statSync(right).mtimeMs - fs.statSync(left).mtimeMs)
}

const needsLoader = fs.existsSync(webviewLoader)
const portableExeName = `TradeReplyAssistant-${version}-portable.exe`
const portableZipName = `TradeReplyAssistant-${version}-portable.zip`
const installerName = `TradeReplyAssistant-${version}-x64-setup.exe`
fs.mkdirSync(releaseDir, { recursive: true })

// Remove obsolete Electron artifacts and older Tauri versions so the release
// directory contains only the current version.
for (const entry of fs.readdirSync(releaseDir)) {
  const target = path.join(releaseDir, entry)
  const isOlderPortableExe =
    /^TradeReplyAssistant-.*-portable\.exe$/i.test(entry) && (needsLoader || entry !== portableExeName)
  const isOlderPortableZip =
    /^TradeReplyAssistant-.*-portable\.zip$/i.test(entry) && (!needsLoader || entry !== portableZipName)
  const isOlderInstaller = /^TradeReplyAssistant-.*-(x64-)?setup\.exe$/i.test(entry) && entry !== installerName
  const isOldLoaderCopy = entry === 'WebView2Loader.dll'
  if (entry === 'win-unpacked' || entry === 'builder-debug.yml') {
    fs.rmSync(target, { recursive: true, force: true })
  } else if (isOlderPortableExe || isOlderPortableZip || isOlderInstaller || isOldLoaderCopy) {
    fs.rmSync(target, { force: true })
  }
}

let portableArtifactPath
if (needsLoader) {
  // GNU builds link WebView2Loader.dll dynamically. Ship a ZIP so the two files
  // stay together; MSVC builds statically link the loader and remain single-file.
  const stagingDir = path.join(releaseDir, '.portable-staging')
  fs.rmSync(stagingDir, { recursive: true, force: true })
  fs.mkdirSync(stagingDir, { recursive: true })
  fs.copyFileSync(sourceExe, path.join(stagingDir, 'TradeReplyAssistant.exe'))
  fs.copyFileSync(webviewLoader, path.join(stagingDir, 'WebView2Loader.dll'))
  portableArtifactPath = path.join(releaseDir, portableZipName)
  const zipped = spawnSync(
    'tar.exe',
    ['-a', '-c', '-f', portableArtifactPath, '-C', stagingDir, 'TradeReplyAssistant.exe', 'WebView2Loader.dll'],
    { encoding: 'utf8', windowsHide: true },
  )
  fs.rmSync(stagingDir, { recursive: true, force: true })
  assert.equal(zipped.status, 0, `Could not create portable ZIP: ${(zipped.stderr || zipped.stdout || '').trim()}`)
} else {
  portableArtifactPath = path.join(releaseDir, portableExeName)
  fs.copyFileSync(sourceExe, portableArtifactPath)
}

const installerPath = installerCandidates.length > 0 ? path.join(releaseDir, installerName) : null
if (installerPath) {
  fs.copyFileSync(installerCandidates[0], installerPath)
}

function runIcacls(args, label) {
  const result = spawnSync('icacls', args, { encoding: 'utf8', windowsHide: true })
  if (result.status !== 0) {
    console.warn(`[finalize] ${label} skipped/failed: ${(result.stderr || result.stdout || '').trim()}`)
  }
}

if (process.platform === 'win32') {
  const aclTargets = [[portableArtifactPath, `portable (${path.basename(portableArtifactPath)})`]]
  if (installerPath) aclTargets.push([installerPath, `installer (${installerName})`])
  for (const [filePath, label] of aclTargets) {
    runIcacls([filePath, '/setintegritylevel', 'Medium'], `${label} integrity level`)
    runIcacls([filePath, '/grant', '*S-1-15-2-2:(RX)'], `${label} AppContainer read/execute ACL`)
  }
}

function sha256(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex')
}

const checksumTargets = [portableArtifactPath]
if (installerPath) checksumTargets.push(installerPath)
const lines = checksumTargets.map(
  (filePath) => `${sha256(filePath)}  ${path.relative(releaseDir, filePath).replace(/\\/g, '/')}`,
)
fs.writeFileSync(path.join(releaseDir, 'SHA256SUMS.txt'), `${lines.join('\n')}\n`, 'utf8')
console.log(`[finalize] target: ${targetTriple || 'x86_64-pc-windows-msvc'}`)
console.log(`[finalize] portable: ${path.basename(portableArtifactPath)} (${(fs.statSync(portableArtifactPath).size / 1024 / 1024).toFixed(2)} MB)`)
if (installerPath) {
  console.log(`[finalize] installer: ${installerName} (${(fs.statSync(installerPath).size / 1024 / 1024).toFixed(2)} MB)`)
} else {
  console.log('[finalize] installer: none produced')
}
console.log(`[finalize] wrote ${checksumTargets.length} checksum(s) to release/SHA256SUMS.txt`)
