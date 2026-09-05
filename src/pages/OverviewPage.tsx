
import { Filter, FilterX, Maximize2, Minus, Plus, RotateCcw, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import { IconButton, Panel } from '../components/Ui'
import { TelemetryChart } from '../components/TelemetryChart'
import { useInstances } from '../state/instances'
import { useRuntime } from '../state/runtime'
import type { Rule } from '../types'
import { formatBytes } from '../utils/format'
import { hasPanelCapability } from '../utils/capabilities'
import { useTranslation } from '../i18n'

type RuleFlowPosition = { x: number; y: number }
type RuleFlowSelectionEntry = { ruleKeys: string[]; targetKey: string; colorIndex: number }
type RuleFlowSelection = RuleFlowSelectionEntry[]
type RuleFlowRule = { rule: Rule; sourceIndex: number }
type RuleFlowMemory = {
  positions: Record<string, RuleFlowPosition>
  fullPositions: Record<string, RuleFlowPosition>
  initialLayout: RuleFlowLayout | null
  initialLayoutShape: string
  selection: RuleFlowSelection
  showSelectedOnly: boolean
  filterSelection: RuleFlowSelection | null
  zoom: number
  nextColorIndex: number
}

const ruleFlowMemory = new Map<string, RuleFlowMemory>()

const NODE_WIDTH = 184
const NODE_HEIGHT = 88
const COLUMN_STEP = 210
const FLOW_TOP = 20
const FLOW_BOTTOM = 16
const TARGET_GAP = 48
const MIN_ZOOM = 0.6
const MAX_ZOOM = 1.8

function selectionColor(colorIndex: number) {
  const hue = (colorIndex * 137.508) % 360
  return `hsl(${hue.toFixed(2)} 72% 52%)`
}

function ruleKey(rule: Rule, fallbackIndex = 0) {
  return `rule:${rule.uuid || `${rule.index ?? fallbackIndex}:${rule.type}:${rule.payload}`}`
}

function targetKey(target: string) {
  return `target:${target}`
}

function mergeSelectionEntries(selection: RuleFlowSelection) {
  const merged = new Map<string, RuleFlowSelectionEntry>()
  selection.forEach((entry) => {
    const current = merged.get(entry.targetKey)
    if (!current) {
      merged.set(entry.targetKey, { ...entry, ruleKeys: [...entry.ruleKeys] })
      return
    }
    current.ruleKeys = [...new Set([...current.ruleKeys, ...entry.ruleKeys])]
  })
  return [...merged.values()]
}

function initialRulePosition(side: 'rule' | 'target', index: number, layout: RuleFlowLayout): RuleFlowPosition {
  const rows = side === 'rule' ? layout.ruleRows : layout.targetRows
  const column = Math.floor(index / rows)
  const row = index % rows
  const startX = side === 'rule' ? 18 : 18 + layout.ruleColumns * COLUMN_STEP + TARGET_GAP
  return { x: startX + column * COLUMN_STEP, y: FLOW_TOP + row * layout.rowStep }
}

type RuleFlowLayout = {
  ruleRows: number
  targetRows: number
  ruleColumns: number
  targetColumns: number
  rowStep: number
  width: number
}

function calculateRuleFlowLayout(
  ruleCount: number,
  targetCount: number,
  viewportSize: { width: number; height: number },
  nodeSizes: Record<string, { width: number; height: number }>,
): RuleFlowLayout {
  const usableHeight = Math.max(viewportSize.height - 12, 320)
  const measuredHeight = Math.max(NODE_HEIGHT, ...Object.values(nodeSizes).map((size) => size.height))
  const rowStep = Math.max(100, Math.min(152, measuredHeight + 10))
  const heightRows = Math.max(1, Math.floor(Math.max(0, usableHeight - FLOW_TOP - FLOW_BOTTOM - measuredHeight) / rowStep) + 1)
  const maxRows = Math.max(1, Math.min(12, Math.max(ruleCount, targetCount)))
  const widthBudget = Math.max(viewportSize.width, 720)
  const widthFor = (rows: number) => {
    const ruleColumns = Math.max(1, Math.ceil(ruleCount / rows))
    const targetColumns = Math.max(1, Math.ceil(targetCount / rows))
    const targetStart = 18 + ruleColumns * COLUMN_STEP + TARGET_GAP
    return targetStart + Math.max(0, targetColumns - 1) * COLUMN_STEP + NODE_WIDTH + 18
  }
  const heightFor = (rows: number) => FLOW_TOP + Math.max(0, rows - 1) * rowStep + measuredHeight + FLOW_BOTTOM
  const viewportAspect = widthBudget / Math.max(usableHeight, 320)
  const score = (rows: number) => {
    const width = widthFor(rows)
    const height = heightFor(rows)
    const aspect = width / height
    const horizontalOverflow = Math.max(0, width - widthBudget) / widthBudget
    const verticalOverflow = Math.max(0, height - usableHeight) / usableHeight
    return Math.abs(Math.log(aspect / viewportAspect)) + horizontalOverflow * 4 + verticalOverflow * 1.2
  }

  let ruleRows = Math.min(maxRows, Math.max(1, heightRows))
  let bestScore = score(ruleRows)
  for (let candidate = 1; candidate <= maxRows; candidate += 1) {
    const candidateScore = score(candidate)
    if (candidateScore < bestScore) {
      bestScore = candidateScore
      ruleRows = candidate
    }
  }

  const targetRows = ruleRows
  const ruleColumns = Math.max(1, Math.ceil(ruleCount / ruleRows))
  const targetColumns = Math.max(1, Math.ceil(targetCount / targetRows))
  const targetStart = 18 + ruleColumns * COLUMN_STEP + TARGET_GAP
  return {
    ruleRows,
    targetRows,
    ruleColumns,
    targetColumns,
    rowStep,
    width: Math.max(720, targetStart + Math.max(0, targetColumns - 1) * COLUMN_STEP + NODE_WIDTH + 18),
  }
}

function buildInitialPositions(rules: Rule[], targets: { name: string }[], layout: RuleFlowLayout) {
  const next: Record<string, RuleFlowPosition> = {}
  rules.forEach((rule, index) => {
    next[ruleKey(rule, index)] = initialRulePosition('rule', index, layout)
  })
  targets.forEach((target, index) => {
    next[targetKey(target.name)] = initialRulePosition('target', index, layout)
  })
  return next
}

function RuleFlow({ rules, instanceKey }: { rules: Rule[]; instanceKey: string }) {
  const { t } = useTranslation()
  const savedState = ruleFlowMemory.get(instanceKey)
  const scrollRef = useRef<HTMLDivElement>(null)
  const boardRef = useRef<HTMLDivElement>(null)
  const [positions, setPositions] = useState<Record<string, RuleFlowPosition>>(() => savedState?.positions ?? {})
  const [viewportSize, setViewportSize] = useState({ width: 0, height: 0 })
  const [dragging, setDragging] = useState<string | null>(null)
  const [dragState, setDragState] = useState<{
    id: string
    offsetX: number
    offsetY: number
    groupIds: string[]
    startPositions: Record<string, RuleFlowPosition>
  } | null>(null)
  const [selection, setSelection] = useState<RuleFlowSelection>(() => savedState?.selection ?? [])
  const [showSelectedOnly, setShowSelectedOnly] = useState(() => savedState?.showSelectedOnly ?? false)
  const [filterSelection, setFilterSelection] = useState<RuleFlowSelection | null>(() => savedState?.filterSelection ?? null)
  const [nodeSizes, setNodeSizes] = useState<Record<string, { width: number; height: number }>>({})
  const [zoom, setZoom] = useState(() => savedState?.zoom ?? 1)
  const nodeRefs = useRef<Record<string, HTMLDivElement | null>>({})
  const fullPositions = useRef<Record<string, RuleFlowPosition>>(savedState?.fullPositions ?? savedState?.positions ?? {})
  const initialLayout = useRef<RuleFlowLayout | null>(savedState?.initialLayout ?? null)
  const initialLayoutShape = useRef(savedState?.initialLayoutShape ?? '')
  const zoomRef = useRef(savedState?.zoom ?? 1)
  const dragOrigin = useRef({ x: 0, y: 0 })
  const dragMoved = useRef(false)
  const nextColorIndex = useRef(savedState?.nextColorIndex ?? 1)
  const reflowPending = useRef(false)

  useEffect(() => {
    if (!showSelectedOnly) fullPositions.current = positions
    ruleFlowMemory.set(instanceKey, {
      positions,
      fullPositions: fullPositions.current,
      initialLayout: initialLayout.current,
      initialLayoutShape: initialLayoutShape.current,
      selection,
      showSelectedOnly,
      filterSelection,
      zoom,
      nextColorIndex: nextColorIndex.current,
    })
  }, [filterSelection, instanceKey, positions, selection, showSelectedOnly, zoom])

  const targets = useMemo(() => {
    const counts = new Map<string, number>()
    rules.forEach((rule) => {
      const target = rule.proxy || 'Direct'
      counts.set(target, (counts.get(target) ?? 0) + 1)
    })
    return [...counts.entries()]
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([name, count]) => ({ name, count }))
  }, [rules])

  const visibleRules = useMemo<RuleFlowRule[]>(() => rules
    .map((rule, sourceIndex) => ({ rule, sourceIndex }))
    .filter(({ rule, sourceIndex }) => !showSelectedOnly || filterSelection?.some((entry) => entry.ruleKeys.includes(ruleKey(rule, sourceIndex)))), [filterSelection, rules, showSelectedOnly])
  const visibleTargets = useMemo(() => showSelectedOnly ? targets.filter((target) => filterSelection?.some((entry) => entry.targetKey === targetKey(target.name))) : targets, [filterSelection, showSelectedOnly, targets])
  const renderedSelection = useMemo(
    () => mergeSelectionEntries(showSelectedOnly ? filterSelection ?? selection : selection),
    [filterSelection, selection, showSelectedOnly],
  )

  const layout = useMemo(
    () => calculateRuleFlowLayout(visibleRules.length, visibleTargets.length, viewportSize, nodeSizes),
    [nodeSizes, viewportSize, visibleRules.length, visibleTargets.length],
  )
  const firstRenderLayout = useMemo(
    () => calculateRuleFlowLayout(rules.length, targets.length, viewportSize, {}),
    [rules.length, targets.length, viewportSize],
  )

  useEffect(() => {
    if (!viewportSize.width || !viewportSize.height) return
    const shape = `${rules.length}:${targets.map((target) => target.name).join('\u0000')}`
    if (!initialLayout.current || initialLayoutShape.current !== shape) {
      initialLayout.current = firstRenderLayout
      initialLayoutShape.current = shape
    }
    const initialRules = showSelectedOnly ? visibleRules : rules.map((rule, sourceIndex) => ({ rule, sourceIndex }))
    const initialTargets = showSelectedOnly ? visibleTargets : targets
    const placementLayout = showSelectedOnly ? layout : initialLayout.current
    setPositions((current) => {
      const next = { ...current }
      let changed = false
      initialRules.forEach(({ rule, sourceIndex }, index) => {
        const key = ruleKey(rule, sourceIndex)
        if (!next[key]) {
          next[key] = initialRulePosition('rule', index, placementLayout)
          changed = true
        }
      })
      initialTargets.forEach((target, index) => {
        const key = targetKey(target.name)
        if (!next[key]) {
          next[key] = initialRulePosition('target', index, placementLayout)
          changed = true
        }
      })
      const valid = new Set([...rules.map((rule, sourceIndex) => ruleKey(rule, sourceIndex)), ...targets.map((target) => targetKey(target.name))])
      const filtered = Object.fromEntries(Object.entries(next).filter(([key]) => valid.has(key)))
      if (Object.keys(filtered).length !== Object.keys(next).length) changed = true
      return changed ? filtered : current
    })
  }, [firstRenderLayout, layout, rules, showSelectedOnly, targets, viewportSize.height, viewportSize.width, visibleRules, visibleTargets])

  useEffect(() => {
    if (!reflowPending.current) return
    reflowPending.current = false
    setPositions((current) => {
      const next = { ...current }
      visibleRules.forEach(({ rule, sourceIndex }, index) => {
        next[ruleKey(rule, sourceIndex)] = initialRulePosition('rule', index, layout)
      })
      visibleTargets.forEach((target, index) => {
        next[targetKey(target.name)] = initialRulePosition('target', index, layout)
      })
      return next
    })
  }, [layout, visibleRules, visibleTargets])

  useEffect(() => {
    if (!scrollRef.current) return
    const updateSize = () => setViewportSize({
      width: scrollRef.current?.clientWidth ?? 0,
      height: scrollRef.current?.clientHeight ?? 0,
    })
    updateSize()
    const observer = new ResizeObserver(updateSize)
    observer.observe(scrollRef.current)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver((entries) => {
      setNodeSizes((current) => {
        const next = { ...current }
        let changed = false
        entries.forEach((entry) => {
          const key = entry.target.getAttribute('data-rule-flow-key')
          if (!key) return
          const element = entry.target as HTMLElement
          const width = element.offsetWidth
          const height = element.offsetHeight
          if (next[key]?.width === width && next[key]?.height === height) return
          next[key] = { width, height }
          changed = true
        })
        return changed ? next : current
      })
    })
    Object.values(nodeRefs.current).forEach((node) => { if (node) observer.observe(node) })
    return () => observer.disconnect()
  }, [visibleRules, visibleTargets])

  const nodeSize = (key: string) => nodeSizes[key] ?? { width: NODE_WIDTH, height: NODE_HEIGHT }
  const rowCount = Math.max(layout.ruleRows, layout.targetRows)
  const boardHeight = Math.max(
    320,
    FLOW_TOP + Math.max(0, rowCount - 1) * layout.rowStep + NODE_HEIGHT + FLOW_BOTTOM,
    ...visibleRules.map(({ rule, sourceIndex }, index) => (positions[ruleKey(rule, sourceIndex)]?.y ?? initialRulePosition('rule', index, layout).y) + nodeSize(ruleKey(rule, sourceIndex)).height + 10),
    ...visibleTargets.map((target, index) => (positions[targetKey(target.name)]?.y ?? initialRulePosition('target', index, layout).y) + nodeSize(targetKey(target.name)).height + 10),
  )
  const boardWidth = Math.max(layout.width, viewportSize.width, 720)
  const boardPosition = (key: string, side: 'rule' | 'target', index: number) => positions[key] ?? initialRulePosition(side, index, layout)
  const matchingSelections = (key: string, side: 'rule' | 'target') => renderedSelection.filter((entry) => side === 'rule'
    ? entry.ruleKeys.includes(key)
    : entry.targetKey === key)
  const nodeSelectionClass = (key: string, side: 'rule' | 'target') => {
    const matches = matchingSelections(key, side)
    return matches.length ? 'is-selected' : ''
  }
  const selectionStyle = (key: string, side: 'rule' | 'target') => {
    const matches = matchingSelections(key, side)
    return matches.length ? { '--selection-color': selectionColor(matches[matches.length - 1].colorIndex) } as CSSProperties : undefined
  }
  const hasRule = (key: string) => renderedSelection.some((entry) => entry.ruleKeys.includes(key))

  const selectRoute = (target: string, additive: boolean) => {
    const key = targetKey(target)
    const relatedRules = rules.flatMap((rule, index) => (rule.proxy || 'Direct') === target ? [ruleKey(rule, index)] : [])
    const colorIndex = additive ? nextColorIndex.current++ : 0
    setSelection((current) => {
      const normalized = mergeSelectionEntries(current)
      if (!additive) return [{ ruleKeys: relatedRules, targetKey: key, colorIndex: 0 }]
      if (normalized.some((entry) => entry.targetKey === key)) return normalized.filter((entry) => entry.targetKey !== key)
      return [...normalized, { ruleKeys: relatedRules, targetKey: key, colorIndex }]
    })
  }

  const selectRule = (rule: Rule, _index: number, additive: boolean) => {
    selectRoute(rule.proxy || 'Direct', additive)
  }

  const selectTarget = (target: string, additive: boolean) => {
    selectRoute(target, additive)
  }

  const selectConnection = (_ruleId: string, routeId: string, additive: boolean) => {
    selectRoute(routeId.replace(/^target:/, ''), additive)
  }

  const resetLayout = () => {
    reflowPending.current = false
    const shape = `${rules.length}:${targets.map((target) => target.name).join('\u0000')}`
    const placementLayout = initialLayout.current && initialLayoutShape.current === shape
      ? initialLayout.current
      : firstRenderLayout
    initialLayout.current = placementLayout
    initialLayoutShape.current = shape
    const next = buildInitialPositions(rules, targets, placementLayout)
    fullPositions.current = next
    setPositions(next)
    setSelection([])
    setShowSelectedOnly(false)
    setFilterSelection(null)
  }

  const positionFor = (id: string, side: 'rule' | 'target') => {
    if (positions[id]) return positions[id]
    const index = side === 'rule'
      ? visibleRules.findIndex(({ rule, sourceIndex }) => ruleKey(rule, sourceIndex) === id)
      : visibleTargets.findIndex((target) => targetKey(target.name) === id)
    return initialRulePosition(side, Math.max(0, index), layout)
  }

  const highlightedIds = (side: 'rule' | 'target', sourceId: string) => {
    const ids = side === 'rule'
      ? visibleRules.map(({ rule, sourceIndex }) => ruleKey(rule, sourceIndex))
      : visibleTargets.map((target) => targetKey(target.name))
    const sourceSelection = renderedSelection.filter((entry) => side === 'rule'
      ? entry.ruleKeys.includes(sourceId)
      : entry.targetKey === sourceId)
    const colorIndexes = new Set(sourceSelection.map((entry) => entry.colorIndex))
    return ids.filter((id) => side === 'rule'
      ? renderedSelection.some((entry) => colorIndexes.has(entry.colorIndex) && entry.ruleKeys.includes(id))
      : renderedSelection.some((entry) => colorIndexes.has(entry.colorIndex) && entry.targetKey === id))
  }

  const startDrag = (id: string, side: 'rule' | 'target', event: React.PointerEvent<HTMLDivElement>) => {
    if (!event.isPrimary || !boardRef.current) return
    event.preventDefault()
    const rect = boardRef.current.getBoundingClientRect()
    const position = positionFor(id, side)
    const selectedIds = event.ctrlKey || event.metaKey ? highlightedIds(side, id) : []
    const groupIds = selectedIds.includes(id) ? selectedIds : [id]
    const startPositions = Object.fromEntries(groupIds.map((groupId) => [groupId, positionFor(groupId, side)]))
    dragOrigin.current = { x: event.clientX, y: event.clientY }
    dragMoved.current = false
    setDragState({
      id,
      offsetX: (event.clientX - rect.left) / zoomRef.current - position.x,
      offsetY: (event.clientY - rect.top) / zoomRef.current - position.y,
      groupIds,
      startPositions,
    })
    setDragging(id)
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  const moveDrag = (id: string, event: React.PointerEvent<HTMLDivElement>) => {
    if (!dragState || dragState.id !== id || !boardRef.current) return
    if (!dragMoved.current) {
      const distance = Math.hypot(event.clientX - dragOrigin.current.x, event.clientY - dragOrigin.current.y)
      if (distance < 5) return
      dragMoved.current = true
    }
    const rect = boardRef.current.getBoundingClientRect()
    const x = (event.clientX - rect.left) / zoomRef.current - dragState.offsetX
    const y = (event.clientY - rect.top) / zoomRef.current - dragState.offsetY
    const primaryStart = dragState.startPositions[id]
    const deltaX = x - primaryStart.x
    const deltaY = y - primaryStart.y
    const minDeltaX = Math.max(...dragState.groupIds.map((groupId) => 8 - dragState.startPositions[groupId].x))
    const maxDeltaX = Math.min(...dragState.groupIds.map((groupId) => boardWidth - nodeSize(groupId).width - 8 - dragState.startPositions[groupId].x))
    const minDeltaY = Math.max(...dragState.groupIds.map((groupId) => 8 - dragState.startPositions[groupId].y))
    const maxDeltaY = Math.min(...dragState.groupIds.map((groupId) => boardHeight - nodeSize(groupId).height - 8 - dragState.startPositions[groupId].y))
    const boundedDeltaX = Math.min(maxDeltaX, Math.max(minDeltaX, deltaX))
    const boundedDeltaY = Math.min(maxDeltaY, Math.max(minDeltaY, deltaY))
    setPositions((current) => {
      const next = { ...current }
      dragState.groupIds.forEach((groupId) => {
        const start = dragState.startPositions[groupId]
        next[groupId] = { x: start.x + boundedDeltaX, y: start.y + boundedDeltaY }
      })
      return next
    })
  }

  const stopDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId)
    setDragging(null)
    setDragState(null)
  }

  const finishRulePointer = (rule: Rule, index: number, event: React.PointerEvent<HTMLDivElement>) => {
    const moved = dragMoved.current
    stopDrag(event)
    if (!moved) selectRule(rule, index, event.metaKey || event.ctrlKey)
  }

  const finishTargetPointer = (target: string, event: React.PointerEvent<HTMLDivElement>) => {
    const moved = dragMoved.current
    stopDrag(event)
    if (!moved) selectTarget(target, event.metaKey || event.ctrlKey)
  }

  const toggleSelectionFilter = () => {
    if (showSelectedOnly) {
      reflowPending.current = false
      setShowSelectedOnly(false)
      setFilterSelection(null)
      setSelection([])
      setPositions(fullPositions.current)
      return
    }
    if (!selection.length) return
    reflowPending.current = true
    fullPositions.current = positions
    setFilterSelection(mergeSelectionEntries(selection))
    setShowSelectedOnly(true)
  }

  const zoomAt = (nextZoom: number, clientX?: number, clientY?: number) => {
    const container = scrollRef.current
    const previousZoom = zoomRef.current
    const boundedZoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, nextZoom))
    if (boundedZoom === previousZoom) return

    if (!container) {
      zoomRef.current = boundedZoom
      setZoom(boundedZoom)
      return
    }

    const rect = container.getBoundingClientRect()
    const localX = clientX == null ? rect.width / 2 : clientX - rect.left
    const localY = clientY == null ? rect.height / 2 : clientY - rect.top
    const boardPointX = (container.scrollLeft + localX) / previousZoom
    const boardPointY = (container.scrollTop + localY) / previousZoom
    zoomRef.current = boundedZoom
    setZoom(boundedZoom)

    requestAnimationFrame(() => {
      if (!scrollRef.current) return
      scrollRef.current.scrollLeft = Math.max(0, boardPointX * boundedZoom - localX)
      scrollRef.current.scrollTop = Math.max(0, boardPointY * boundedZoom - localY)
    })
  }

  useEffect(() => {
    const container = scrollRef.current
    if (!container) return

    const preventBrowserZoom = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return
      event.preventDefault()
      event.stopPropagation()
      zoomAt(zoomRef.current * Math.exp(-event.deltaY * 0.0022), event.clientX, event.clientY)
    }
    const preventGestureZoom = (event: Event) => {
      event.preventDefault()
      event.stopPropagation()
    }

    container.addEventListener('wheel', preventBrowserZoom, { passive: false })
    container.addEventListener('gesturestart', preventGestureZoom, { passive: false })
    container.addEventListener('gesturechange', preventGestureZoom, { passive: false })
    container.addEventListener('gestureend', preventGestureZoom, { passive: false })
    return () => {
      container.removeEventListener('wheel', preventBrowserZoom)
      container.removeEventListener('gesturestart', preventGestureZoom)
      container.removeEventListener('gesturechange', preventGestureZoom)
      container.removeEventListener('gestureend', preventGestureZoom)
    }
  }, [])

  return (
    <div className="rule-flow-wrap">
      <div className="rule-flow-actions">
        <IconButton label={t('Clear rule flow selection')} icon={<X size={14} />} disabled={!selection.length && !showSelectedOnly} onClick={() => setSelection([])} />
        <IconButton label={t(showSelectedOnly ? 'Show all rule flow nodes' : 'Show selected rule flow nodes')} icon={showSelectedOnly ? <FilterX size={14} /> : <Filter size={14} />} active={showSelectedOnly} disabled={!selection.length && !showSelectedOnly} onClick={toggleSelectionFilter} />
        <IconButton label={t('Reset rule flow layout')} icon={<RotateCcw size={14} />} onClick={resetLayout} />
        <span className="rule-flow-zoom-value" aria-label={t('Rule flow zoom {percent} percent', { percent: Math.round(zoom * 100) })}>{Math.round(zoom * 100)}%</span>
        <IconButton label={t('Zoom out rule flow')} icon={<Minus size={14} />} disabled={zoom <= MIN_ZOOM} onClick={() => zoomAt(zoom - 0.1)} />
        <IconButton label={t('Reset rule flow zoom')} icon={<Maximize2 size={14} />} disabled={zoom === 1} onClick={() => zoomAt(1)} />
        <IconButton label={t('Zoom in rule flow')} icon={<Plus size={14} />} disabled={zoom >= MAX_ZOOM} onClick={() => zoomAt(zoom + 0.1)} />
      </div>
      <div className="rule-flow-scroll" ref={scrollRef}>
      <div className="rule-flow-zoom-space" style={{ width: `${boardWidth * zoom}px`, height: `${boardHeight * zoom}px` }}>
      <div className="rule-flow-board" ref={boardRef} style={{ width: `${boardWidth}px`, minHeight: `${boardHeight}px`, transform: `scale(${zoom})` }} onClick={() => setSelection([])}>
        <svg className="rule-flow-edges" viewBox={`0 0 ${boardWidth} ${boardHeight}`} aria-hidden="true">
          <defs>
            <marker id="rule-flow-arrow" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto" markerUnits="strokeWidth">
              <path d="M0,0 L7,3.5 L0,7 Z" fill="var(--accent)" />
            </marker>
          </defs>
          {visibleRules.map(({ rule, sourceIndex }, index) => {
            const ruleId = ruleKey(rule, sourceIndex)
            const routeName = rule.proxy || 'Direct'
            const routeId = targetKey(routeName)
            const from = boardPosition(ruleId, 'rule', index)
            const to = boardPosition(routeId, 'target', Math.max(0, visibleTargets.findIndex((target) => target.name === routeName)))
            const fromSize = nodeSize(ruleId)
            const toSize = nodeSize(routeId)
            const fromX = from.x + fromSize.width
            const fromY = from.y + fromSize.height / 2
            const toX = to.x
            const toY = to.y + toSize.height / 2
            const curve = Math.max(8, Math.abs(toX - fromX) * 0.38)
            const matching = renderedSelection.filter((entry) => entry.targetKey === routeId && entry.ruleKeys.includes(ruleId))
            const active = matching.length > 0
            const colorIndex = matching.length ? matching[matching.length - 1].colorIndex : 0
            return <path key={ruleId} className={active ? 'is-active' : ''} style={active ? { '--selection-color': selectionColor(colorIndex) } as CSSProperties : undefined} d={`M ${fromX} ${fromY} C ${fromX + curve} ${fromY}, ${toX - curve} ${toY}, ${toX} ${toY}`} markerEnd="url(#rule-flow-arrow)" onClick={(event) => { event.stopPropagation(); selectConnection(ruleId, routeId, event.metaKey || event.ctrlKey) }} />
          })}
        </svg>

        {visibleRules.map(({ rule, sourceIndex }, index) => {
          const key = ruleKey(rule, sourceIndex)
          const position = boardPosition(key, 'rule', index)
          const disabled = rule.disabled ?? rule.extra?.disabled
          const selected = hasRule(key)
          return (
            <div
              key={key}
              ref={(node) => { nodeRefs.current[key] = node }}
              data-rule-flow-key={key}
              className={`rule-flow-node rule-flow-node--rule ${disabled ? 'is-disabled' : ''} ${nodeSelectionClass(key, 'rule')} ${dragging === key ? 'is-dragging' : ''}`}
              style={{ left: `${position.x}px`, top: `${position.y}px`, ...selectionStyle(key, 'rule') }}
              onPointerDown={(event) => startDrag(key, 'rule', event)}
              onPointerMove={(event) => moveDrag(key, event)}
              onPointerUp={(event) => finishRulePointer(rule, sourceIndex, event)}
              onPointerCancel={(event) => { dragMoved.current = true; stopDrag(event) }}
              onClick={(event) => { event.stopPropagation() }}
              onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); selectRule(rule, sourceIndex, event.metaKey || event.ctrlKey) } }}
              role="button"
              tabIndex={0}
              aria-pressed={selected}
              aria-label={t('Rule {index}: {type}', { index: index + 1, type: rule.type })}
            >
              <span className="rule-flow-node__index">{String(index + 1).padStart(2, '0')}</span>
              <div>
                <strong>{rule.type}</strong>
                <span>{rule.payload || 'Matches all traffic'}</span>
              </div>
            </div>
          )
        })}
        {visibleTargets.map((target, index) => {
          const key = targetKey(target.name)
          const position = boardPosition(key, 'target', index)
          const selected = matchingSelections(key, 'target').length > 0
          return (
            <div
              key={key}
              ref={(node) => { nodeRefs.current[key] = node }}
              data-rule-flow-key={key}
              className={`rule-flow-node rule-flow-node--target ${nodeSelectionClass(key, 'target')} ${dragging === key ? 'is-dragging' : ''}`}
              style={{ left: `${position.x}px`, top: `${position.y}px`, ...selectionStyle(key, 'target') }}
              onPointerDown={(event) => startDrag(key, 'target', event)}
              onPointerMove={(event) => moveDrag(key, event)}
              onPointerUp={(event) => finishTargetPointer(target.name, event)}
              onPointerCancel={(event) => { dragMoved.current = true; stopDrag(event) }}
              onClick={(event) => { event.stopPropagation() }}
              onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); selectTarget(target.name, event.metaKey || event.ctrlKey) } }}
              role="button"
              tabIndex={0}
              aria-pressed={selected}
              aria-label={t('Route target {name}', { name: target.name })}
            >
              <span className="rule-flow-node__index rule-flow-node__index--target">{String(index + 1).padStart(2, '0')}</span>
              <span className="rule-flow-node__target-dot" aria-hidden="true" />
              <div>
                <strong>{target.name}</strong>
                <span>{target.count} {target.count === 1 ? 'rule' : 'rules'}</span>
              </div>
            </div>
          )
        })}
      </div>
      </div>
      </div>
    </div>
  )
}

