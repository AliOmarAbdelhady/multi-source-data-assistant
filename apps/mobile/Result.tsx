import { ReactNode, useState, useContext } from 'react'
import { View, ScrollView, Text } from 'react-native'
import Animated, {
  FadeIn,
  FadeInDown,
  FadeInUp,
  LinearTransition,
  useAnimatedStyle,
  withTiming,
} from 'react-native-reanimated'
import { Evidence, ViewState, documentTitle, passageParagraphs, Verdict } from '@novacart/shared'
import { T, Icon, Button, Theme, row } from './Material'

function bold(s: string) {
  return s.split(/(\*\*.+?\*\*)/g).map((part, i) =>
    i % 2 ? (
      <Text key={i} style={{ fontWeight: '700' }}>
        {part.slice(2, -2)}
      </Text>
    ) : (
      part
    ),
  )
}
function Table({ columns, rows }: { columns: string[]; rows: unknown[][] }) {
  const { c, line } = useContext(Theme)
  if (!columns.length) return null
  const widths = columns.map((name, i) =>
    Math.min(
      244,
      Math.max(104, 24 + 9 * Math.max(name.length, ...rows.map((r) => String(r[i]).length))),
    ),
  )
  return (
    <ScrollView
      horizontal
      persistentScrollbar
      nestedScrollEnabled
      style={{ borderRadius: 12, borderColor: line, borderWidth: 1 }}
    >
      <View>
        {[columns, ...rows].map((r, index) => (
          <View
            key={index}
            style={{ flexDirection: 'row', backgroundColor: index % 2 ? c.surface : c.background }}
          >
            {r.map((value, i) => (
              <T
                selectable
                key={i}
                style={{
                  width: widths[i],
                  padding: 10,
                  fontWeight: index ? '400' : '700',
                  fontSize: 15,
                  fontVariant: ['tabular-nums'],
                }}
              >
                {bold(value === null ? '—' : String(value))}
              </T>
            ))}
          </View>
        ))}
      </View>
    </ScrollView>
  )
}
// Inline emphasis, headings, lists and pipe tables only. All input stays in Text.
export function Markdown({ text }: { text: string }) {
  const lines = text.trim().split(/\r?\n/)
  const items: ReactNode[] = []
  const cells = (s: string) =>
    s
      .trim()
      .replace(/^\||\|$/g, '')
      .split('|')
      .map((x) => x.trim())
  for (let i = 0; i < lines.length; i++) {
    const s = lines[i].trim()
    if (!s) continue
    if (s.includes('|') && /^[:|\s-]*---[:|\s-]*$/.test(lines[i + 1] ?? '')) {
      const rows: string[][] = []
      i++
      while (lines[i + 1]?.includes('|')) rows.push(cells(lines[++i]))
      items.push(<Table key={i} columns={cells(s)} rows={rows} />)
    } else {
      const title = /^#{1,6} /.test(s)
      items.push(
        <T
          selectable
          key={i}
          style={{
            fontWeight: title ? '700' : '400',
            fontSize: title ? 21 : 17,
            lineHeight: title ? 28 : 25,
          }}
        >
          {bold(s.replace(/^#{1,6} /, '').replace(/^[-*] /, '• '))}
        </T>,
      )
    }
  }
  return <View style={{ gap: 10 }}>{items}</View>
}
function Disclosure({ title, children }: { title: string; children: ReactNode }) {
  const [open, toggle] = useState(false)
  const { line, reduce } = useContext(Theme)
  return (
    <Animated.View
      layout={reduce ? undefined : LinearTransition.duration(180)}
      style={{ borderTopWidth: 1, borderColor: line }}
    >
      <Button
        label={title}
        expanded={open}
        onPress={() => toggle(!open)}
        style={{ ...row, justifyContent: 'space-between', paddingVertical: 12 }}
      >
        <T style={{ fontWeight: '600', flexShrink: 1 }}>{title}</T>
        <Icon name={open ? 'chevron-up' : 'chevron-down'} />
      </Button>
      {open && (
        <Animated.View
          entering={reduce ? FadeIn.duration(90) : FadeInUp.duration(190)}
          style={{ gap: 12, paddingBottom: 16 }}
        >
          {children}
        </Animated.View>
      )}
    </Animated.View>
  )
}
function Sources({ data }: { data: Evidence }) {
  const { c } = useContext(Theme)
  if (Array.isArray(data))
    return data.length ? (
      data.map((hit, i) => (
        <View key={i} style={{ gap: 6 }}>
          <T style={{ fontWeight: '600', fontSize: 15, color: c.accent }}>
            {documentTitle(hit.document)}, page {hit.page}
          </T>
          <T style={{ fontSize: 13, color: c.muted }}>{hit.document}</T>
          {passageParagraphs(hit.text).map((paragraph, n) => (
            <T key={n} selectable style={{ lineHeight: 24 }}>
              {paragraph}
            </T>
          ))}
        </View>
      ))
    ) : (
      <T>No passages found.</T>
    )
  return (
    <>
      <T selectable style={{ fontFamily: 'monospace', fontSize: 14, lineHeight: 21 }}>
        {data.sql}
      </T>
      {data.error ? (
        <T style={{ color: c.error }}>{data.error}</T>
      ) : (
        <>
          <T style={{ color: c.muted, fontSize: 14 }}>
            {data.row_count > data.rows.length
              ? 'Showing the first ' +
                data.rows.length +
                ' of ' +
                data.row_count.toLocaleString('en-US') +
                ' rows'
              : data.rows.length === 1
                ? '1 row'
                : data.rows.length + ' rows'}
          </T>
          <Table columns={data.columns} rows={data.rows} />
        </>
      )}
    </>
  )
}

function Scores({ verdict: v }: { verdict: Verdict }) {
  const { c, line } = useContext(Theme)
  const scores = {
    Relevance: v.relevance,
    Correctness: v.correctness,
    Completeness: v.completeness,
    Support: v.evidence_support,
  }
  return (
    <View style={{ gap: 10 }}>
      {Object.entries(scores).map(([label, value]) => (
        <View
          key={label}
          accessible
          accessibilityLabel={label + ' ' + value + ' out of 10'}
          style={{ ...row, gap: 8 }}
        >
          <T style={{ flex: 1.4, fontSize: 14, color: c.muted }}>{label}</T>
          <View style={{ flex: 1, height: 6, borderRadius: 3, backgroundColor: line }}>
            <View
              style={{
                height: 6,
                borderRadius: 3,
                backgroundColor: c.accent,
                width: (Math.max(0, Math.min(value, 10)) * 10 + '%') as `${number}%`,
              }}
            />
          </View>
          <T style={{ minWidth: 25, fontWeight: '600', textAlign: 'right', fontSize: 15 }}>{value}</T>
        </View>
      ))}
    </View>
  )
}

export function Result({ state, running }: { state: ViewState; running: boolean }) {
  const { c, reduce } = useContext(Theme)
  const { final, attempts } = state
  const draft = [...attempts].reverse().find((a) => a.answer)
  const rejected = !final && draft?.verdict?.decision === 'Rejected'
  const retreat = useAnimatedStyle(() => ({
    opacity: withTiming(rejected ? 0.86 : 1, { duration: 160 }),
    transform: [{ scale: withTiming(!reduce && rejected ? 0.96 : 1, { duration: 240 }) }],
  }))
  if (!final && (!running || !draft)) return null
  const answer = final?.answer ?? draft?.answer ?? ''
  const chosen =
    attempts.find((a) => a.answer === answer) ??
    attempts.find((a) => a.answer && answer.startsWith(a.answer + '\n')) ??
    attempts.at(-1)
  const evidence = chosen?.evidence
  return (
    <Animated.View
      layout={reduce ? undefined : LinearTransition.duration(260)}
      entering={reduce ? FadeIn.duration(100) : FadeInDown.duration(240)}
      style={[
        {
          padding: 18,
          paddingBottom: final && attempts.length ? 5 : 18,
          borderRadius: 24,
          backgroundColor: c.surface,
        },
        retreat,
      ]}
    >
      <View style={{ gap: 15, paddingBottom: final && attempts.length ? 16 : 0 }}>
        {!final ? (
          <View style={row}>
            <Icon name={rejected ? 'corner-up-left' : 'edit-3'} />
            <T live style={{ flexShrink: 1, fontWeight: '600', color: c.muted, fontSize: 16 }}>
              {rejected ? 'Rejected draft' : 'Draft · Not checked yet'}
            </T>
          </View>
        ) : (
          <View style={row}>
            <Icon
              name={final.verified === null ? 'info' : final.verified ? 'check-circle' : 'alert-circle'}
              color={final.verified === false ? c.error : c.accent}
            />
            <T
              live
              style={{
                fontSize: 16,
                fontWeight: '700',
                color: final.verified === false ? c.error : c.accent,
                flexShrink: 1,
              }}
            >
              {final.verified === null
                ? 'Out of scope'
                : final.verified
                  ? 'Verified'
                  : 'Not fully verified'}
            </T>
          </View>
        )}
        <Markdown text={answer} />
      </View>
      {final && evidence && (
        <Disclosure title={Array.isArray(evidence) ? 'Passages' : 'SQL and results'}>
          <Sources data={evidence} />
        </Disclosure>
      )}
      {final && attempts.length > 0 && (
        <Disclosure title="Judge details">
          {attempts.map(
            ({ attempt, answer, verdict: v, evidence: data }) =>
              v && (
                <View key={attempt} style={{ gap: 8 }}>
                  <T style={{ fontWeight: '700' }}>
                    Attempt {attempt} · {v.decision} · {v.score}/10
                  </T>
                  <Scores verdict={v} />
                  <T>{v.evidence_review}</T>
                  {v.feedback && <T>{v.feedback}</T>}
                  {v.suggestions.map((s, i) => (
                    <T key={i}>• {s}</T>
                  ))}
                  {answer && (
                    <Disclosure title={'Draft ' + attempt}>
                      <Markdown text={answer} />
                    </Disclosure>
                  )}
                  {data && data !== evidence && (
                    <Disclosure title={'Evidence for attempt ' + attempt}>
                      <Sources data={data} />
                    </Disclosure>
                  )}
                </View>
              ),
          )}
        </Disclosure>
      )}
    </Animated.View>
  )
}
