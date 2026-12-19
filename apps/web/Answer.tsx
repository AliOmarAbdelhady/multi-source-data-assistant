import type { ReactNode } from 'react'

function inline(text: string) {
  return text.split(/\*\*(.+?)\*\*/g).map((part, i) => i % 2 ? <strong key={i}>{part}</strong> : part)
}

// Group the integer part without rounding decimals or changing identifiers.
function cell(value: unknown, column: string) {
  const raw = String(value ?? '—')
  const label = column.replace(/([a-z])([A-Z])/g, '$1 $2')
  if (/(^|[^a-z])(ids?|years?|yyyy|date|code|zip|sku)([^a-z]|$)/i.test(label)) return raw
  if (!/^-?[1-9]\d{3,}(\.\d+)?$/.test(raw)) return raw
  const [whole, fraction] = raw.split('.')
  const grouped = BigInt(whole).toLocaleString('en-US')
  return fraction ? grouped + '.' + fraction : grouped
}

export function Table({ columns, rows }: { columns: string[], rows: unknown[][] }) {
  return <div className="table" tabIndex={0} role="region" aria-label="Scrollable table">
    <table><thead><tr>{columns.map((c, i) => <th scope="col" key={i}>{inline(c)}</th>)}</tr></thead>
      <tbody>{rows.map((row, i) => <tr key={i}>{row.map((val, j) => <td key={j}>{inline(cell(val, columns[j] ?? ''))}</td>)}</tr>)}</tbody></table>
  </div>
}

const cells = (s: string) => s.replace(/^\||\|$/g, '').split('|').map(c => c.trim())
const bullet = /^([-*+] |\d+\. )/

// Parse only supported block types. Every literal is escaped by React.
export function Answer({ text }: { text: string }) {
  const lines = text.split('\n').map(line => line.trim())
  const blocks: ReactNode[] = []
  for (let i = 0; i < lines.length;) {
    const key = i
    const line = lines[i++]
    if (!line) continue
    if (/^#{1,6} /.test(line)) { blocks.push(<h3 key={key}>{inline(line.replace(/^#+ /, ""))}</h3>); continue }
    if (line.includes('|') && lines[i] && cells(lines[i]).every(c => /^:?-{3,}:?$/.test(c))) {
      i++
      const rows = []
      while (lines[i]?.includes('|')) rows.push(cells(lines[i++]))
      blocks.push(<Table key={key} columns={cells(line)} rows={rows} />)
    } else if (bullet.test(line)) {
      const List = /^\d/.test(line) ? 'ol' : 'ul'
      const items = [line]
      while (bullet.test(lines[i])) items.push(lines[i++])
      blocks.push(<List key={key}>{items.map((item, j) => <li key={j}>{inline(item.replace(bullet, ''))}</li>)}</List>)
    } else blocks.push(<p key={key}>{inline(line)}</p>)
  }
  return <div className="answer">{blocks}</div>
}
