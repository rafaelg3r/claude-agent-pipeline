// The desktop pane as one SVG card: flow of the five agents, loop arrow, share bars, totals.
// Colors: dataviz reference palette, categorical slots 1-5 in fixed order (validated defaults).

export type CardRow = {
  label: string
  slot: 1 | 2 | 3 | 4 | 5
  state: 'running' | 'done' | 'idle'
  tokens: number
  usd: number
  runs: number
}

export type CardData = {
  isEnabled: boolean
  rows: readonly CardRow[]
  cycles: number
  agentsTokens: number
  agentsUsd: number
  mainUsd: number
  totalUsd: number
}

export const fmtTokens = (n: number) =>
  n >= 1_000_000 ? `${(n / 1_000_000).toFixed(2)}M` : n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n)

export const fmtUsd = (n: number) => `$${n.toFixed(n < 1 ? 3 : 2)}`

const W = 320
const ROW_H = 68
const TOP = 112
const RAIL_X = 30
const TEXT_X = 56
const BAR_W = W - TEXT_X - 16

const STYLE = `
.c{--bg:#ffffff;--edge:#e6e6e6;--t1:#191919;--t2:#666666;--track:#efefef;--line:#d9d9d9;--node:#ffffff;
--s1:#257de0;--s2:#f47230;--s3:#00b894;--s4:#f2a600;--s5:#ee7fac;--good:#0aac23;--off:#9c9c9c}
@media (prefers-color-scheme:dark){.c{--bg:#191919;--edge:#2e2e2e;--t1:#efefef;--t2:#9c9c9c;--track:#383838;--line:#454545;--node:#191919;
--s1:#338ced;--s2:#e76624;--s3:#00a888;--s4:#d28e05;--s5:#e24d8b}}
text{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Inter,sans-serif;fill:var(--t1)}
.k{font-size:10px;letter-spacing:.08em;font-weight:600;fill:var(--t2)}
.hero{font-size:30px;font-weight:600;font-variant-numeric:tabular-nums;letter-spacing:-.02em}
.sub{font-size:11.5px;fill:var(--t2);font-variant-numeric:tabular-nums}
.name{font-size:13.5px;font-weight:600}
.meta{font-size:11.5px;fill:var(--t2);font-variant-numeric:tabular-nums}
.state{font-size:10.5px;font-weight:600}
.num{font-size:11px;font-weight:700;fill:var(--t2)}
.row:hover .hl{opacity:1}
.hl{opacity:0;transition:opacity .15s}
.pulse{transform-box:fill-box;transform-origin:center;animation:p 1.6s ease-out infinite}
@keyframes p{0%{opacity:.55;transform:scale(1)}100%{opacity:0;transform:scale(2.1)}}
@media (prefers-reduced-motion:reduce){.pulse{animation:none;opacity:.35}}
`

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

function row(r: CardRow, i: number, maxTokens: number) {
  const y = TOP + i * ROW_H
  const cy = y + 14
  const color = `var(--s${r.slot})`
  const isOn = r.state !== 'idle'
  const share = maxTokens > 0 ? r.tokens / maxTokens : 0
  const barLen = r.tokens > 0 ? Math.max(8, Math.round(BAR_W * share)) : 0
  const state =
    r.state === 'running'
      ? `<text class="state" x="${W - 16}" y="${cy + 4.5}" text-anchor="end"><tspan style="fill:${color}">●</tspan> rodando</text>`
      : r.state === 'done'
        ? `<text class="state" x="${W - 16}" y="${cy + 4.5}" text-anchor="end" style="fill:var(--t2)">✓ concluído</text>`
        : `<text class="state" x="${W - 16}" y="${cy + 4.5}" text-anchor="end" style="fill:var(--off)">aguardando</text>`
  const tip = `${r.label}: ${String(r.tokens).replace(/\B(?=(\d{3})+(?!\d))/g, '.')} tokens, ${fmtUsd(r.usd)}, ${r.runs} execução(ões)`
  return `<g class="row"><title>${esc(tip)}</title>
<rect class="hl" x="8" y="${y - 6}" width="${W - 16}" height="${ROW_H - 8}" rx="10" fill="var(--track)"/>
${r.state === 'running' ? `<circle class="pulse" cx="${RAIL_X}" cy="${cy}" r="11" fill="${color}"/>` : ''}
<circle cx="${RAIL_X}" cy="${cy}" r="11" fill="${isOn ? color : 'var(--node)'}" stroke="${isOn ? color : 'var(--line)'}" stroke-width="1.5"/>
<text class="num" x="${RAIL_X}" y="${cy + 4}" text-anchor="middle" style="fill:${isOn ? '#ffffff' : 'var(--t2)'}">${i + 1}</text>
<text class="name" x="${TEXT_X}" y="${cy + 5}"${isOn ? '' : ' style="fill:var(--t2)"'}>${esc(r.label)}</text>
${state}
<text class="meta" x="${TEXT_X}" y="${cy + 24}">${fmtTokens(r.tokens)} tokens · ${fmtUsd(r.usd)} · ${r.runs}×</text>
<rect x="${TEXT_X}" y="${cy + 33}" width="${BAR_W}" height="6" rx="3" fill="var(--track)"/>
${barLen ? `<rect x="${TEXT_X}" y="${cy + 33}" width="${barLen}" height="6" rx="3" fill="${color}"/>` : ''}
</g>`
}

