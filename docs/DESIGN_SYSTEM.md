# Design System — PDV LH Company

Interface para atendimento no balcão: densa o suficiente para ser rápida, calma o suficiente para não cansar após horas de uso.

## Princípios

1. **Velocidade > ornamento**: sem animações longas; transições ≤ 150 ms.
2. **Teclado primeiro** no desktop (foco visível, atalhos na tela de vendas); toque confortável no mobile (alvos ≥ 40 px).
3. **Estado sempre visível**: conexão e sincronização aparecem no cabeçalho o tempo todo.
4. **Ações críticas pedem confirmação explícita** (cancelar, devolver, ajustar estoque, fechar caixa).
5. **Feedback claro**: sucesso/erro via toast; erros de formulário junto ao campo.

## Tokens (Tailwind v4 / CSS variables em `apps/web/src/index.css`)

| Token                                       | Uso                                    |
| ------------------------------------------- | -------------------------------------- |
| `--background` / `--foreground`             | Fundo e texto base                     |
| `--primary`                                 | Ação principal (azul LH, `#335288`)    |
| `--muted`, `--border`                       | Superfícies secundárias, bordas        |
| `--success` / `--warning` / `--destructive` | Estados (confirmada / pendente / erro) |
| `--radius`                                  | 0.5rem                                 |

O monograma fornecido pela LH Company aparece no login, na navegação e nos ícones da PWA. O azul do monograma orienta as ações principais, o foco e as superfícies de destaque. O nome da loja vem de `VITE_STORE_NAME` e as cores são definidas por variáveis CSS.

A demonstração reutiliza as telas de catálogo, PDV, histórico e caixa com SKUs prefixados por `DEMO-`.

Os carregamentos iniciais usam skeletons para cards, listas, tabelas e campos. A animação respeita a preferência por movimento reduzido e o carregamento tem uma mensagem acessível. Dados existentes ficam visíveis durante a atualização em segundo plano. Botões de ação mantêm feedback próprio ao registrar alterações.

Tipografia: sistema (`ui-sans-serif`), números tabulares (`tabular-nums`) em valores e quantidades. Moeda sempre via `formatBRL` (`packages/shared`).

## Componentes (`apps/web/src/components/ui`, padrão shadcn/ui)

Button, Input, Label, Badge, Card, Table, Dialog, Toaster (sonner). Novos componentes seguem o padrão shadcn: `cva` para variantes, `cn()` para composição, Radix para acessibilidade.

## Padrões de interface

- **Gestão → Lotes** centraliza o recebimento de entregas, a consulta de saldos e a impressão A4 ou bobina por lote. O detalhe do produto oferece acesso filtrado. No caixa, uma leitura de etiqueta do lote adiciona a peça diretamente, e a etiqueta legada abre a seleção quando há mais de um lote disponível.
- No seletor do caixa, cada lote exibe o custo por peça com o frete rateado. Quando o rateio varia por um centavo entre as peças do lote, a seleção exibe os dois valores.

- Em **Configurações → Taxas de cartão**, débito e crédito têm campos de percentual independentes. No caixa, o valor editável de cada pagamento é a parcela antes do acréscimo. A tela mostra quanto cobrar no cartão, a taxa somada e o total antes da confirmação.

- No caixa, **Despesas mensais** mostra a competência, vencimento, valor e situação. Para registrar uma pendência, o operador escolhe a forma de pagamento e confirma. O mesmo seletor aparece no diálogo de despesa avulsa.

- Nos formulários de cliente, a data de nascimento é opcional. No cadastro completo, o rótulo **CPF/CNPJ (opcional)** indica que o nome basta. A ficha exibe o aniversário quando preenchido.
- No Painel, **Aniversariantes de hoje** é um card compacto com links para as fichas dos clientes. O aviso flutuante aparece nas telas autenticadas, acima da navegação no celular, e pode ser dispensado até o próximo dia.

