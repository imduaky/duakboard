import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'
import type { TelemetryPoint } from '../types'
import { useTranslation } from '../i18n'

type Series = {
  key: keyof Pick<TelemetryPoint, 'down' | 'up' | 'memory' | 'connections'>
  label: string
  color: string
}

type ValueFormatter = (value: number, key: Series['key']) => string

const width = 720
const height = 190
const chartWindow = 24
const padding = { top: 14, right: 14, bottom: 22, left: 56 }

function xFor(index: number, offset: number, total = chartWindow) {
  const innerWidth = width - padding.left - padding.right
  return padding.left + ((offset + index) / (total - 1)) * innerWidth
}

function pointFor(value: number, max: number, index: number, offset: number, total = chartWindow) {
  const innerHeight = height - padding.top - padding.bottom
  const y = padding.top + innerHeight - (value / max) * innerHeight
  return `${xFor(index, offset, total).toFixed(1)},${y.toFixed(1)}`
}

function coordinatesFor(values: number[], max: number, offset: number, total = chartWindow) {
  return values.map((value, index) => {
    const [x, y] = pointFor(value, max, index, offset, total).split(',')
    return { x, y }
  })
}

function linePathFor(values: number[], max: number, offset: number, total = chartWindow) {
  const coordinates = coordinatesFor(values, max, offset, total)
  if (!coordinates.length) return ''
  if (coordinates.length === 1) return `M ${coordinates[0].x} ${coordinates[0].y}`
  return `M ${coordinates[0].x} ${coordinates[0].y} ${coordinates.slice(1).map((point, index) => {
    const previous = coordinates[index]
    const middleX = ((Number(previous.x) + Number(point.x)) / 2).toFixed(1)
    return `Q ${middleX} ${previous.y} ${point.x} ${point.y}`
  }).join(' ')}`
}

function areaPathFor(values: number[], max: number, offset: number, total = chartWindow) {
  const coordinates = coordinatesFor(values, max, offset, total)
  if (!coordinates.length) return ''
  const baseline = height - padding.bottom
  return `${linePathFor(values, max, offset, total)} L ${xFor(values.length - 1, offset, total).toFixed(1)} ${baseline} L ${xFor(0, offset, total).toFixed(1)} ${baseline} Z`
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value))
}

function roundedAxisMax(value: number) {
  if (value <= 0) return 1
  const magnitude = 10 ** Math.floor(Math.log10(value))
  const normalized = value / magnitude
  const step = normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 5 ? 5 : 10
  return step * magnitude
}

function valuesEqual(left: number[][], right: number[][]) {
  if (left.length !== right.length) return false
  return left.every((series, seriesIndex) => series.length === right[seriesIndex]?.length && series.every((value, index) => value === right[seriesIndex][index]))
}

function timesEqual(left: Array<string | number>, right: Array<string | number>) {
  return left.length === right.length && left.every((value, index) => value === right[index])
}

function alignValues(values: number[], length: number) {
  if (!length) return []
  if (!values.length) return Array.from({ length }, () => 0)
  if (values.length === length) return values
  if (length === 1) return [values[values.length - 1] ?? 0]
  return Array.from({ length }, (_, index) => {
    const sourcePosition = (index / (length - 1)) * (values.length - 1)
    const lower = Math.floor(sourcePosition)
    const upper = Math.min(values.length - 1, lower + 1)
    const fraction = sourcePosition - lower
    return (values[lower] ?? 0) + ((values[upper] ?? 0) - (values[lower] ?? 0)) * fraction
  })
}

