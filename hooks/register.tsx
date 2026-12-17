import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { AgentSnap, Role } from '../types'
import { cardSize, cardSvg, fmtTokens, fmtUsd } from './card'
import type { CardRow } from './card'

const PANE = 'pipeline'
const TITLE = 'Pipeline de agentes'
const MAX_CYCLES = 5
// CSS pixels the card is drawn at in the desktop dock (it scales from its 320px design).
const PANE_PX = 340

const ROLES: readonly { role: Role; label: string; description: string; prompt: string; tools?: readonly string[] }[] = [
  {
    role: 'orquestrador',
    label: 'Orquestrador',
    description: 'Pipeline, passo 1: cria o plano completo da tarefa (objetivo, passos, critérios de aceite pelas regras). Não cria nem implementa.',
    prompt: 'Você é o ORQUESTRADOR do pipeline. Recebe uma tarefa e devolve um plano completo: objetivo, contexto lido do projeto, passos numerados, o que o criador deve produzir e os critérios de aceite, um por regra aplicável. Não crie o resultado nem altere arquivos.',
    tools: ['Read', 'Grep', 'Glob', 'WebSearch', 'WebFetch'],
  },
  {
    role: 'criador',
    label: 'Criador',
    description: 'Pipeline, passo 2: cria o resultado (código, texto, design) seguindo o plano e as regras, ou corrige a criação anterior pelo feedback do crítico. Não aplica nada.',
    prompt: 'Você é o CRIADOR do pipeline. Recebe o plano do orquestrador (e, num novo ciclo, a criação anterior com o feedback do crítico) e devolve a criação completa: o conteúdo inteiro, pronto para aplicar, seguindo todas as regras. Não altere arquivos: o implementador aplica. Num ciclo de correção, resolva cada item do feedback e liste o que mudou.',
    tools: ['Read', 'Grep', 'Glob', 'WebSearch', 'WebFetch'],
  },
  {
    role: 'analista',
    label: 'Analista',
    description: 'Pipeline, passo 3: analisa a criação contra o plano e as regras, item por item, com evidência. Não corrige.',
    prompt: 'Você é o ANALISTA do pipeline. Recebe o plano e a criação. Confira cada critério de aceite e cada regra, um por um: CONFORME ou NÃO CONFORME, com a evidência (trecho, linha, motivo). Não corrija nada e não dê veredito final: isso é do crítico.',
    tools: ['Read', 'Grep', 'Glob', 'Bash'],
  },
  {
    role: 'critico',
    label: 'Crítico',
    description: 'Pipeline, passo 4: lê a análise e decide se a criação está 100% conforme; senão devolve a lista de correções para o criador.',
    prompt: 'Você é o CRÍTICO do pipeline. Recebe o plano, a criação e a análise. A primeira linha da sua resposta é exatamente "VEREDITO: APROVADO" (só se tudo estiver 100% conforme às regras e ao plano) ou "VEREDITO: REVISAR". Em REVISAR, liste cada correção obrigatória, concreta e verificável, para o criador. Seja rigoroso: nada parcialmente conforme passa.',
    tools: ['Read', 'Grep', 'Glob'],
  },
  {
    role: 'implementador',
    label: 'Implementador',
    description: 'Pipeline, passo 5: aplica a criação aprovada pelo crítico (arquivos, comandos) sem mudar o conteúdo aprovado, e verifica.',
    prompt: 'Você é o IMPLEMENTADOR do pipeline. Recebe a criação aprovada pelo crítico e a aplica exatamente como aprovada: escreve os arquivos, roda os comandos, verifica que funcionou. Não mude o conteúdo aprovado; se algo impedir a aplicação, pare e relate.',
  },
]

const agents = atom({ plugin: 'pipeline', key: 'agents' } as const, {}, { shape: 'agents-1' })
const totalUsd = atom({ plugin: 'pipeline', key: 'totalUsd' } as const, 0)
const isEnabled = atom({ plugin: 'pipeline', key: 'isEnabled' } as const, true)

const roleOf = (type: string): Role | undefined =>
  ROLES.find(one => type === `pipeline:${one.role}`)?.role

