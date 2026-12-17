const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const projectRoot = path.resolve(__dirname, '../..')
const outputDirectory = path.resolve(
  process.env.CHERRY_DEV_PORTABLE_OUTPUT_DIR || path.join(projectRoot, '.context/cherry-electron-dev/package-build')
)
const userDataDirectory = path.join(projectRoot, '.context/cherry-electron-dev/package/data')
const databasePath = path.join(userDataDirectory, 'Data/cherrystudio.sqlite')
const bootConfigPath = path.join(os.homedir(), '.cherrystudio/boot-config.json')
const normalizedPortableExecutable = path.join(outputDirectory, 'cherry-studio-portable.exe')
// `electron-builder` also writes the unpacked tree; it launches without the NSIS
// extraction delay, so its own executable must resolve the same development data.
const normalizedUnpackedExecutable = path.join(outputDirectory, 'win-unpacked', 'Cherry Studio.exe')

if (!fs.existsSync(databasePath)) {
  throw new Error(`The existing development database was not found: ${databasePath}`)
}

const config = fs.existsSync(bootConfigPath) ? JSON.parse(fs.readFileSync(bootConfigPath, 'utf8')) : {}
const mappings = config['app.user_data_path'] ?? {}
const executablePaths = [normalizedPortableExecutable, normalizedUnpackedExecutable]
for (const executablePath of executablePaths) {
  const existing = mappings[executablePath]
  if (existing && path.resolve(existing) !== path.resolve(userDataDirectory)) {
    throw new Error(`A different userData directory is already configured for ${executablePath}`)
  }
}

config['app.user_data_path'] = {
  ...mappings,
  ...Object.fromEntries(executablePaths.map((executablePath) => [executablePath, userDataDirectory]))
}
fs.mkdirSync(path.dirname(bootConfigPath), { recursive: true })
const temporaryPath = `${bootConfigPath}.${process.pid}.tmp`
fs.writeFileSync(temporaryPath, `${JSON.stringify(config, null, 2)}\n`, 'utf8')
fs.renameSync(temporaryPath, bootConfigPath)
