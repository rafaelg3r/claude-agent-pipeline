import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { AgentSnap, Role } from '../types'
import { cardSize, cardSvg, fmtTokens, fmtUsd } from './card'
import type { CardRow } from './card'

const PANE = 'pipeline'
const TITLE = 'Pipeline de agentes'
const MAX_CYCLES = 3
// CSS pixels the card is drawn at in the desktop dock (it scales from its 320px design).
const PANE_PX = 340
// Where the agents hand work to each other, so the main loop never relays it.
const WORKDIR = '.pipeline'

type RoleSpec = {
  role: Role
  label: string
  description: string
  prompt: string
  tools?: readonly string[]
  model: string
  // Only the orchestrator keeps the person's CLAUDE.md: it passes on what matters.
  isClaudeMdKept?: true
}

const ROLES: readonly RoleSpec[] = [
  {
    role: 'orquestrador',
    label: 'Orquestrador',
    description: 'Pipeline, passo 1: classifica o porte da tarefa e cria o plano com critérios de aceite testáveis. Não cria nem implementa.',
    prompt: [
      'Você é o ORQUESTRADOR do pipeline.',
      'Primeira linha da resposta, exatamente: "PORTE: pequena" (uma entrega curta, um arquivo ou texto, risco baixo) ou "PORTE: grande" (vários arquivos, design, risco alto).',
      'Se a tarefa for ambígua a ponto de mudar o resultado, responda "PERGUNTA:" e as perguntas ao usuário, nada mais.',
      'Senão, devolva o plano, curto e sem prosa: objetivo (1 linha); contexto do projeto que o criador precisa (caminhos, padrões, convenções a reusar; repasse aqui o que do CLAUDE.md importa, porque os outros agentes não o leem); passos numerados; critérios de aceite numerados, cada um testável (nunca "ficar bom").',
      'Não crie o resultado nem altere arquivos.',
    ].join('\n'),
    tools: ['Read', 'Grep', 'Glob', 'WebSearch', 'WebFetch'],
    model: 'sonnet',
    isClaudeMdKept: true,
  },
  {
    role: 'criador',
    label: 'Criador',
    description: 'Pipeline, passo 2: cria o resultado pelo plano e pelas regras em .pipeline/criacao.md, ou corrige só os itens que o crítico apontou.',
    prompt: [
      'Você é o CRIADOR do pipeline.',
      `Grave a criação completa em \`${WORKDIR}/criacao.md\` (na raiz do projeto): para código, cada arquivo com o caminho de destino e o conteúdo inteiro ou o diff exato; para texto, o texto final. Escreva só dentro de \`${WORKDIR}/\`: o implementador aplica.`,
      'Num ciclo de correção: leia a criação atual no arquivo, corrija só os itens bloqueantes recebidos e não mexa no resto.',
      'Resposta ao fim, no máximo 5 linhas: o que foi criado ou quais itens foram corrigidos. Não repita a criação na resposta.',
    ].join('\n'),
    tools: ['Read', 'Grep', 'Glob', 'Write', 'Edit', 'WebSearch', 'WebFetch'],
    model: 'sonnet',
  },
  {
    role: 'analista',
    label: 'Analista',
    description: 'Pipeline, passo 3 (só porte grande): roda as checagens automáticas e confere a criação contra critérios e regras. Não corrige.',
    prompt: [
      'Você é o ANALISTA do pipeline.',
      `Leia a criação em \`${WORKDIR}/criacao.md\`.`,
      'Primeiro rode as checagens automáticas que o projeto tiver e que valham para a criação (lint, typecheck, testes, build), sem alterar arquivos do projeto.',
      'Depois confira cada critério de aceite e cada regra.',
      'Resposta: só os itens NÃO CONFORMES, um por linha: "<critério ou regra> | <evidência: arquivo, linha ou saída do comando>". Se tudo estiver conforme, responda só "TUDO CONFORME" e as checagens rodadas.',
      'Num ciclo de revisão, confira só os itens que reprovaram antes e o que o criador mudou.',
    ].join('\n'),
    tools: ['Read', 'Grep', 'Glob', 'Bash'],
    model: 'haiku',
  },
  {
    role: 'critico',
    label: 'Crítico',
    description: 'Pipeline, passo 4: decide APROVADO ou REVISAR, separando bloqueantes de sugestões. No porte pequeno faz também a análise.',
    prompt: [
      'Você é o CRÍTICO do pipeline.',
      `Leia a criação em \`${WORKDIR}/criacao.md\`. Se não receber análise (porte pequeno), confira você mesmo os critérios de aceite e as regras.`,
      'Primeira linha, exatamente: "VEREDITO: APROVADO" ou "VEREDITO: REVISAR".',
      'Só um item BLOQUEANTE leva a REVISAR: quebra um critério de aceite ou uma regra, ou deixa algo errado, inseguro ou que não funciona. Gosto e detalhe não bloqueiam.',
      'Depois do veredito: "BLOQUEANTES:" com no máximo 10 itens, cada um uma correção concreta e verificável; e "SUGESTÕES:" com no máximo 3 itens, que não geram novo ciclo. Sem prosa.',
      'Num ciclo de revisão, confira só os bloqueantes anteriores e se a correção quebrou algo.',
    ].join('\n'),
    tools: ['Read', 'Grep', 'Glob'],
    model: 'sonnet',
  },
  {
    role: 'implementador',
    label: 'Implementador',
    description: 'Pipeline, passo 5: aplica exatamente a criação aprovada de .pipeline/criacao.md e verifica de verdade.',
    prompt: [
      'Você é o IMPLEMENTADOR do pipeline.',
      `Aplique exatamente a criação aprovada em \`${WORKDIR}/criacao.md\`: escreva os arquivos, rode os comandos. Não mude o conteúdo aprovado; se algo impedir, pare e relate em vez de improvisar.`,
      'Verifique rodando o que o projeto tiver (build, testes, a página). Só conta como pronto o que foi verificado.',
      `Ao terminar, apague a pasta \`${WORKDIR}/\`.`,
      'Resposta, no máximo 8 linhas: arquivos alterados, verificações rodadas e o resultado real de cada uma.',
    ].join('\n'),
    model: 'sonnet',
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

// Every pipeline agent but the implementer writes only inside .pipeline/.
async function refusal($: EngineInterface, agentId: string | undefined, filePath: string) {
  if (!agentId) return undefined
  const role = roleOf((await $.agent.list()).find(a => a.id === agentId)?.type ?? '')
  const path = filePath.replace(/\\/g, '/')
  if (!role || role === 'implementador' || path.includes(`/${WORKDIR}/`) || path.startsWith(`${WORKDIR}/`)) return undefined
  return { deny: `pipeline: o ${role} só escreve em ${WORKDIR}/ (o implementador aplica).` }
}

function flowText(regras: string) {
  return [
    '# Pipeline de agentes (definido pelo usuário, vale para toda sessão)',
    'O usuário configurou este fluxo e quer que ele seja usado: isto é um pedido explícito dele para usar subagentes.',
    '',
    '## Triagem (você decide, antes de qualquer agente)',
    '- Trivial (pergunta, leitura, conversa, ajuste de uma linha ou de um valor): responda direto, sem pipeline.',
    '- Qualquer outra tarefa que cria ou altera algo (código, arquivos, textos, design, conteúdo): rode o pipeline com a ferramenta Agent.',
    '',
    '## Pipeline',
    '1. `pipeline:orquestrador` com a tarefa e o contexto necessário. A 1a linha traz "PORTE: pequena" ou "PORTE: grande". Se vier "PERGUNTA:", pergunte ao usuário e pare.',
    '2. `pipeline:criador` com o plano. Ele grava a criação em `.pipeline/criacao.md` e responde só um resumo. No PORTE grande, chame-o com `model: "opus"`.',
    '3. Só no PORTE grande: `pipeline:analista` com os critérios de aceite. Ele lê o arquivo.',
    '4. `pipeline:critico` com os critérios de aceite e, no PORTE grande, a análise. Ele lê o arquivo e devolve "VEREDITO: APROVADO" ou "VEREDITO: REVISAR".',
    `5. Se REVISAR: mande ao criador só a lista de BLOQUEANTES (não a criação); depois o analista (porte grande) e o crítico revisam só esses itens. No máximo ${MAX_CYCLES} ciclos; passando disso, pare e mostre ao usuário os bloqueantes que restam.`,
    '6. `pipeline:implementador`: ele aplica o arquivo aprovado, verifica e apaga `.pipeline/`.',
    '',
    '## Economia',
    '- Nunca copie a criação no prompt de um agente: ela está em `.pipeline/criacao.md`. Passe só o plano, os critérios e as listas curtas.',
    '- Os agentes não veem esta conversa nem o CLAUDE.md (só o orquestrador): ponha no prompt o que cada um precisa, nada além.',
    '- Ao usuário, mostre no fim: o que foi feito, as SUGESTÕES do crítico e o resultado das verificações.',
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
          model: r.model,
          ...(r.tools ? { tools: r.tools } : {}),
          ...(r.isClaudeMdKept ? {} : { omitClaudeMd: true as const }),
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

  const failed = { deny: 'pipeline: a trava de escrita falhou.' }
  on('tool.call', { tool: 'Write' }, async ($, e, next) => (await refusal($, e.agentId, e.file_path)) ?? next(e)).catch(
    ($, e, next) => (next.called ? next(e) : failed),
  )
  on('tool.call', { tool: 'Edit' }, async ($, e, next) => (await refusal($, e.agentId, e.file_path)) ?? next(e)).catch(
    ($, e, next) => (next.called ? next(e) : failed),
  )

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
