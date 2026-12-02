import type { DatasetDigest, DigestColumn, DigestTable } from '../types'

/**
 * Automatic Cross-Dataset Join Key Detector.
 *
 * Inspects column names, types, and sampled values across all tables in a
 * session to discover likely join keys (e.g. `orders.sku <-> inventory.sku`
 * or `products.id <-> sales.product_id`).
 */

export interface DetectedJoin {
  leftTable: string
  leftColumn: string
  rightTable: string
  rightColumn: string
  confidence: 'high' | 'medium'
  reason: 'exact-name' | 'id-alias' | 'value-overlap'
  overlapCount: number
}

const IGNORED_JOIN_NAMES = new Set([
  'total',
  'subtotal',
  'amount',
  'price',
  'unitprice',
  'cost',
  'revenue',
  'sales',
  'profit',
  'margin',
  'discount',
  'tax',
  'qty',
  'quantity',
  'units',
  'count',
  'score',
  'rating',
  'rank',
  'pct',
  'percent',
  'percentage',
  'share',
  'rate',
  'value',
  'val',
  'sum',
  'avg',
  'average',
  'min',
  'max',
  'status',
  'state',
  'active',
  'enabled',
  'flag',
  'notes',
  'note',
  'description',
  'desc',
  'comment',
  'comments',
  'remark',
  'remarks',
  'index',
  'row',
  'rownum',
  'unnamed',
])

const KEY_HINT_RE =
  /(?:^|_)(?:id|sku|code|key|email|mail|phone|slug|ref|account|order|invoice|customer|client|user|member|product|item|variant|store|outlet|branch|shop|vendor|supplier|campaign|channel|region|city|country|category)(?:$|_)/i

const PLACEHOLDER_COL_RE = /^(?:column|col|unnamed)[_\s-]?\d+$/i

function normalizeIdent(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '')
}

function singularize(word: string): string {
  const lower = word.toLowerCase().replace(/[^a-z0-9]+/g, '')
  if (lower.endsWith('ies') && lower.length > 4) return `${lower.slice(0, -3)}y`
  if (lower.endsWith('s') && !lower.endsWith('ss') && lower.length > 3) return lower.slice(0, -1)
  return lower
}

function isNumericMeasureType(col: DigestColumn): boolean {
  const t = col.type.toUpperCase()
  return (t.includes('DOUBLE') || t.includes('FLOAT') || t.includes('DECIMAL')) && !KEY_HINT_RE.test(col.name)
}

function isCandidateColumn(col: DigestColumn): boolean {
  const raw = col.name.trim()
  if (!raw || PLACEHOLDER_COL_RE.test(raw)) return false
  const norm = normalizeIdent(raw)
  if (!norm || norm.length < 2 || IGNORED_JOIN_NAMES.has(norm)) return false
  if (isNumericMeasureType(col)) return false
  return true
}

function countValueOverlap(a: DigestColumn, b: DigestColumn): number {
  const aVals = (a.topValues ?? [])
    .map((v) => String(v ?? '').trim().toLowerCase())
    .filter((v) => v.length >= 2 && v !== 'null' && v !== 'n/a' && v !== 'none')
  if (aVals.length === 0) return 0
  const bSet = new Set(
    (b.topValues ?? [])
      .map((v) => String(v ?? '').trim().toLowerCase())
      .filter((v) => v.length >= 2 && v !== 'null' && v !== 'n/a' && v !== 'none'),
  )
  if (bSet.size === 0) return 0
  let hits = 0
  for (const val of aVals) {
    if (bSet.has(val)) hits += 1
  }
  return hits
}

function matchesIdAlias(tableName: string, idCol: DigestColumn, otherCol: DigestColumn): boolean {
  const idNorm = normalizeIdent(idCol.name)
  if (idNorm !== 'id') return false
  const singular = singularize(tableName)
  if (!singular) return false
  const otherNorm = normalizeIdent(otherCol.name)
  return otherNorm === `${singular}id` || otherNorm === `${singular}code` || otherNorm === `${singular}key`
}

export function detectCrossTableJoins(
  digest: DatasetDigest | null | undefined,
  maxResults = 8,
): DetectedJoin[] {
  const tables: DigestTable[] = Array.isArray(digest?.tables) ? digest!.tables : []
  if (tables.length < 2) return []

  const candidates: DetectedJoin[] = []
  const seenPairs = new Set<string>()

  for (let i = 0; i < tables.length; i++) {
    const left = tables[i]
    const leftCols = (left.columns ?? []).filter(isCandidateColumn)
    for (let j = i + 1; j < tables.length; j++) {
      const right = tables[j]
      const rightCols = (right.columns ?? []).filter(isCandidateColumn)

      for (const lCol of leftCols) {
        const lNorm = normalizeIdent(lCol.name)
        for (const rCol of rightCols) {
          const rNorm = normalizeIdent(rCol.name)
          const pairKey = `${left.name}.${lCol.name}::${right.name}.${rCol.name}`
          if (seenPairs.has(pairKey)) continue

          const overlap = countValueOverlap(lCol, rCol)

          if (lNorm === rNorm) {
            const isKeyLike = KEY_HINT_RE.test(lCol.name) || overlap >= 1
            seenPairs.add(pairKey)
            candidates.push({
              leftTable: left.name,
              leftColumn: lCol.name,
              rightTable: right.name,
              rightColumn: rCol.name,
              confidence: isKeyLike ? 'high' : 'medium',
              reason: 'exact-name',
              overlapCount: overlap,
            })
            continue
          }

          if (
            matchesIdAlias(left.name, lCol, rCol) ||
            matchesIdAlias(right.name, rCol, lCol)
          ) {
            seenPairs.add(pairKey)
            candidates.push({
              leftTable: left.name,
              leftColumn: lCol.name,
              rightTable: right.name,
              rightColumn: rCol.name,
              confidence: 'high',
              reason: 'id-alias',
              overlapCount: overlap,
            })
            continue
          }

          if (overlap >= 2 && (KEY_HINT_RE.test(lCol.name) || KEY_HINT_RE.test(rCol.name))) {
            seenPairs.add(pairKey)
            candidates.push({
              leftTable: left.name,
              leftColumn: lCol.name,
              rightTable: right.name,
              rightColumn: rCol.name,
              confidence: overlap >= 3 ? 'high' : 'medium',
              reason: 'value-overlap',
              overlapCount: overlap,
            })
          }
        }
      }
    }
  }

  return candidates
    .sort((a, b) => {
      if (a.confidence !== b.confidence) return a.confidence === 'high' ? -1 : 1
      if (a.overlapCount !== b.overlapCount) return b.overlapCount - a.overlapCount
      return a.leftTable.localeCompare(b.leftTable)
    })
    .slice(0, maxResults)
}

/** Formats detected joins as a compact markdown block for the agent system prompt. */
export function formatDetectedJoinsForPrompt(joins: DetectedJoin[]): string {
  if (joins.length === 0) return ''
  const lines = joins.map(
    (j) =>
      `- \`${j.leftTable}.${j.leftColumn}\` ↔ \`${j.rightTable}.${j.rightColumn}\` (${j.confidence} confidence, ${j.reason})`,
  )
  return `\n## Detected Cross-Table Join Keys\nAutomatically discovered relationships across files in this session (use these for multi-file SQL \`JOIN\`s):\n${lines.join('\n')}\n`
}