- No detalhe do produto, **Etiquetas** abre a seleção de cópias por variante. O botão da linha abre o mesmo diálogo para uma única variante, com uma cópia inicial. Para variantes sem código, quem pode editar o catálogo pode escolher **Gerar código** no diálogo.
- Em produtos e lotes, **Adicionar à fila** guarda a seleção para juntar etiquetas de outros itens. **Imprimir fila** envia tudo na bobina horizontal. Após conferir a impressão, **Limpar fila** libera a seleção para o próximo trabalho.
- Na bobina, o nome, o preço e o código de barras formam um bloco centralizado na área interna do adesivo, com mais folga no topo.
- Na etiqueta por lote, a linha abaixo do produto mostra o tamanho cadastrado, incluindo “Único”. Se o tamanho estiver vazio, a linha fica em branco.
- A lixeira da variante abre um diálogo com **Arquivar** e **Excluir definitivamente**. Uma variante arquivada aparece como inativa, e pode ser reativada na edição.
- **Remover produto** oferece as mesmas opções no detalhe do produto. O diálogo informa que a exclusão inclui as variantes. Após arquivar, o botão **Reativar** fica disponível.
- O formato fixo de impressão é a bobina horizontal. Cada cópia ocupa um adesivo de 50 × 30 mm. O formato distribui dois adesivos da esquerda para a direita em uma página de 100 × 30 mm. Cada etiqueta mostra produto, cor e tamanho quando cadastrados, preço atual de venda em destaque, barras Code 128 e o código em texto.

- **Painel (`/painel`)**: KPIs com a definição visível (faturamento ≠ recebido); gráfico SVG de barras agrupadas com `role="img"` e `<title>` por dia; grids usam `min-w-0` nos filhos para tabelas rolarem dentro do cartão em telas estreitas.
- **Login**: cartão central com a marca da loja, campos de e-mail e senha e ação de entrar. O campo mantém o rótulo acessível “Senha” e o controle alterna entre “Mostrar senha” e “Ocultar senha”. Os campos usam as cores do tema.
- **Canais no Painel**: Todos os canais mostra o total da loja com a composição PDV e Nuvemshop. PDV físico mostra o detalhamento da operação presencial. Nuvemshop mostra indicadores de pedidos sincronizados, gráfico por dia, quantidades por produto e pedidos recentes. Exportações da operação física são identificadas como PDV.

- **Caixa (`/caixa`)**: três cartões separam _dinheiro na gaveta_, _faturamento_ (competência) e _recebimentos efetivos por modalidade_; o fechamento mostra a diferença ao vivo e exige justificativa. Badge no cabeçalho mostra o caixa aberto/fechado.
- **Conta-corrente (`/clientes/:id`)**: saldo, vencido, limite e crédito disponível no topo; dívidas em aberto com botão _Receber_ por venda ou do saldo geral; recebimentos e pagamentos nunca são editados (apenas estornados).

- **PDV (`/vender`)**: fluxo em três etapas no desktop e no mobile. Carrinho reúne busca e itens, Cliente permite vincular ou continuar sem cliente e Pagamento concentra os valores e a finalização. No desktop, um resumo ao lado da etapa atual exibe os itens, o cliente e o total. F2 volta à busca e F9 finaliza na etapa de pagamento. O status Pago/Parcial/Fiado e os erros de negócio aparecem no pagamento.

- **Layout desktop**: sidebar fixa com fundo branco no tema claro e superfície escura no tema escuro. A navegação reúne Operação, Gestão e Configuração com destaque para a rota ativa. O rodapé reúne crédito, conta, troca de tema e saída.
- **Layout mobile**: cabeçalho compacto com a seção atual e avisos de conexão ou sincronização. A barra inferior fixa reúne **Vendas**, **Caixa**, **Vender**, **Produtos** e **Mais**. O menu Mais abre junto à parte inferior da tela, agrupa os atalhos em Operação e Gestão conforme as permissões e mantém a conta e a saída em um rodapé separado. O conteúdo reserva espaço para a barra e para a área segura inferior.
- **Crédito de desenvolvimento**: logo e texto “Desenvolvido por Rodeghiero Tech” integrados ao rodapé da sidebar, acima da conta. No menu **Mais** do celular, o crédito aparece com borda abaixo das ações da conta. Toda a área do link abre o Instagram em nova aba.
- **Tema**: o botão indica o modo que será ativado e aparece na sidebar e no menu **Mais**. Os dois modos usam os mesmos tokens semânticos de cor.
- **Listas**: busca no topo (debounce 250 ms), tabela densa, paginação.
- **Formulários**: validação com zod (schemas compartilhados), valores monetários em campo de texto com máscara BRL convertido para centavos.
- **Estoque**: badge `baixo` quando `quantidade <= estoque mínimo`; `zerado` em destaque.

## Estados de sincronização (`SyncBadge`, fase 8)

