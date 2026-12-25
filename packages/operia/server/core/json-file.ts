import fs from 'node:fs'

// Petit fichier JSON du workspace, lu à chaque appel de l'API : gardé en mémoire et relu
// quand il change (autre serveur sur le même workspace, modification ou suppression à la main).
export function jsonFile<T>(file: () => string, read: (content: string | null) => { value: T, save?: boolean }) {
  let cached: { value: T, at: number | undefined } | null = null

  function save(value: T): void {
    const target = file()
    const temp = `${target}.${process.pid}.tmp`
    fs.writeFileSync(temp, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 })
    fs.renameSync(temp, target)
    cached = { value, at: fs.statSync(target).mtimeMs }
  }

  function load(): T {
    const target = file()
    const at = fs.statSync(target, { throwIfNoEntry: false })?.mtimeMs
    if (cached && cached.at === at) return cached.value
    const result = read(at === undefined ? null : fs.readFileSync(target, 'utf8'))
    if (result.save) save(result.value)
    else cached = { value: result.value, at }
    return result.value
  }

  return { load, save }
}