async function rules($: EngineInterface): Promise<string> {
  try {
    return await $.fs.read(`${$.plugin.root}/regras.md`)
  } catch {
    return '(sem arquivo de regras)'
  }
}

// Snapshots each pipeline agent so its tokens stay after the engine drops the task.
async function refresh($: EngineInterface) {
  const list = await $.agent.list()
  const seen: Record<string, AgentSnap> = {}
  for (const a of list) {
    const role = roleOf(a.type)
    if (!role) continue
    const tokens = (a.usage ?? []).reduce(
      (n, u) => n + u.input_tokens + u.output_tokens + u.cache_read_input_tokens + u.cache_creation_input_tokens,
      0,
    )
    seen[a.id] = { role, isRunning: a.status === 'running' || a.status === 'pending', tokens, usd: a.cost?.usd ?? 0 }
  }
  const held = await read($, agents)
  const changed = Object.entries(seen).some(([id, s]) => JSON.stringify(held[id]) !== JSON.stringify(s))
  // An agent gone from the list has finished: keep its last reading, not running.
  const stale = Object.entries(held).some(([id, s]) => !seen[id] && s.isRunning)
  if (changed || stale) {
    await update($, agents, old => {
      const out: Record<string, AgentSnap> = {}
      for (const [id, s] of Object.entries(old)) out[id] = seen[id] ?? { ...s, isRunning: false }
      for (const [id, s] of Object.entries(seen)) out[id] = s
      return out
    })
  }
  const usd = (await $.session.usage()).cost?.usd ?? 0
  if (Math.abs(usd - (await read($, totalUsd))) > 0.0005) await update($, totalUsd, () => usd)
}

function flowText(regras: string) {
  return [
    '# Pipeline de agentes (definido pelo usuário, vale para toda sessão)',
    'O usuário configurou este fluxo e quer que ele seja usado: isto é um pedido explícito dele para usar subagentes.',
    'Para toda tarefa que cria ou altera algo (código, arquivos, textos, design, conteúdo), rode o pipeline com a ferramenta Agent, nesta ordem:',
    '1. `pipeline:orquestrador` com a tarefa: devolve o plano.',
    '2. `pipeline:criador` com o plano: devolve a criação.',
    '3. `pipeline:analista` com o plano e a criação: devolve a análise.',
    '4. `pipeline:critico` com plano, criação e análise: devolve "VEREDITO: APROVADO" ou "VEREDITO: REVISAR" com correções.',
    `5. Se REVISAR, volte ao passo 2 passando ao criador a criação anterior e as correções; repita 2-4 até APROVADO, no máximo ${MAX_CYCLES} ciclos (depois disso, pare e mostre ao usuário o que falta).`,
    '6. `pipeline:implementador` com a criação aprovada: aplica e verifica.',
    'Passe a cada agente tudo de que ele precisa no prompt (ele não vê esta conversa). Perguntas, leituras rápidas e conversas não passam pelo pipeline.',
    'O usuário desliga com /pipeline off.',
    '',
    '## Regras (regras.md)',
    regras,
  ].join('\n')
}