Quando o timeout do banco retorna HTTP 503, o PDV usa o estado existente de servidor indisponível. Operações pendentes de sincronização conservam os identificadores originais no próximo envio.

| Estado              | Cor      | Texto                    |
| ------------------- | -------- | ------------------------ |
| `local`             | âmbar    | Salva no aparelho        |
| `pendente`          | âmbar    | Enviando…                |
| `confirmada`        | verde    | Confirmada pelo servidor |
| `falha_recuperavel` | âmbar    | Falha — será reenviada   |
| `conflito`          | vermelho | Conflito                 |

Regra: nunca exibir "confirmada" antes da resposta do servidor. Venda offline mostra faixa âmbar "Venda salva neste aparelho … ainda NÃO confirmada pelo servidor"; o cabeçalho exibe o contador de pendentes/conflitos (link para `/sincronizacao`) e, sem conexão, a faixa informa se há autorização offline válida.

## Integração Nuvemshop (`/integracoes`, fase 9)

Na seção Conexão, os controles explicam o efeito de devolver produtos ao estoque, ativar avisos automáticos e desconectar a loja. As confirmações e mensagens usam os mesmos termos dos botões.

O estado dos avisos fica visível na seção Conexão, com ação para verificar novamente. O botão de ativação aparece para administradores quando a Nuvemshop confirma que faltam avisos.

O card de indicadores usa duas, três ou seis colunas conforme a largura disponível. Divisórias separam as métricas, e os números ficam alinhados dentro de cada linha.

Abas: Resumo, Produtos, Pendências, Pedidos online, Fila de estoque, Eventos (`role="tablist"`). Selos: verde = `confirmado pela loja`/processado, âmbar = pendente/enviando, vermelho = falha/conflito, cinza = ignorado/cancelado. Regra: o estoque só aparece como sincronizado quando a fila está vazia **e** há confirmação externa registrada; caso contrário o resumo exibe "Estoque NÃO confirmado". Ações que alteram a loja ou sobrescrevem estoque pedem confirmação.

Em Produtos, “Importar e cadastrar produtos” pede confirmação antes de criar variantes novas pelo SKU e importar o saldo como entrada inicial auditada. Variantes já existentes são vinculadas sem alteração; o resultado informa cadastros, vínculos e itens ignorados com os respectivos motivos. O texto informa que o custo da loja é usado no cadastro e que valores ausentes ou inválidos resultam em zero.

Se a Nuvemshop recusar a importação por falta de permissão, a mensagem orienta a verificar as permissões da integração.

Em Integrações → Produtos, **Conferir custos importados** mostra quantas variantes e lotes têm custo elegível para acerto. **Aplicar correção de custos** pede confirmação e informa o total corrigido. A lista de lotes mostra o custo efetivo após o acerto.

No vínculo manual, a sugestão por SKU só aparece quando há uma única variante correspondente no catálogo importado. SKU duplicado, sem correspondência ou variante indisponível recebem indicação própria; a ação confirma a correspondência no backend antes de criar o vínculo.

## Acessibilidade

- Controles compartilhados usam altura mínima de 40 px, com 44 px para ponteiro de toque. O foco dos resultados de busca fica dentro da linha.
- Cartões e diálogos usam sombras de elevação compartilhadas. Títulos equilibram a quebra de linha e tabelas, selos e campos monetários usam algarismos tabulares.
- Botões dão feedback de pressão com escala de 0,96. O controle de quantidade do PDV usa a opção `static` para cliques repetidos. A entrada dos diálogos e as transições dos controles respeitam a preferência por movimento reduzido.

Contraste AA, foco visível, `aria-label` em botões de ícone, diálogos via Radix (foco preso e `Esc`).

## Carregamento das rotas

As rotas autenticadas carregam sob demanda. Enquanto o código da rota é carregado, a navegação anuncia “Carregando.” com `role="status"`. A PWA inclui os módulos dessas rotas no precache para o acesso offline após a instalação do service worker.

## Formulários e confirmações

Cadastros de produto e cliente, abertura de caixa, edição de limites e resolução de pendências abrem em diálogos da própria tela. Em Vender, o cadastro rápido vincula o novo cliente à venda, e o desconto geral é aplicado pelo diálogo da etapa Pagamento. As confirmações de estoque e da Nuvemshop usam o mesmo padrão, com a consequência da ação explícita e mensagens de erro no diálogo.
