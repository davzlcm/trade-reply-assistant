import { spawnSync } from 'node:child_process'
import { rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const root = new URL('../', import.meta.url)
const apk = new URL('src-tauri/gen/android/app/build/outputs/apk/universal/debug/app-universal-debug.apk', root)
const require = createRequire(import.meta.url)

// Recreate the archive so incremental packaging cannot retain orphaned native library bytes.
rmSync(apk, { force: true })

const result = spawnSync(process.execPath, [
  require.resolve('@tauri-apps/cli/tauri.js'), 'android', 'build', '--debug', '--apk', '--target', 'aarch64', '--ci',
], {
  cwd: fileURLToPath(root),
  stdio: 'inherit',
  env: {
    ...process.env,
    CARGO_PROFILE_DEV_DEBUG: process.env.CARGO_PROFILE_DEV_DEBUG ?? '0',
    CARGO_PROFILE_DEV_STRIP: process.env.CARGO_PROFILE_DEV_STRIP ?? 'symbols',
  },
})

if (result.error) throw result.error
process.exitCode = result.status ?? 1
