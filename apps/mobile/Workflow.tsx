import { useContext, useEffect, useState } from 'react'
import { View, useWindowDimensions } from 'react-native'
import { Canvas, Fill, Shader } from '@shopify/react-native-skia'
import Animated, {
  FadeIn,
  FadeInDown,
  LinearTransition,
  useSharedValue,
  useDerivedValue,
  useAnimatedStyle,
  withTiming,
} from 'react-native-reanimated'
import { ViewState } from '@novacart/shared'
import { Theme, T, Icon, Glyph, row, Button, dropEffect } from './Material'

const positions = { classify: 0, retrieve: 1, query_sql: 1, generate: 2, judge: 3 }
const verbs = {
  classify: 'Classifying the question',
  retrieve: 'Searching documents',
  query_sql: 'Querying orders',
  generate: 'Writing the answer',
  judge: 'Checking the answer',
}
type Stop = [Glyph, string]

// Invert the glyph only once the ink reaches it, including on a reversal.
function InkIcon({
  name,
  index,
  ink,
  done,
}: {
  name: Glyph
  index: number
  ink: { readonly value: { location: number; lift: number } }
  done: boolean
}) {
  const { c } = useContext(Theme)
  const tinted = useAnimatedStyle(() => ({
    opacity:
      ink.value.lift > 14
        ? 0
        : Math.min(1, Math.max(0, (0.23 - Math.abs(index - ink.value.location)) * 9)),
  }))
  return (
    <>
      <Icon name={name} size={19} color={done ? c.accent : c.muted} />
      <Animated.View style={[{ position: 'absolute' }, tinted]}>
        <Icon name={name} size={19} color={c.surface} />
      </Animated.View>
    </>
  )
}
function Track({
  stops,
  active,
  back,
  running,
}: {
  stops: Stop[]
  active: number
  back: number
  running: boolean
}) {
  const { c, dark, line, reduce, solid } = useContext(Theme)
  const { fontScale } = useWindowDimensions()
  const [width, measure] = useState(0)
  const location = useSharedValue(active)
  const from = useSharedValue(active)
  const to = useSharedValue(active)
  useEffect(() => {
    from.value = location.value
    to.value = active
    location.value = reduce ? active : withTiming(active, { duration: active < from.value ? 660 : 440 })
  }, [active, reduce, from, to, location])
  const uniforms = useDerivedValue(() => {
    const distance = to.value - from.value
    const t = distance ? (location.value - from.value) / distance : 1
    const wave = Math.sin(Math.PI * t)
    return {
      width,
      dark: dark ? 1 : 0,
      location: location.value,
      lift: distance < 0 ? 47 * wave : 0,
      stretch: wave,
      direction: distance < 0 ? Math.cos(Math.PI * t) * 1.4 : 0,
    }
  })
  const liquid = running && !solid && !!dropEffect && width > 0
  return (
    <View
      onLayout={(e) => measure(e.nativeEvent.layout.width)}
      style={{ flexDirection: 'row', paddingTop: running ? 49 : 4 }}
    >
      <View
        style={{
          position: 'absolute',
          top: running ? 70 : 25,
          left: '12.5%',
          right: '12.5%',
          height: 2,
          backgroundColor: line,
        }}
      />
      {running && back > 0 && (
        <View
          style={{
            position: 'absolute',
            top: 23,
            left: back === 2 ? '62.5%' : '37.5%',
            right: '12.5%',
            height: 48,
            borderWidth: 1.5,
            borderBottomWidth: 0,
            borderTopLeftRadius: 48,
            borderTopRightRadius: 48,
            borderColor: c.accent + '91',
            alignItems: 'center',
          }}
        >
          <View style={{ marginTop: -11 }}>
            <Icon name="chevron-left" />
          </View>
        </View>
      )}
      {liquid && dropEffect && (
        <Canvas
          pointerEvents="none"
          style={{ position: 'absolute', left: 0, right: 0, top: 0, height: 98 }}
        >
          <Fill>
            <Shader source={dropEffect} uniforms={uniforms} />
          </Fill>
        </Canvas>
      )}
      {stops.map(([name, label], i) => {
        const current = running && i === active
        const done = !current && i <= active
        return (
          <View key={i} style={{ flex: 1, alignItems: 'center', gap: 6 }}>
            <View
              style={{
                width: 44,
                height: 44,
                borderRadius: 22,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: liquid ? 'transparent' : current ? c.accent : c.surface,
              }}
            >
              {liquid ? (
                <InkIcon name={done ? 'check' : name} index={i} ink={uniforms} done={done} />
              ) : (
                <Icon
                  name={done ? 'check' : name}
                  size={19}
                  color={current ? c.surface : done ? c.accent : c.muted}
                />
              )}
            </View>
            {fontScale < 1.5 && (
              <T
                style={{
                  fontSize: 13,
                  fontWeight: current ? '700' : '500',
                  color: current ? c.accent : c.muted,
                }}
              >
                {label}
              </T>
            )}
          </View>
        )
      })}
    </View>
  )
}