// The desktop shrinks an Svg drawn without a size: the caller passes these as its width/height.
export const cardSize = (d: CardData, width: number) => {
  const h = TOP + d.rows.length * ROW_H + 8 + 74
  return { width, height: Math.round((h * width) / W) }
}

export function cardSvg(d: CardData): string {
  const maxTokens = Math.max(0, ...d.rows.map(r => r.tokens))
  const flowEnd = TOP + (d.rows.length - 1) * ROW_H + 14
  const footY = TOP + d.rows.length * ROW_H + 8
  const H = footY + 74
  // Loop: from the critic's node (4) back to the creator's (2), left of the rail.
  const yCrit = TOP + 3 * ROW_H + 14
  const yCre = TOP + 1 * ROW_H + 14
  const loop = `<path d="M ${RAIL_X - 12} ${yCrit} C 4 ${yCrit}, 4 ${yCre}, ${RAIL_X - 14} ${yCre}" fill="none" stroke="var(--t2)" stroke-width="1.25" stroke-dasharray="3 3"/>
<path d="M ${RAIL_X - 18} ${yCre - 3.5} L ${RAIL_X - 12.5} ${yCre} L ${RAIL_X - 18} ${yCre + 3.5}" fill="none" stroke="var(--t2)" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>`
  // Cost split bar: main session vs agents, 2px surface gap between the fills.
  const splitW = W - 32
  const GAP = 2
  const hasBoth = d.mainUsd > 0 && d.agentsUsd > 0
  const mainW = d.totalUsd > 0 ? Math.round((splitW - (hasBoth ? GAP : 0)) * Math.min(1, d.mainUsd / d.totalUsd)) : 0
  const agentsW = d.totalUsd > 0 ? splitW - mainW - (hasBoth ? GAP : 0) : 0
  const split =
    d.totalUsd <= 0
      ? `<rect x="16" y="${footY + 30}" width="${splitW}" height="6" rx="3" fill="var(--track)"/>`
      : `${mainW > 0 ? `<rect x="16" y="${footY + 30}" width="${mainW}" height="6" rx="3" fill="var(--t2)"/>` : ''}
${agentsW > 0 ? `<rect x="${W - 16 - agentsW}" y="${footY + 30}" width="${agentsW}" height="6" rx="3" fill="var(--s1)"/>` : ''}`

  return `<svg xmlns="http://www.w3.org/2000/svg" class="c" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
<style>${STYLE}</style>
<rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="14" fill="var(--bg)" stroke="var(--edge)"/>
<text class="k" x="16" y="22">PIPELINE DE AGENTES</text>
<text class="state" x="${W - 16}" y="22" text-anchor="end" style="fill:${d.isEnabled ? 'var(--good)' : 'var(--off)'}">${d.isEnabled ? '● ligado' : '○ desligado'}</text>
<text class="hero" x="16" y="62">${fmtUsd(d.totalUsd)}</text>
<text class="sub" x="16" y="82">total da sessão · ${fmtTokens(d.agentsTokens)} tokens · ${d.cycles} ${d.cycles === 1 ? 'revisão' : 'revisões'}</text>
<line x1="16" y1="96" x2="${W - 16}" y2="96" stroke="var(--line)"/>
<line x1="${RAIL_X}" y1="${TOP + 14}" x2="${RAIL_X}" y2="${flowEnd}" stroke="var(--line)" stroke-width="1.5"/>
${loop}
${d.rows.map((r, i) => row(r, i, maxTokens)).join('\n')}
<line x1="16" y1="${footY}" x2="${W - 16}" y2="${footY}" stroke="var(--line)"/>
<text class="k" x="16" y="${footY + 20}">CUSTO</text>
${split}
<circle cx="20" cy="${footY + 52}" r="3.5" fill="var(--t2)"/>
<text class="meta" x="28" y="${footY + 56}">principal ${fmtUsd(d.mainUsd)}</text>
<circle cx="${W / 2 + 4}" cy="${footY + 52}" r="3.5" fill="var(--s1)"/>
<text class="meta" x="${W / 2 + 12}" y="${footY + 56}">agentes ${fmtUsd(d.agentsUsd)}</text>
</svg>`
}
