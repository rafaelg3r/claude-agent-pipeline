import { expect, mock, test } from 'claude-code/testing'

const PANE = {
  plugin: 'pipeline',
  component: 'Pane',
  requestId: 'pipeline',
  props: {
    title: 'Pipeline de agentes',
    isFocused: false,
    bodyColumns: 40,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 30 },
    view: {},
  },
} as const

const usage = (input: number, output: number) => [
  { model: 'm', input_tokens: input, output_tokens: output, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
]

test('o painel soma tokens por agente e guarda o que terminou', async ($, on) => {
  const clock = mock.clock(on)
  mock.store(on)
  let list: unknown[] = [
    { id: 'a1', type: 'pipeline:criador', status: 'running', usage: usage(1000, 500), cost: { usd: 0.01 } },
    { id: 'a2', type: 'pipeline:critico', status: 'completed', usage: usage(200, 100), cost: { usd: 0.002 } },
    { id: 'x', type: 'Explore', status: 'running', usage: usage(9999, 9999), cost: { usd: 1 } },
  ]
  on('agent.list', () => ({ value: list }) as never)
  const registered: string[] = []
  const specs: Record<string, { model?: string; omitClaudeMd?: true }> = {}
  on('agent.register', (_, e) => {
    registered.push(e.name)
    specs[e.name] = { model: e.model, omitClaudeMd: e.omitClaudeMd }
    return { value: { agent: `pipeline:${e.name}` } } as never
  })
  on('command.register', () => ({ value: { command: 'pipeline' } }))
  on('session.usage', () => ({ value: { startedAt: 0, context: {}, rateLimits: {}, cost: { usd: 0.5 } } }) as never)
  on('fs.read', () => ({ value: '- regra teste' }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await clock.advance(3000)
  expect(registered).toEqual(['orquestrador', 'criador', 'analista', 'critico', 'implementador'])
  expect(specs.analista).toEqual({ model: 'haiku', omitClaudeMd: true })
  expect(specs.orquestrador?.omitClaudeMd).toBeUndefined()

  const term = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect((await term.find({ type: 'Text', text: /Criador/ }))?.text).toContain('rodando')
  expect((await term.find({ type: 'Text', text: /^Agentes:/ }))?.text).toBe('Agentes: 1.8k tokens · $0.012')
  expect((await term.find({ type: 'Text', text: /Total da sessão/ }))?.text).toBe('Total da sessão: $0.500')
  await term.unmount()

  for (const surface of ['desktop', 'mobile'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })
    const svg = String((await ui.find({ type: 'Svg' }))?.props.source)
    expect(svg).toContain('</tspan> rodando')
    expect(svg).toContain('1.5k tokens · $0.010 · 1×')
    expect(svg).toContain('$0.500')
    await ui.unmount()
  }

  // The engine drops the finished task: its tokens stay, no longer running.
  list = []
  await clock.advance(3000)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect((await ui.find({ type: 'Text', text: /Criador/ }))?.text).not.toContain('rodando')
  expect((await ui.find({ type: 'Text', text: /Ciclos/ }))?.text).toBe('Ciclos de revisão (crítico): 1')
  await ui.unmount()
})

test('agentes do pipeline só escrevem em .pipeline/, menos o implementador', async ($, on) => {
  on('agent.list', () => ({
    value: [
      { id: 'c1', type: 'pipeline:criador', status: 'running' },
      { id: 'i1', type: 'pipeline:implementador', status: 'running' },
    ],
  }) as never)
  on('tool.call', () => ({ result: {} }))

  const outside = await $.tool.call({ tool: 'Write', file_path: 'C:\\proj\\src\\a.ts', content: 'x', agentId: 'c1' })
  expect(outside.deny).toContain('só escreve em .pipeline/')
  const inside = await $.tool.call({ tool: 'Write', file_path: 'C:\\proj\\.pipeline\\criacao.md', content: 'x', agentId: 'c1' })
  expect(inside.deny).toBeUndefined()
  const impl = await $.tool.call({ tool: 'Edit', file_path: '/proj/src/a.ts', old_string: 'a', new_string: 'b', agentId: 'i1' })
  expect(impl.deny).toBeUndefined()
  const main = await $.tool.call({ tool: 'Write', file_path: '/proj/src/a.ts', content: 'x' })
  expect(main.deny).toBeUndefined()
})