export function TelemetryChart({
  points,
  series,
  area = false,
  yAxisFloor = 0,
  valueFormatter = (value) => String(Math.round(value)),
  emptyLabel = 'Waiting for telemetry',
  windowSize = 24,
  axisLabels,
  anchor = 'end',
  showAxes = true,
}: {
  points: TelemetryPoint[]
  series: Series[]
  area?: boolean
  yAxisFloor?: number
  valueFormatter?: ValueFormatter
  emptyLabel?: string
  windowSize?: number
  axisLabels?: { left: string; middle: string; right: string }
  anchor?: 'start' | 'end'
  showAxes?: boolean
}) {
  const { t, locale } = useTranslation()
  const chartId = useId().replace(/:/g, '')
  const [hoverIndex, setHoverIndex] = useState<number | null>(null)
  const effectiveWindow = Math.max(2, Math.min(240, Math.round(windowSize)))
  const visiblePoints = useMemo(() => points.slice(-effectiveWindow), [effectiveWindow, points])
  const offset = anchor === 'start' ? 0 : effectiveWindow - visiblePoints.length
  const rawMax = Math.max(yAxisFloor, ...series.flatMap((item) => visiblePoints.map((point) => Number(point[item.key]) || 0)))
  const maxValue = roundedAxisMax(Math.max(1, rawMax))
  const maxAnimationFrame = useRef<number | null>(null)
  const [animatedMaxValue, setAnimatedMaxValue] = useState(maxValue)
  const animatedMaxValueRef = useRef(maxValue)
  useEffect(() => {
    if (animatedMaxValueRef.current === maxValue) return
    if (maxAnimationFrame.current != null) cancelAnimationFrame(maxAnimationFrame.current)
    const from = animatedMaxValueRef.current
    const started = performance.now()
    const duration = 360
    const animate = (now: number) => {
      const progress = Math.min(1, (now - started) / duration)
      const eased = 1 - (1 - progress) ** 3
      const next = from + (maxValue - from) * eased
      animatedMaxValueRef.current = next
      setAnimatedMaxValue(next)
      if (progress < 1) maxAnimationFrame.current = requestAnimationFrame(animate)
      else maxAnimationFrame.current = null
    }
    maxAnimationFrame.current = requestAnimationFrame(animate)
    return () => {
      if (maxAnimationFrame.current != null) cancelAnimationFrame(maxAnimationFrame.current)
      maxAnimationFrame.current = null
    }
  }, [maxValue])
  const targetValues = useMemo(() => series.map((item) => visiblePoints.map((point) => Number(point[item.key]) || 0)), [series, visiblePoints])
  const previousValues = useRef<number[][]>(targetValues)
  const previousTimes = useRef<Array<string | number>>(visiblePoints.map((point) => point.time))
  const animationFrame = useRef<number | null>(null)
  const [animatedValues, setAnimatedValues] = useState<number[][]>(targetValues)
  const animatedValuesRef = useRef<number[][]>(targetValues)
  const [animatedShift, setAnimatedShift] = useState(0)

  useEffect(() => {
    const targetTimes = visiblePoints.map((point) => point.time)
    const timesChanged = !timesEqual(previousTimes.current, targetTimes)
    if (valuesEqual(previousValues.current, targetValues) && !timesChanged) return
    const previousTimesValue = previousTimes.current
    const previousLength = previousTimesValue.length
    // A growing fixed test window inserts its next sample at the right edge.
    // Animate that insertion horizontally. Rolling dashboards retain their
    // point positions and interpolate values instead, avoiding a jump while
    // their history window discards the oldest sample.
    const historyShifted = anchor === 'end' && previousLength > 0 && targetTimes.length > previousLength
    const shiftAmount = historyShifted ? (width - padding.left - padding.right) / (effectiveWindow - 1) : 0
    const fromValues = targetValues.map((target, seriesIndex) => {
      const previous = animatedValuesRef.current[seriesIndex] ?? previousValues.current[seriesIndex] ?? []
      // Preserve samples at their existing indices while a test grows. The
      // new point then eases in from the previous latest value instead of
      // resampling every point, which makes the curve stay visually stable.
      if (target.length > previous.length) {
        return [...previous, ...Array.from({ length: target.length - previous.length }, () => previous[previous.length - 1] ?? 0)]
      }
      // Once the rolling window is full, new samples shift history one slot
      // left. Match that shift in the animation's starting values.
      if (historyShifted && target.length === previous.length && target.length > 1) {
        return [...previous.slice(1), previous[previous.length - 1] ?? 0]
      }
      return alignValues(previous, target.length)
    })
    previousValues.current = targetValues
    previousTimes.current = targetTimes
    if (animationFrame.current != null) cancelAnimationFrame(animationFrame.current)
    const started = performance.now()
    const duration = 360
    const animate = (now: number) => {
      const progress = Math.min(1, (now - started) / duration)
      const eased = 1 - (1 - progress) ** 3
      const nextValues = targetValues.map((target, seriesIndex) => target.map((value, index) => {
        const from = fromValues[seriesIndex]?.[index] ?? 0
        return from + (value - from) * eased
      }))
      animatedValuesRef.current = nextValues
      setAnimatedValues(nextValues)
      const nextShift = shiftAmount * (1 - eased)
      setAnimatedShift(nextShift)
      if (progress < 1) animationFrame.current = requestAnimationFrame(animate)
      else {
        animationFrame.current = null
      }
    }
    animationFrame.current = requestAnimationFrame(animate)
    return () => {
      if (animationFrame.current != null) cancelAnimationFrame(animationFrame.current)
      animationFrame.current = null
    }
  }, [anchor, effectiveWindow, targetValues, visiblePoints])

  useEffect(() => () => {
    if (animationFrame.current != null) cancelAnimationFrame(animationFrame.current)
    if (maxAnimationFrame.current != null) cancelAnimationFrame(maxAnimationFrame.current)
  }, [])
  const guideValues = [0, 0.25, 0.5, 0.75, 1]
  const activeIndex = hoverIndex == null ? null : clamp(hoverIndex, 0, Math.max(visiblePoints.length - 1, 0))
  const activePoint = activeIndex == null ? null : visiblePoints[activeIndex]

  const handlePointerMove = (event: ReactPointerEvent<SVGRectElement>) => {
    if (!visiblePoints.length) return
    const svg = event.currentTarget.ownerSVGElement
    if (!svg) return
    // Convert screen coordinates through the SVG transform. The DOM
    // rectangle is inaccurate when a viewBox is letterboxed or resized.
    const matrix = svg.getScreenCTM()
    if (!matrix) return
    const point = svg.createSVGPoint()
    point.x = event.clientX
    point.y = event.clientY
    const local = point.matrixTransform(matrix.inverse())
    const chartX = clamp(local.x, padding.left, width - padding.right)
    const ratio = (chartX - padding.left) / (width - padding.left - padding.right)
    const sampleIndex = Math.round(clamp(ratio, 0, 1) * (effectiveWindow - 1)) - offset
    setHoverIndex(clamp(sampleIndex, 0, visiblePoints.length - 1))
  }

  return (
    <div className="chart-wrap">
      <svg className="telemetry-chart" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" role="img" aria-label={series.map((item) => item.label).join(', ')}>
        <defs>
          {area ? series.map((item, index) => <linearGradient key={item.key} id={`${chartId}-area-${index}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={item.color} stopOpacity="0.02" /><stop offset="100%" stopColor={item.color} stopOpacity="0.24" /></linearGradient>) : null}
          <clipPath id={`${chartId}-plot`}><rect x={padding.left} y={padding.top} width={width - padding.left - padding.right} height={height - padding.top - padding.bottom} /></clipPath>
        </defs>
        {showAxes && guideValues.map((ratio) => {
          const y = padding.top + (height - padding.top - padding.bottom) * (1 - ratio)
          return (
            <g key={ratio}>
              {ratio > 0 ? <line x1={padding.left} x2={width - padding.right} y1={y} y2={y} className="chart-grid-line" /> : null}
              <text x={padding.left - 8} y={y + 3} className="chart-y-label" textAnchor="end">{valueFormatter(animatedMaxValue * ratio, series[0]?.key ?? 'connections')}</text>
            </g>
          )
        })}
        <g clipPath={`url(#${chartId}-plot)`} className={visiblePoints.length ? 'chart-reveal' : undefined} transform={animatedShift ? `translate(${animatedShift} 0)` : undefined}>
          {series.map((item) => {
            const values = animatedValues[series.indexOf(item)] ?? []
            return (
              <g key={item.key}>
                {area ? <path className="chart-series-area" d={areaPathFor(values, animatedMaxValue, offset, effectiveWindow)} fill={`url(#${chartId}-area-${series.indexOf(item)})`} /> : null}
                <path className="chart-series-line" d={linePathFor(values, animatedMaxValue, offset, effectiveWindow)} fill="none" stroke={item.color} strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
                {activeIndex != null && values[activeIndex] != null ? <circle cx={xFor(activeIndex, offset, effectiveWindow)} cy={pointFor(values[activeIndex], animatedMaxValue, activeIndex, offset, effectiveWindow).split(',')[1]} r="3.5" fill="var(--surface)" stroke={item.color} strokeWidth="2" vectorEffect="non-scaling-stroke" /> : null}
              </g>
            )
          })}
        </g>
        {activeIndex != null && activePoint ? (
          <line x1={xFor(activeIndex, offset, effectiveWindow) + animatedShift} x2={xFor(activeIndex, offset, effectiveWindow) + animatedShift} y1={padding.top} y2={height - padding.bottom} className="chart-hover-line" />
        ) : null}
        {visiblePoints.length ? (
          <rect
            className="chart-hit-area"
            x={padding.left}
            y={padding.top}
            width={width - padding.left - padding.right}
            height={height - padding.top - padding.bottom}
            onPointerMove={handlePointerMove}
            onPointerLeave={() => setHoverIndex(null)}
          />
        ) : null}
        {showAxes && visiblePoints.length ? <line x1={padding.left} x2={width - padding.right} y1={height - padding.bottom} y2={height - padding.bottom} className="chart-axis-line" /> : null}
      </svg>
      {activeIndex != null && activePoint ? (
        <div className="chart-tooltip" style={{ left: `${((xFor(activeIndex, offset, effectiveWindow) + animatedShift) / width) * 100}%` }}>
          <time>{new Date(activePoint.time).toLocaleTimeString(locale)}</time>
          {series.map((item) => <span key={item.key}><i style={{ background: item.color }} />{item.label} {valueFormatter(Number(activePoint[item.key]) || 0, item.key)}</span>)}
        </div>
      ) : null}
      {!points.length ? <div className="chart-empty">{emptyLabel === 'Waiting for telemetry' ? t(emptyLabel) : emptyLabel}</div> : null}
      {showAxes ? <div className="chart-axis-labels"><span>{axisLabels?.left ?? t('Older')}</span><span>{axisLabels?.middle ?? t('Last {count} samples', { count: Math.max(visiblePoints.length, 1) })}</span><span>{axisLabels?.right ?? t('Now')}</span></div> : null}
    </div>
  )
}
