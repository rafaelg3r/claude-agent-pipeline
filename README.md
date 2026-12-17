<div align="center">

# Pipeline de agentes para o Claude Code

**Toda tarefa passa por cinco agentes especializados, num ciclo de revisão que só termina quando o resultado está 100% de acordo com as suas regras. Um painel ao lado do chat mostra cada etapa ao vivo e quanto cada agente consumiu.**

<img src="assets/preview-light.png" width="300" alt="Painel do pipeline no modo claro">&nbsp;&nbsp;&nbsp;<img src="assets/preview-dark.png" width="300" alt="Painel do pipeline no modo escuro">

</div>

---

## Como funciona

```text
            ┌──────────────┐
  tarefa ─▶ │ Orquestrador │  cria o plano e os critérios de aceite
            └──────┬───────┘
                   ▼
            ┌──────────────┐
      ┌───▶ │   Criador    │  cria o resultado seguindo o plano e as regras
      │     └──────┬───────┘
      │            ▼
      │     ┌──────────────┐
      │     │   Analista   │  confere cada critério e regra, com evidência
      │     └──────┬───────┘
      │            ▼
      │     ┌──────────────┐
      └──── │   Crítico    │  VEREDITO: REVISAR  ─▶ correções voltam ao criador
            └──────┬───────┘
                   │ VEREDITO: APROVADO
                   ▼
            ┌──────────────┐
            │ Implementador│  aplica exatamente o que foi aprovado e verifica
            └──────────────┘
```

| Agente | Faz | Pode alterar arquivos? |
|---|---|---|
| `pipeline:orquestrador` | Plano completo: objetivo, passos, critérios de aceite | Não |
| `pipeline:criador` | A criação inteira, ou a correção pelo feedback do crítico | Não |
| `pipeline:analista` | Conformidade item por item, com evidência | Não |
| `pipeline:critico` | Veredito: `APROVADO` ou `REVISAR` com a lista de correções | Não |
| `pipeline:implementador` | Aplica a criação aprovada e verifica | Sim |

O ciclo criador → analista → crítico repete até sair `APROVADO`, com no máximo 3 ciclos. Passando disso, o pipeline para e mostra o que falta, em vez de girar para sempre.

## Feito para gastar pouco

- **Triagem:** perguntas e ajustes triviais não passam pelo pipeline. O orquestrador classifica o resto como `pequena` (criador → crítico, sem analista) ou `grande` (os 5 agentes).
- **Modelo por papel:** analista no `haiku`, os outros no `sonnet`; o criador sobe para `opus` só no porte grande.
- **Criação em arquivo:** o criador grava em `.pipeline/criacao.md` e os outros leem de lá, em vez de a conversa copiar tudo para cada agente. O implementador apaga a pasta no fim.
- **Revisão só do que mudou:** no ciclo seguinte, o criador recebe só os bloqueantes e os revisores conferem só esses itens.
- **Bloqueante vs. sugestão:** só o que quebra critério, regra ou funcionamento gera novo ciclo; sugestões vão para você.
- **Respostas curtas:** listas sem prosa, com limite de itens.
- **Checagem automática primeiro:** o analista roda lint, testes e build antes de raciocinar.
- **Sem CLAUDE.md nos agentes:** só o orquestrador lê, e repassa o que importa.
- **Trava de escrita:** só o implementador altera arquivos do projeto; os outros agentes só escrevem em `.pipeline/`.

## O painel

- **Total da sessão** em destaque, com os tokens dos agentes e o número de revisões.
- **Cada agente** com status (concluído, rodando com pulso animado, aguardando), tokens, custo em US$, quantas vezes rodou e uma barra com o peso dele no consumo.
- **Custo** dividido entre a conversa principal e os agentes.
- Passe o mouse numa linha para ver os números exatos.
- Acompanha o modo claro ou escuro do sistema. No terminal, o painel aparece em texto.

## Instalação

Num terminal com o Claude Code:

```text
/plugin install pipeline --marketplace rafaelg3r/claude-agent-pipeline
```

Responda `y` para adicionar o marketplace e escolha o escopo **user** para valer em todas as sessões e projetos.

Ou direto no shell:

```bash
claude plugin install pipeline --marketplace rafaelg3r/claude-agent-pipeline
```

No app desktop, onde `/plugin` não roda: clique em **+** ao lado da caixa de mensagem, depois **Plugins**, **Add marketplace** com `rafaelg3r/claude-agent-pipeline` e então **Add plugin**.

## Uso

| Comando | O que faz |
|---|---|
| `/pipeline` | Abre o painel |
| `/pipeline off` | Desliga o pipeline em todas as sessões (o painel continua) |
| `/pipeline on` | Liga de novo |

Com o pipeline ligado, é só pedir as tarefas normalmente. O Claude roda os agentes na ordem e o painel acompanha.

> O painel abre sozinho quando a janela é larga o bastante. Se não aparecer, digite `/pipeline`.

## Suas regras

As regras ficam em [`regras.md`](regras.md), uma por linha começando com `-`. O criador segue essas regras, e o analista e o crítico usam essas mesmas regras para aprovar.

```markdown
- Todo texto em português do Brasil, sem travessões
- Componentes novos com teste
- Nenhuma cor fora da paleta da marca
```

Depois de editar, rode `/reload-plugins` ou abra uma sessão nova.

## Custo

Cada tarefa roda no mínimo cinco agentes, então gasta bem mais tokens que uma resposta direta. O painel existe justamente para você ver onde o consumo vai. Para tarefas pequenas, use `/pipeline off`.

## Estrutura

```text
.claude-plugin/plugin.json       manifesto
.claude-plugin/marketplace.json  torna o repositório instalável
hooks/register.tsx               agentes, fluxo, comando /pipeline e painel
hooks/card.ts                    o card SVG do painel
types/index.d.ts                 estado do painel
tests/pipeline.test.tsx          teste (claude plugin test .)
regras.md                        suas regras
```

## Licença

[MIT](LICENSE)
