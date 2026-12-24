export interface HeaderRow {
  id: string
  key: string
  value: string
}

export const MAX_EXTRA_HEADERS = 20
const MAX_HEADER_VALUE_LENGTH = 2000
const HEADER_NAME_REGEX = /^[A-Za-z0-9-]+$/
const HOP_BY_HOP_HEADERS = new Set([
  'host',
  'content-length',
  'transfer-encoding',
  'connection',
])
const SENSITIVE_HEADER_REGEX = /authorization|api[-_]?key|token|secret|cookie/i

export function isSensitiveHeader(name: string): boolean {
  return SENSITIVE_HEADER_REGEX.test(name.trim())
}

export function validateHeaderRow(row: HeaderRow): string | null {
  const key = row.key.trim()
  if (!key && !row.value) return null
  if (!key) return 'Header 名称不能为空'
  if (!HEADER_NAME_REGEX.test(key)) {
    return 'Header 名称仅允许字母、数字与连字符 (-)'
  }
  if (HOP_BY_HOP_HEADERS.has(key.toLowerCase())) {
    return `禁止覆盖 hop-by-hop 请求头：${key}`
  }
  if (row.value.length > MAX_HEADER_VALUE_LENGTH) {
    return `Header 值不能超过 ${MAX_HEADER_VALUE_LENGTH} 个字符`
  }
  if (/[\r\n]/.test(row.value)) {
    return 'Header 值不能包含换行符'
  }
  return null
}

export function headerRowsToRecord(rows: HeaderRow[]): {
  record: Record<string, string>
  hasErrors: boolean
} {
  const record: Record<string, string> = {}
  let hasErrors = false
  let count = 0

  for (const row of rows) {
    const err = validateHeaderRow(row)
    if (err) {
      hasErrors = true
      continue
    }
    const key = row.key.trim()
    if (!key) continue
    count += 1
    if (count > MAX_EXTRA_HEADERS) {
      hasErrors = true
      continue
    }
    record[key] = row.value
  }
  return { record, hasErrors }
}

export function recordToHeaderRows(headers?: Record<string, string>): HeaderRow[] {
  if (!headers) return []
  return Object.entries(headers).map(([key, value], index) => ({
    id: `hdr-${index}-${key}`,
    key,
    value,
  }))
}
