/**
 * From repo root run pnpm --filter @novacart/mobile release with ANDROID_HOME
 * and JAVA_HOME set. Requires the installed Android SDK, JDK 17, Node 22.6+
 * and unzip. Generates an arm64 release using Expo's default debug signing key.
 */
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
  renameSync,
} from 'node:fs'
import { networkInterfaces, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

function required(key: string, child: string) {
  const value = process.env[key]
  if (!value || !existsSync(join(value, child)))
    throw Error('Set ' + key + ' to a directory containing ' + child)
  return value
}
const sdk = required('ANDROID_HOME', 'build-tools')
required('JAVA_HOME', 'bin/java')
const tools = join(sdk, 'build-tools')
const version = readdirSync(tools)
  .filter((v) => existsSync(join(tools, v, 'apksigner')))
  .sort((a, b) => b.localeCompare(a, 'en', { numeric: true }))[0]
if (!version) throw Error('Android build-tools must include apksigner')
const temp = mkdtempSync(join(tmpdir(), 'novacart-'))
const init = join(temp, 'paths.gradle')
const apk = resolve('android/app/build/outputs/apk/release/app-release.apk')
const destination = resolve('../../builds/novacart.apk')
Object.assign(process.env, { EXPO_NO_DOTENV: '1', EXPO_NO_TELEMETRY: '1', NODE_ENV: 'production' })
function run(cmd: string, args: string[], cwd = '.') {
  execFileSync(cmd, args, { cwd, stdio: 'inherit' })
}
function scan() {
  const addresses = Object.values(networkInterfaces()).flatMap(
    (list) => list?.filter((a) => !a.internal).map((a) => a.address) ?? [],
  )
  const patterns = ['gsk_', '/Users/', '/home/', ...addresses].flatMap((value) => [
    Buffer.from(value),
    Buffer.from(value, 'utf16le'),
  ])
  // Resource names can differ only by case. Stream every entry without
  // extracting onto a case-insensitive filesystem that could drop a file.
  const data = execFileSync('unzip', ['-p', apk], { maxBuffer: 256 * 1024 * 1024 })
  if (patterns.some((p) => data.includes(p)))
    throw Error('APK contains a key prefix, user path or host address')
  console.log('No key prefix, user paths or host addresses found.')
}
try {
  writeFileSync(
    init,
    `
allprojects {
  ['com.android.application','com.android.library'].each { id ->
    pluginManager.withPlugin(id) {
      androidComponents.finalizeDsl { dsl ->
        dsl.defaultConfig.externalNativeBuild.cmake.cppFlags.add("-ffile-prefix-map=" + System.getProperty('user.home') + "=/build")
      }
    }
  }
}
`,
  )
  run('pnpm', ['exec', 'expo', 'prebuild', '--platform', 'android', '--no-install'])
  run(
    './gradlew',
    [
      ':app:assembleRelease',
      '-I',
      init,
      '-PreactNativeDevServerIp=localhost',
      '-PreactNativeArchitectures=arm64-v8a',
      '-Pandroid.builder.sdkDownload=false',
      '--max-workers=5',
    ],
    'android',
  )
  run(join(tools, version, 'apksigner'), ['verify', '--verbose', '--print-certs', apk])
  const entries = execFileSync('unzip', ['-Z1', apk], { encoding: 'utf8' }).split('\n')
  if (!entries.includes('assets/index.android.bundle')) throw Error('Missing JS bundle')
  scan()
  // Replace the previous build only after all checks succeed.
  mkdirSync('../../builds', { recursive: true })
  const data = readFileSync(apk)
  writeFileSync(destination + '.tmp', data)
  renameSync(destination + '.tmp', destination)
  console.log(destination, data.length, 'bytes', createHash('sha256').update(data).digest('hex'))
} finally {
  rmSync(temp, { recursive: true, force: true })
}