export const register: Register = on => {
  let regras = ''

  on('session.start', async ($, e, next) => {
    const result = await next(e)
    regras = await rules($)
    const stored = await $.store.get('isEnabled')
    await update($, isEnabled, () => stored !== false)
    // One refused agent type must not keep the pane and the others from loading.
    for (const r of ROLES) {
      await $.agent
        .register({
          name: r.role,
          description: r.description,
          prompt: `${r.prompt}\n\n## Regras do usuário\n${regras}`,
          ...(r.tools ? { tools: r.tools } : {}),
        })
        .catch(() => {})
    }
    await $.command.register({
      name: 'pipeline',
      description: 'Abre o painel do pipeline; "on" ou "off" liga/desliga em todas as sessões',
      argumentHint: '[on|off]',
      immediate: true,
    })
    $.clock.every(3000, () => void refresh($).catch(() => {}))
    void $.ui.open({ id: PANE, title: TITLE })
    return result
  })

  on('command.run', { command: 'pipeline' }, async ($, e) => {
    const arg = e.args.trim().toLowerCase()
    if (arg === 'on' || arg === 'off') {
      await $.store.set('isEnabled', arg === 'on')
      await update($, isEnabled, () => arg === 'on')
      return { text: `Pipeline ${arg === 'on' ? 'ligado' : 'desligado'} em todas as sessões.` }
    }
    await $.ui.open({ id: PANE, title: TITLE })
    return { text: 'Painel do pipeline aberto.' }
  })

  on('prompt.compose', async ($, e, next) => {
    const result = await next(e)
    // Only the loop that can spawn agents (the main one) gets the flow.
    if (!e.tools.includes('Agent') || !(await read($, isEnabled))) return result
    return { sections: [...result.sections, { id: 'pipeline:fluxo', text: flowText(regras), scope: 'session' as const }] }
  })

  on('turn.complete', async ($, e, next) => {
    const result = await next(e)
    await refresh($).catch(() => {})
    return result
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const els = $.ui.resolve(e)
    const { Box, Text } = els
    const all = Object.values(await read($, agents))
    const total = await read($, totalUsd)
    const enabled = await read($, isEnabled)
    const agentsUsd = all.reduce((n, s) => n + s.usd, 0)
    const allTokens = all.reduce((n, s) => n + s.tokens, 0)
    const cycles = all.filter(s => s.role === 'critico').length

    // Surfaces that draw vectors get the designed card; the terminal keeps the text.
    if (e.surface !== 'terminal' && 'Svg' in els) {
      const { Svg } = els
      const rows: CardRow[] = ROLES.map((r, i) => {
        const mine = all.filter(s => s.role === r.role)
        return {
          label: r.label,
          slot: (i + 1) as CardRow['slot'],
          state: mine.some(s => s.isRunning) ? 'running' : mine.length ? 'done' : 'idle',
          tokens: mine.reduce((n, s) => n + s.tokens, 0),
          usd: mine.reduce((n, s) => n + s.usd, 0),
          runs: mine.length,
        }
      })
      const data = {
        isEnabled: enabled,
        rows,
        cycles,
        agentsTokens: allTokens,
        agentsUsd,
        mainUsd: Math.max(0, total - agentsUsd),
        totalUsd: total,
      }
      const { width, height } = cardSize(data, PANE_PX)
      const alt = rows.map(r => `${r.label}: ${r.state}, ${fmtTokens(r.tokens)} tokens, ${fmtUsd(r.usd)}`).join('; ')
      return (
        <Box flexDirection="column" alignItems="center">
          <Svg
            source={cardSvg(data)}
            alt={`Pipeline de agentes. Total ${fmtUsd(total)}. ${alt}`}
            width={width}
            height={height}
            isInteractive
          />
        </Box>
      )
    }

    return (
      <Box flexDirection="column" gap={1}>
        <Text color={enabled ? 'success' : 'inactive'}>
          {enabled ? '● ligado' : '○ desligado (/pipeline on)'}
        </Text>
        <Box flexDirection="column">
          {ROLES.map((r, i) => {
            const mine = all.filter(s => s.role === r.role)
            const isRunning = mine.some(s => s.isRunning)
            const tokens = mine.reduce((n, s) => n + s.tokens, 0)
            const usd = mine.reduce((n, s) => n + s.usd, 0)
            return (
              <Box flexDirection="column">
                <Text bold={isRunning} color={isRunning ? 'claude' : mine.length ? 'text' : 'inactive'}>
                  {isRunning ? '▶' : mine.length ? '✓' : '·'} {i + 1}. {r.label}
                  {isRunning ? '  rodando' : ''}
                </Text>
                <Text dimColor>
                  {'    '}
                  {fmtTokens(tokens)} tokens · {fmtUsd(usd)} · {mine.length}×
                </Text>
              </Box>
            )
          })}
        </Box>
        <Box flexDirection="column">
          <Text dimColor>Ciclos de revisão (crítico): {cycles}</Text>
          <Text dimColor>
            Agentes: {fmtTokens(allTokens)} tokens · {fmtUsd(agentsUsd)}
          </Text>
          <Text dimColor>Sessão principal: {fmtUsd(Math.max(0, total - agentsUsd))}</Text>
          <Text bold>Total da sessão: {fmtUsd(total)}</Text>
        </Box>
      </Box>
    )
  })
}
