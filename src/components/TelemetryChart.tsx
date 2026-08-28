import { useMemo, useState } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'
import type { TelemetryPoint } from '../types'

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

function xFor(index: number, offset: number) {
  const innerWidth = width - padding.left - padding.right
  return padding.left + ((offset + index) / (chartWindow - 1)) * innerWidth
}

function pointFor(value: number, max: number, index: number, offset: number) {
  const innerHeight = height - padding.top - padding.bottom
  const y = padding.top + innerHeight - (value / max) * innerHeight
  return `${xFor(index, offset).toFixed(1)},${y.toFixed(1)}`
}

function coordinatesFor(values: number[], max: number, offset: number) {
  return values.map((value, index) => {
    const [x, y] = pointFor(value, max, index, offset).split(',')
    return { x, y }
  })
}

function linePathFor(values: number[], max: number, offset: number) {
  const coordinates = coordinatesFor(values, max, offset)
  if (!coordinates.length) return ''
  if (coordinates.length === 1) return `M ${coordinates[0].x} ${coordinates[0].y}`
  return `M ${coordinates[0].x} ${coordinates[0].y} ${coordinates.slice(1).map((point, index) => {
    const previous = coordinates[index]
    const middleX = ((Number(previous.x) + Number(point.x)) / 2).toFixed(1)
    return `Q ${middleX} ${previous.y} ${point.x} ${point.y}`
  }).join(' ')}`
}

function areaPathFor(values: number[], max: number, offset: number) {
  const coordinates = coordinatesFor(values, max, offset)
  if (!coordinates.length) return ''
  const baseline = height - padding.bottom
  return `${linePathFor(values, max, offset)} L ${xFor(values.length - 1, offset).toFixed(1)} ${baseline} L ${xFor(0, offset).toFixed(1)} ${baseline} Z`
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

export function TelemetryChart({
  points,
  series,
  area = false,
  yAxisFloor = 0,
  valueFormatter = (value) => String(Math.round(value)),
  emptyLabel = 'Waiting for telemetry',
}: {
  points: TelemetryPoint[]
  series: Series[]
  area?: boolean
  yAxisFloor?: number
  valueFormatter?: ValueFormatter
  emptyLabel?: string
}) {
  const [hoverIndex, setHoverIndex] = useState<number | null>(null)
  const visiblePoints = useMemo(() => points.slice(-chartWindow), [points])
  const offset = chartWindow - visiblePoints.length
  const rawMax = Math.max(yAxisFloor, ...series.flatMap((item) => visiblePoints.map((point) => Number(point[item.key]) || 0)))
  const maxValue = roundedAxisMax(Math.max(1, rawMax))
  const guideValues = [0, 0.25, 0.5, 0.75, 1]
  const activeIndex = hoverIndex == null ? null : clamp(hoverIndex, 0, Math.max(visiblePoints.length - 1, 0))
  const activePoint = activeIndex == null ? null : visiblePoints[activeIndex]

  const handlePointerMove = (event: ReactPointerEvent<SVGRectElement>) => {
    if (!visiblePoints.length) return
    const svg = event.currentTarget.ownerSVGElement
    if (!svg) return
    const rect = svg.getBoundingClientRect()
    const chartX = clamp(((event.clientX - rect.left) / rect.width) * width, padding.left, width - padding.right)
    const ratio = (chartX - padding.left) / (width - padding.left - padding.right)
    setHoverIndex(Math.round(ratio * (visiblePoints.length - 1)))
  }

  return (
    <div className="chart-wrap">
      <svg className="telemetry-chart" viewBox={`0 0 ${width} ${height}`} role="img" aria-label={series.map((item) => item.label).join(', ')}>
        {guideValues.map((ratio) => {
          const y = padding.top + (height - padding.top - padding.bottom) * (1 - ratio)
          return (
            <g key={ratio}>
              {ratio > 0 ? <line x1={padding.left} x2={width - padding.right} y1={y} y2={y} className="chart-grid-line" /> : null}
              <text x={padding.left - 8} y={y + 3} className="chart-y-label" textAnchor="end">{valueFormatter(maxValue * ratio, series[0]?.key ?? 'connections')}</text>
            </g>
          )
        })}
        <g className={visiblePoints.length ? 'chart-reveal' : undefined}>
          {series.map((item) => {
            const values = visiblePoints.map((point) => Number(point[item.key]) || 0)
            return (
              <g key={item.key}>
                {area ? <path d={areaPathFor(values, maxValue, offset)} fill={item.color} fillOpacity="0.16" /> : null}
                <path d={linePathFor(values, maxValue, offset)} fill="none" stroke={item.color} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
                {activeIndex != null && values[activeIndex] != null ? <circle cx={xFor(activeIndex, offset)} cy={pointFor(values[activeIndex], maxValue, activeIndex, offset).split(',')[1]} r="3.5" fill="var(--surface)" stroke={item.color} strokeWidth="2" vectorEffect="non-scaling-stroke" /> : null}
              </g>
            )
          })}
        </g>
        {activeIndex != null && activePoint ? (
          <line x1={xFor(activeIndex, offset)} x2={xFor(activeIndex, offset)} y1={padding.top} y2={height - padding.bottom} className="chart-hover-line" />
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
        {visiblePoints.length ? <line x1={padding.left} x2={width - padding.right} y1={height - padding.bottom} y2={height - padding.bottom} className="chart-axis-line" /> : null}
      </svg>
      {activeIndex != null && activePoint ? (
        <div className="chart-tooltip" style={{ left: `${(xFor(activeIndex, offset) / width) * 100}%` }}>
          <time>{new Date(activePoint.time).toLocaleTimeString()}</time>
          {series.map((item) => <span key={item.key}><i style={{ background: item.color }} />{item.label} {valueFormatter(Number(activePoint[item.key]) || 0, item.key)}</span>)}
        </div>
      ) : null}
      {!points.length ? <div className="chart-empty">{emptyLabel}</div> : null}
      <div className="chart-axis-labels"><span>Older</span><span>Last {Math.max(visiblePoints.length, 1)} samples</span><span>Now</span></div>
    </div>
  )
}