export function Workflow({ state, running }: { state: ViewState; running: boolean }) {
  const { c, reduce } = useContext(Theme)
  const [open, toggle] = useState(false)
  const step = state.steps.at(-1)
  const active = step ? positions[step.stage] : 0
  const attempt = step?.attempt ?? 1
  const sql = state.intent === 'SQL'
  const stops: Stop[] = [
    ['compass', 'Classify'],
    [sql ? 'database' : 'search', sql ? 'SQL' : 'Search'],
    ['edit-3', 'Answer'],
    ['shield', 'Judge'],
  ]
  const current = state.attempts[attempt - 1]
  const retry = attempt > 1 ? state.attempts[attempt - 2]?.verdict : undefined
  const back = !retry ? 0 : retry.retry_target === 'answer' ? 2 : 1
  const evidence = current?.evidence
  const verdict = current?.verdict
  const message =
    state.waiting !== undefined
      ? 'Rate limit · waiting ' + state.waiting + ' s'
      : step
        ? verbs[step.stage]
        : 'Connecting'
  const outcome = state.final?.verified ? 'Approved' : state.final ? 'Not verified' : 'Stopped'
  const route = stops.filter((_, i) => state.steps.some((s) => positions[s.stage] === i))
  const reason = useSharedValue(1)
  useEffect(() => {
    if (!retry || !running || reduce) {
      reason.value = 1
      return
    }
    reason.value = 0
    reason.value = withTiming(1, { duration: 660 })
  }, [retry, running, reduce, reason])
  const landing = useAnimatedStyle(() => ({
    opacity: Math.max(0, (reason.value - 0.55) / 0.45),
    transform: [{ translateY: (1 - reason.value) * -12 }],
  }))
  return (
    <Animated.View layout={reduce ? undefined : LinearTransition.duration(260)} style={{ gap: 10 }}>
      {running ? (
        <View style={{ gap: 5 }}>
          <T style={{ fontWeight: '600', color: c.muted, fontSize: 14 }}>Attempt {attempt}</T>
          <T live style={{ color: c.text, fontWeight: '700', fontSize: 26, letterSpacing: -0.7 }}>
            {message}
          </T>
        </View>
      ) : (
        <Button
          label="Workflow details"
          expanded={open}
          onPress={() => toggle(!open)}
          style={{ ...row, justifyContent: 'flex-start', flexWrap: 'wrap', gap: 8 }}
        >
          <View
            accessible
            accessibilityLabel={route.map((r) => r[1]).join(', ')}
            style={{ ...row, gap: 5 }}
          >
            {route.map(([name]) => (
              <Icon key={name} name={name} size={17} color={c.muted} />
            ))}
          </View>
          <T
            style={{
              flex: 1,
              fontWeight: '600',
              color: state.final?.verified ? c.accent : c.muted,
              fontSize: 15,
            }}
          >
            {outcome} · {attempt} {attempt === 1 ? 'attempt' : 'attempts'}
          </T>
          <Icon name={open ? 'chevron-up' : 'chevron-down'} size={16} />
        </Button>
      )}
      {(running || open) && (
        <Animated.View
          entering={reduce ? FadeIn.duration(100) : FadeInDown.duration(200)}
          style={{ gap: 15 }}
        >
          <Track {...{ stops, active, back, running }} />
          {retry && (
            <Animated.View
              style={[
                { borderLeftWidth: 2, borderLeftColor: c.accent, paddingLeft: 12, gap: 4 },
                landing,
              ]}
            >
              <T style={{ fontSize: 13, color: c.muted }}>
                Attempt {attempt - 1} · Rejected · {retry.score}/10
              </T>
              <T style={{ fontWeight: '600', fontSize: 15, color: c.accent }}>
                {back === 2
                  ? 'Judge requested a new answer'
                  : sql
                    ? 'Judge requested a new query'
                    : 'Judge requested a new search'}
              </T>
              <T live style={{ color: c.text, fontSize: 15 }}>
                {retry.feedback.length > 180 ? retry.evidence_review : retry.feedback}
              </T>
            </Animated.View>
          )}
          <View style={{ gap: 9, paddingTop: 6 }}>
            {state.intent && (
              <View style={{ ...row, gap: 7 }}>
                <Icon name={sql ? 'database' : 'file-text'} size={16} />
                <T style={{ color: c.text, fontSize: 15, fontWeight: '600', flexShrink: 1 }}>
                  {sql ? 'SQL · Order data' : 'RAG · Store documents'}
                </T>
              </View>
            )}
            {evidence &&
              (Array.isArray(evidence) ? (
                <T style={{ fontSize: 15 }}>
                  {evidence.length} {evidence.length === 1 ? 'passage' : 'passages'} found
                </T>
              ) : (
                <T
                  selectable
                  style={{
                    fontFamily: 'monospace',
                    fontSize: 14,
                    lineHeight: 21,
                    backgroundColor: c.surface,
                    borderRadius: 12,
                    padding: 12,
                  }}
                >
                  {evidence.sql}
                  {evidence.error ? '\nQuery failed' : ''}
                </T>
              ))}
            {current?.answer && !running && <T style={{ fontSize: 15 }}>Draft {attempt} complete</T>}
            {verdict && (
              <T style={{ fontSize: 15, fontWeight: '600' }}>
                Judge · {verdict.decision} · {verdict.score}/10
              </T>
            )}
          </View>
        </Animated.View>
      )}
    </Animated.View>
  )
}
