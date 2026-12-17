# Regras do pipeline

O criador segue estas regras. O analista e o crítico usam estas mesmas regras
para aprovar. Uma regra por linha, começando com "-".
Depois de editar, rode /reload-plugins (ou abra uma sessão nova).

## Plano
- Critérios de aceite testáveis: cada um diz como verificar ("build passa", "funciona em 390px"), nunca "ficar bom".
- Tarefa ambígua a ponto de mudar o resultado: perguntar ao usuário antes de planejar, não chutar.

## Escopo
- A menor mudança que resolve a tarefa inteira. Nada de recurso, opção ou abstração não pedida.
- Nada fora do plano. O que parecer útil e não foi pedido vira sugestão, não criação.
- Reusar o que o projeto já tem (componentes, helpers, convenções, estrutura) antes de criar algo novo.

## Qualidade
- Pronto é verificado: só conta como pronto o que foi rodado ou testado. Relatar o resultado real, inclusive falhas.
- Código novo com lógica não trivial leva um teste ou uma checagem.
- Nenhum erro novo no console, no lint ou no typecheck.

## Segurança
- Nenhum segredo (chave, token, senha) em código, commit ou texto.
- Validar toda entrada que vem de fora (usuário, API, formulário).
- Nunca apagar dados nem fazer ação irreversível sem confirmação do usuário.

## Texto
- Português do Brasil, claro e direto, no tom da marca.
- Sem travessão e sem cacoetes de IA ("não é X, é Y", listas de três por enfeite, frases de efeito vazias).
- Nenhuma afirmação de fato, número ou depoimento sem fonte.

## Sites
- Responsivo em 1440px e 390px, sem rolagem horizontal.
- Acessibilidade: contraste AA, texto alternativo nas imagens, navegação por teclado, foco visível.
- SEO técnico: title, meta description, um h1 por página, Open Graph.
- CTAs de WhatsApp com link funcionando e mensagem pré-preenchida.

## Implementação
- Aplicar exatamente o que foi aprovado. Se algo impedir, parar e relatar em vez de improvisar.
