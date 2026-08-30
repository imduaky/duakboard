import type { ReactNode } from 'react'

const jsonTokenPattern = /("(?:\\.|[^"\\])*")(?=\s*:)|("(?:\\.|[^"\\])*")|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|(\btrue\b|\bfalse\b)|(\bnull\b)/g

function highlightJson(value: unknown) {
  const source = JSON.stringify(value, null, 2) ?? 'null'
  const parts: ReactNode[] = []
  let cursor = 0
  let match: RegExpExecArray | null
  let index = 0
  jsonTokenPattern.lastIndex = 0

  while ((match = jsonTokenPattern.exec(source))) {
    if (match.index > cursor) parts.push(source.slice(cursor, match.index))
    const className = match[1] ? 'json-key' : match[2] ? 'json-string' : match[3] ? 'json-number' : match[4] ? 'json-boolean' : 'json-null'
    parts.push(<span className={className} key={`${match.index}-${index}`}>{match[0]}</span>)
    cursor = match.index + match[0].length
    index += 1
  }
  if (cursor < source.length) parts.push(source.slice(cursor))
  return parts
}

export function JsonViewer({ value, className = '' }: { value: unknown; className?: string }) {
  return <pre className={`json-viewer ${className}`.trim()}>{highlightJson(value)}</pre>
}
