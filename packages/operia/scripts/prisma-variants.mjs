// Variantes du schéma Prisma pour PostgreSQL et MySQL / MariaDB.
//
// prisma/schema.prisma (SQLite) reste la seule source. Ce module en déduit :
//   - un schéma par base, avec un client Prisma généré pour chacune
//     (server/generated/prisma-<base>) ;
//   - l'ordre des tables pour copier les données d'une base à l'autre
//     (server/generated/models.ts : les tables référencées d'abord).
//
// Lancé seul (pnpm generate), il écrit ces fichiers dans server/generated.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
export const SOURCE = path.join(root, 'prisma', 'schema.prisma')
export const DIALECTS = ['postgresql', 'mysql']

// MySQL : un champ texte indexé reste un VARCHAR (191 caractères par défaut, la
// limite historique des index en utf8mb4). Ces champs peuvent être plus longs.
const MYSQL_VARCHAR = { 'Entity.name': 255, 'MemoryChunk.ref': 255 }

/** Lecture minimale du schéma : modèles, champs, clés et index. */
export function parseSchema(text) {
  const models = []
  let current = null
  for (const [index, raw] of text.split('\n').entries()) {
    const line = raw.replace(/\/\/.*$/, '').trim()
    const open = line.match(/^model\s+(\w+)\s*\{$/)
    if (open) {
      current = { name: open[1], fields: [], indexed: new Set(), id: [], depends: new Set() }
      models.push(current)
      continue
    }
    if (!current) continue
    if (line === '}') {
      current = null
      continue
    }
    const block = line.match(/^@@(id|unique|index)\(\[([^\]]*)\]/)
    if (block) {
      const fields = block[2].split(',').map(f => f.trim().replace(/\(.*$/, '')).filter(Boolean)
      for (const field of fields) current.indexed.add(field)
      if (block[1] === 'id') current.id = fields
      continue
    }
    const field = line.match(/^(\w+)\s+(\w+)(\[\])?(\?)?\s*(.*)$/)
    if (!field) continue
    const [, name, type, list, optional, attrs] = field
    current.fields.push({ name, type, list: Boolean(list), optional: Boolean(optional), attrs, line: index })
    if (/@id\b/.test(attrs)) current.id = [name]
    if (/@unique\b/.test(attrs)) current.indexed.add(name)
    const relation = attrs.match(/@relation\([^)]*fields:\s*\[([^\]]*)\]/)
    if (relation) {
      for (const key of relation[1].split(',').map(f => f.trim())) current.indexed.add(key)
      if (type !== current.name) current.depends.add(type)
    }
  }
  return models
}

/** Schéma pour une autre base : même modèle de données, types adaptés. */
export function variantSchema(text, dialect, output) {
  const models = parseSchema(text)
  const lines = text.split('\n')
  if (dialect === 'mysql') {
    for (const model of models) {
      for (const field of model.fields) {
        if (field.type !== 'String' || field.list || /@db\./.test(field.attrs)) continue
        const key = `${model.name}.${field.name}`
        let native = ''
        if (MYSQL_VARCHAR[key]) native = `@db.VarChar(${MYSQL_VARCHAR[key]})`
        // Texte libre (descriptions, contenus, sorties d'agents) : sans limite pratique.
        else if (!/@id\b/.test(field.attrs) && !model.indexed.has(field.name)) native = '@db.LongText'
        if (!native) continue
        const line = lines[field.line]
        const comment = line.indexOf('//')
        lines[field.line] = comment >= 0
          ? `${line.slice(0, comment).trimEnd()} ${native} ${line.slice(comment)}`
          : `${line.trimEnd()} ${native}`
      }
    }
  }
  return [
    `// Fichier généré à partir de prisma/schema.prisma (${dialect}) : ne pas modifier.`,
    ...lines,
  ].join('\n')
    .replace(/provider\s*=\s*"sqlite"/, `provider = "${dialect}"`)
    .replace(/output\s*=\s*"[^"]*"/, `output   = "${output}"`)
}

/** Tables dans l'ordre de copie : une table vient après celles qu'elle référence. */
export function modelOrder(text) {
  const models = parseSchema(text)
  const byName = new Map(models.map(m => [m.name, m]))
  const ordered = []
  const seen = new Set()
  const visit = (model, trail = new Set()) => {
    if (seen.has(model.name)) return
    if (trail.has(model.name)) throw new Error(`Références circulaires entre les modèles : ${[...trail, model.name].join(' → ')}`)
    trail.add(model.name)
    for (const dep of model.depends) if (byName.has(dep)) visit(byName.get(dep), trail)
    trail.delete(model.name)
    seen.add(model.name)
    ordered.push(model)
  }
  for (const model of models) visit(model)
  return ordered.map(m => ({
    model: m.name,
    delegate: m.name[0].toLowerCase() + m.name.slice(1),
    id: m.id,
  }))
}

/** Ajustements du SQL produit par Prisma pour MySQL / MariaDB. */
export function fixMysqlSql(sql) {
  // MySQL refuse une valeur par défaut littérale sur une colonne TEXT ou JSON : seule
  // une expression entre parenthèses est acceptée (MySQL 8.0.13+, MariaDB 10.2+).
  return sql.replace(/\b(LONGTEXT|MEDIUMTEXT|TEXT|JSON)( NOT NULL| NULL)? DEFAULT ('(?:[^']|'')*')/g, '$1$2 DEFAULT ($3)')
}

export function writeVariants() {
  const text = fs.readFileSync(SOURCE, 'utf8')
  const out = path.join(root, 'server', 'generated')
  const schemas = path.join(out, 'schemas')
  fs.mkdirSync(schemas, { recursive: true })
  const files = {}
  for (const dialect of DIALECTS) {
    const file = path.join(schemas, `${dialect}.prisma`)
    fs.writeFileSync(file, variantSchema(text, dialect, `../prisma-${dialect}`))
    files[dialect] = file
  }
  const order = modelOrder(text)
  fs.writeFileSync(path.join(out, 'models.ts'), [
    '// Fichier généré par scripts/prisma-variants.mjs : ne pas modifier.',
    '// Tables dans l\'ordre de copie (une table vient après celles qu\'elle référence).',
    `export const MODELS = ${JSON.stringify(order, null, 2)} as const`,
    '',
  ].join('\n'))
  return files
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const files = writeVariants()
  console.log(`[prisma-variants] ${Object.keys(files).join(', ')} + ordre des tables.`)
}
