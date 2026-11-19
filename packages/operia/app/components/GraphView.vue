<script setup lang="ts">
import { forceCenter, forceCollide, forceLink, forceManyBody, forceSimulation } from 'd3-force'

// Graphe de connaissance : mise en page calculée une fois (pas d'animation),
// rendu SVG. Survol = voisinage mis en évidence ; clic = sélection.
interface Node { id: string, label: string, kind: string, type?: string, summary?: string, x?: number, y?: number }
interface Edge { id: string, from: string, to: string, label: string, kind: string }

const props = defineProps<{ nodes: Node[], edges: Edge[] }>()
const emit = defineEmits<{ select: [node: Node] }>()

const PALETTE: Record<string, string> = {
  product: '#6366f1', service: '#8b5cf6', offer: '#a855f7', feature: '#818cf8',
  segment: '#10b981', customer: '#059669', prospect: '#34d399',
  competitor: '#ef4444', opportunity: '#f97316',
  goal: '#f59e0b', kpi: '#eab308',
  process: '#64748b', tool: '#0ea5e9', channel: '#06b6d4',
}
const color = (node: Node) => (node.kind === 'root' ? '#2b41ea' : PALETTE[node.type ?? ''] ?? '#94a3b8')
const radius = (node: Node) => (node.kind === 'root' ? 22 : node.kind === 'group' ? 13 : 8)

const layout = shallowRef<{ nodes: Node[], links: { edge: Edge, source: Node, target: Node }[], box: string }>({ nodes: [], links: [], box: '0 0 100 100' })
const hover = ref<string | null>(null)

function compute() {
  const nodes: Node[] = props.nodes.map(n => ({ ...n }))
  const byId = new Map(nodes.map(n => [n.id, n]))
  const links = props.edges.filter(e => byId.has(e.from) && byId.has(e.to)).map(e => ({ edge: e, source: byId.get(e.from)!, target: byId.get(e.to)! }))

  const simulation = forceSimulation(nodes as any)
    .force('link', forceLink(links as any).distance((l: any) => (l.edge.kind === 'structure' ? 70 : 110)).strength((l: any) => (l.edge.kind === 'structure' ? 0.9 : 0.15)))
    .force('charge', forceManyBody().strength(-320))
    .force('collide', forceCollide().radius((n: any) => radius(n) + 18))
    .force('center', forceCenter(0, 0))
    .stop()
  for (let i = 0; i < 320; i++) simulation.tick()

  const xs = nodes.map(n => n.x ?? 0)
  const ys = nodes.map(n => n.y ?? 0)
  const pad = 70
  const [minX, maxX, minY, maxY] = [Math.min(...xs, 0) - pad, Math.max(...xs, 0) + pad, Math.min(...ys, 0) - pad, Math.max(...ys, 0) + pad]
  layout.value = { nodes, links, box: `${minX} ${minY} ${maxX - minX} ${maxY - minY}` }
}

watch(() => [props.nodes, props.edges], compute, { immediate: true })

const neighbours = computed(() => {
  if (!hover.value) return null
  const set = new Set([hover.value])
  for (const link of layout.value.links) {
    if (link.source.id === hover.value) set.add(link.target.id)
    if (link.target.id === hover.value) set.add(link.source.id)
  }
  return set
})
const dim = (id: string) => neighbours.value && !neighbours.value.has(id)

// Les groupes (types d'entités) sont traduits ; les entités gardent leur nom.
const labelOf = (node: Node) => (node.kind === 'group' && node.type ? entityTypeLabel(node.type, true) : node.label)
const shortLabel = (node: Node) => {
  const label = labelOf(node)
  return label.length > 26 ? `${label.slice(0, 25)}…` : label
}
</script>

<template>
  <svg :viewBox="layout.box" class="h-[560px] w-full select-none" role="img" :aria-label="$t('components.graph')">
    <g>
      <g v-for="link in layout.links" :key="link.edge.id" :opacity="neighbours && !(neighbours.has(link.source.id) && neighbours.has(link.target.id)) ? 0.12 : 1">
        <line
          :x1="link.source.x" :y1="link.source.y" :x2="link.target.x" :y2="link.target.y"
          :stroke="link.edge.kind === 'relation' ? '#6366f1' : 'var(--border)'"
          :stroke-width="link.edge.kind === 'relation' ? 1.6 : 1"
          :stroke-dasharray="link.edge.kind === 'relation' ? '5 4' : undefined"
        />
        <text v-if="link.edge.kind === 'relation'" :x="((link.source.x ?? 0) + (link.target.x ?? 0)) / 2" :y="((link.source.y ?? 0) + (link.target.y ?? 0)) / 2 - 3" text-anchor="middle" font-size="8" fill="#6366f1">{{ link.edge.label }}</text>
      </g>
    </g>
    <g v-for="node in layout.nodes" :key="node.id" :opacity="dim(node.id) ? 0.2 : 1" :transform="`translate(${node.x}, ${node.y})`" class="cursor-pointer" @mouseenter="hover = node.id" @mouseleave="hover = null" @click="emit('select', node)">
      <circle :r="radius(node)" :fill="color(node)" :fill-opacity="node.kind === 'group' ? 0.25 : 1" :stroke="color(node)" stroke-width="1.5" />
      <text :y="radius(node) + 11" text-anchor="middle" :font-size="node.kind === 'entity' ? 9 : 10.5" :font-weight="node.kind === 'entity' ? 400 : 600" fill="var(--text)">
        {{ shortLabel(node) }}
      </text>
      <title>{{ labelOf(node) }}{{ node.summary ? ` — ${node.summary}` : "" }}</title>
    </g>
  </svg>
</template>