export function OverviewPage() {
  const { t } = useTranslation()
  const runtime = useRuntime()
  const { activeInstance } = useInstances()
  const flowInstanceKey = activeInstance?.id ?? 'no-instance'
  const canRules = hasPanelCapability(runtime.backendProfile, 'rules', runtime.version)

  return (
    <div className="stack overview-page">
      <div className="charts-grid">
        <Panel title={t('Traffic history')}>
          <TelemetryChart
            points={runtime.history}
            area
            yAxisFloor={64 * 1024}
            series={[
              { key: 'down', label: t('Download'), color: 'var(--good)' },
              { key: 'up', label: t('Upload'), color: 'var(--accent)' },
            ]}
            valueFormatter={(value) => `${formatBytes(value, 0)}/s`}
          />
        </Panel>
        <Panel title={t('Connections history')}>
          <TelemetryChart
            points={runtime.history}
            area
            yAxisFloor={10}
            series={[{ key: 'connections', label: t('Connections'), color: 'var(--warn)' }]}
            valueFormatter={(value) => String(Math.round(value))}
          />
        </Panel>
        <Panel title={t('Memory history')}>
          <TelemetryChart
            points={runtime.history}
            area
            yAxisFloor={64 * 1024 * 1024}
            series={[{ key: 'memory', label: t('Memory'), color: 'var(--purple)' }]}
            valueFormatter={(value) => formatBytes(value, 0)}
          />
        </Panel>
      </div>
      {canRules ? <Panel title={t('Rule flow')} actions={<span className="rule-flow-count">{t('{count} rules', { count: runtime.rules.length })}</span>}>
        {runtime.rules.length ? <RuleFlow key={flowInstanceKey} instanceKey={flowInstanceKey} rules={runtime.rules} /> : <div className="rule-flow-empty">{t('Rules will appear after the active backend is connected.')}</div>}
      </Panel> : null}
    </div>
  )
}
