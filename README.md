# Shopify Funções — contexto técnico completo

Este repositório reúne **dois aplicativos Shopify independentes** relacionados a Pix, cartão, promoções e regras de checkout. Ele foi organizado dessa forma para preservar tanto uma solução baseada somente em extensões quanto o backup completo da aplicação PixMais já preparada para backend, banco de dados e hospedagem.

Este documento é também um **arquivo de contexto para agentes de IA**. Antes de editar qualquer código, use as seções abaixo para identificar a pasta correta, entender o fluxo afetado e evitar misturar configurações de dois apps Shopify diferentes.

## Resumo rápido

| Pasta | Identidade do app | Arquitetura | Principal responsabilidade |
| --- | --- | --- | --- |
| [`app-bloqueio-pix`](./app-bloqueio-pix) | `app-bloqueio-pix` | App _extension-only_, sem backend próprio | Impedir a mistura de variantes Pix/Cartão, ajustar o carrinho e filtrar meios de pagamento |
| [`PixMais_Backup_2026-09-12_1150`](./PixMais_Backup_2026-09-12_1150) | `PixMais - Manoel Coelho` | App web completo com React Router, backend, Prisma/PostgreSQL, Vercel e extensões | Cadastrar promoções Pix, gravar metafields, calcular descontos e controlar o Pix no checkout |

As duas pastas:

- possuem `package.json`, lockfiles, `pnpm-workspace.yaml` e `shopify.app.toml` próprios;
- apontam para registros de aplicativo Shopify diferentes;
- têm extensões, handles, scopes e processos de implantação diferentes;
- devem ser instaladas, executadas e publicadas separadamente;
- não compartilham banco de dados nem estado de execução;
- não devem ter seus arquivos de configuração copiados de uma para a outra sem uma decisão explícita.

O arquivo [`app icon.png`](./app%20icon.png) é um recurso visual disponível na raiz e não participa da execução dos projetos.

## Regra de decisão: qual pasta alterar?

Escolha **`app-bloqueio-pix`** se a solicitação mencionar:

- variantes de produto com nomes contendo “Pix”, “Cartão”, “Crédito” ou “Débito”;
- carrinho com itens Pix e Cartão misturados;
- modal para converter todos os itens do carrinho para uma única condição;
- ocultar Pix ou cartão no checkout conforme as variantes presentes;
- `cart.payment-methods.transform.run` em Rust;
- `cart.validations.generate.run` em Rust;
- App Home, FAQs/metaobjects ou ferramentas do Shopify Admin desse app;
- a extensão de tema `ajuste-promocao-carrinho`.

Escolha **`PixMais_Backup_2026-09-12_1150`** se a solicitação mencionar:

- PixMais ou “PixMais - Manoel Coelho”;
- cadastro de preço promocional Pix;
- campanhas, produtos avulsos, datas de início/fim ou metafields de promoção;
- desconto automático para chegar ao preço Pix configurado;
- `pix-price-discount`, `pix-payment-control` ou `pix-promo-storefront`;
- painel React Router, autenticação Shopify, webhooks ou App Bridge;
- sessões Prisma, PostgreSQL, `DATABASE_URL` ou migrações;
- implantação da aplicação na Vercel;
- instalação usada/documentada para a loja Sonho da Festa.

Se a tarefa não disser qual app usar, **não altere as duas pastas automaticamente**. Compare o pedido com a tabela acima e confirme os arquivos de entrada indicados neste README.

---

## Projeto 1: `app-bloqueio-pix`

### Objetivo funcional

Este projeto implementa uma estratégia em que a condição de pagamento faz parte do **título da variante do produto**. O código reconhece palavras relacionadas a Pix e cartão nos títulos e usa essa informação em três pontos:

1. no storefront, detecta carrinhos mistos e oferece a conversão das variantes;
2. no checkout, bloqueia a continuação se ainda houver itens Pix e Cartão misturados;
3. nos meios de pagamento, oculta a opção incompatível com a condição escolhida no carrinho.

Não há servidor web próprio nesta pasta. O app usa acesso direto à API pelo Shopify Admin e concentra sua lógica nas extensões.

### Fluxo de execução

```text
Título da variante do produto
        │
        ├── contém "pix" ───────────────► condição Pix
        │
        └── contém cartão/crédito/débito ► condição Cartão
                    │
                    ▼
       Theme App Extension verifica o carrinho
                    │
          itens de condições diferentes?
             │                  │
            não                sim
             │                  ▼
             │         modal converte as variantes
             │                  │
             └──────────────────┤
                                ▼
                  Cart Validation impede mistura
                                │
                                ▼
              Payment Customization oculta a opção
              incompatível no checkout
```

### Regras atuais da lógica

- Uma variante é considerada Pix quando o título contém `pix`.
- Uma variante é considerada Cartão quando o título contém termos equivalentes a cartão, crédito ou débito.
- Se o carrinho tiver ao menos uma variante Pix e ao menos uma variante Cartão, a validação retorna erro para o carrinho inteiro.
- Se houver qualquer variante Cartão, a Function de pagamento oculta métodos cujo nome contém `pix`.
- Se não houver Cartão, mas houver variante Pix, a Function oculta métodos associados a cartão/crédito e bandeiras reconhecidas no código.
- O script do tema pode substituir cada linha incompatível pela variante correspondente do mesmo produto.
- A substituição adiciona primeiro a nova variante e remove depois a linha antiga, reduzindo o risco de perder o item em caso de erro.
- A identificação depende de convenções de nomes. Renomear variantes ou meios de pagamento pode alterar o comportamento.

### Extensões e arquivos de entrada

| Extensão | Tipo/target | Arquivo principal | Responsabilidade |
| --- | --- | --- | --- |
| `bloqueio-cartao-pix` | Shopify Function — `cart.payment-methods.transform.run` | `extensions/bloqueio-cartao-pix/src/cart_payment_methods_transform_run.rs` | Lê as variantes no carrinho e oculta Pix ou cartão conforme a condição encontrada |
| `validar-carrinho-pix-cartao` | Shopify Function — `cart.validations.generate.run` | `extensions/validar-carrinho-pix-cartao/src/cart_validations_generate_run.rs` | Retorna erro quando Pix e Cartão aparecem juntos no carrinho |
| `ajuste-promocao-carrinho` | Theme App Extension | `extensions/ajuste-promocao-carrinho/assets/promo-payment-sync.js` | Detecta mistura no storefront, abre o modal e troca variantes via Ajax Cart API |
| `app-home` | UI Extension — `admin.app.home.render` | `extensions/app-home/src/AppHome.jsx` | Renderiza páginas Home, FAQ e Settings dentro do Admin |
| `app-tools` | UI Extension — `admin.app.tools.data` | `extensions/app-tools/src/index.js` | Registra as ferramentas `list_faqs` e `get_faq` para consultar FAQs |

Arquivos compartilhados importantes:

- `shared/models/faq.ts`: acesso aos metaobjects de FAQ;
- `shared/utils/gid.ts`: conversão de IDs globais da Shopify;
- `shopify.app.toml`: identidade do app, scopes, metaobjects, metafields e configuração de acesso direto;
- `pnpm-workspace.yaml`: inclui todos os pacotes abaixo de `extensions/*`.

### Configuração Shopify relevante

O `shopify.app.toml` declara:

- app incorporado ao Shopify Admin;
- acesso direto à Admin API em modo online;
- scopes `write_products`, `write_payment_customizations` e `write_validations`;
- metaobject `app:faq` com pergunta, resposta e indicador de exibição;
- metafield de produto que referencia uma FAQ;
- resumo para a extensão Sidekick.

O `client_id` versionado identifica o app, mas **não é uma credencial secreta**. Client Secret e tokens nunca devem entrar no Git.

### Estrutura

```text
app-bloqueio-pix/
├── extensions/
│   ├── ajuste-promocao-carrinho/
│   ├── app-home/
│   ├── app-tools/
│   ├── bloqueio-cartao-pix/
│   └── validar-carrinho-pix-cartao/
├── shared/
│   ├── models/faq.ts
│   └── utils/gid.ts
├── package.json
├── pnpm-workspace.yaml
├── shopify.app.toml
└── README.md
```

### Instalação, desenvolvimento e publicação

```powershell
cd app-bloqueio-pix
pnpm install
pnpm dev
```

Scripts disponíveis:

```powershell
pnpm build       # executa shopify app build
pnpm dev         # executa shopify app dev
pnpm info        # mostra o app Shopify vinculado
pnpm generate    # gera extensões ou recursos pelo Shopify CLI
pnpm deploy      # publica uma nova versão do app/extensões
```

As duas Functions são escritas em Rust e compiladas para `wasm32-unknown-unknown`. Se a compilação local reclamar do target, o ambiente Rust precisa ter suporte a WebAssembly. As pastas `target`, `dist` e `node_modules` são geradas localmente e não devem ser versionadas.

### Pontos de atenção para uma IA

- Não substitua a detecção textual das variantes sem avaliar produtos já cadastrados com essa convenção.
- Mantenha consistentes as palavras reconhecidas pelo script do tema e pelas duas Functions Rust.
- Alterar apenas o JavaScript do tema não altera a validação executada pela Shopify no checkout.
- Alterar apenas a validação não corrige automaticamente um carrinho misto no storefront.
- O App Home/FAQ é um recurso separado da regra Pix/Cartão, apesar de estar no mesmo app.
- Antes de um deploy, valide que a CLI está vinculada ao app correto exibido por `pnpm info`.

---

## Projeto 2: `PixMais_Backup_2026-09-12_1150`

### Natureza da pasta

Esta pasta é um **snapshot/backup datado de 12/09/2026** que contém uma aplicação PixMais completa. O README interno foi posteriormente atualizado com o procedimento e o estado verificado em 17/09/2026. O nome da pasta foi mantido para preservar a origem do backup; ele não significa que todos os arquivos deixaram de ser utilizados.

Segundo a documentação existente no próprio projeto, este snapshot foi preparado para o app `PixMais - Manoel Coelho`, com aplicação web na Vercel, sessões em PostgreSQL e instalação interna documentada na loja Sonho da Festa. Esses dados descrevem o estado registrado no backup e devem ser novamente verificados antes de qualquer operação de produção.

### Objetivo funcional

O PixMais permite que o lojista selecione produtos, defina um preço Pix e opcionalmente um período de campanha. A aplicação grava dados em metafields Shopify. Uma Function lê esses dados e calcula o desconto necessário no checkout; outra controla o meio de pagamento Pix. Uma extensão de tema comunica a promoção na loja.

### Arquitetura

```text
Shopify Admin
    │
    ▼
App incorporado (React Router + App Bridge)
    │ loader/action autenticados
    ▼
app/lib/pixmais.server.ts
    ├── lê/salva a configuração do app
    ├── valida o preço Pix
    ├── grava/remove metafields de promoção
    ├── encontra as Functions pelos handles
    └── garante os objetos que ativam as Functions
             │
             ├── pix-price-discount
             └── pix-payment-control

Sessões OAuth ──► Prisma ──► PostgreSQL
Aplicação web ──► Vercel
Storefront ─────► pix-promo-storefront
Checkout ───────► Shopify Functions publicadas em WebAssembly
```

### Fluxo de dados da promoção

1. O usuário abre a rota principal autenticada do app.
2. O `loader` de `app/routes/app._index.tsx` chama `loadPixMais()` e carrega configuração e informações dos produtos.
3. Ao salvar, o `action` valida o payload recebido e normaliza a configuração.
4. Para cada promoção, `validatePixPrice()` confirma que o preço Pix é válido.
5. `syncPromotionMetafields()` grava preço, início e fim nos metafields Shopify.
6. `savePixMaisConfig()` persiste a configuração associada à instalação do app.
7. `ensurePixMaisInfrastructure()` procura as Functions publicadas e garante a existência dos objetos/owners necessários para executá-las.
8. No checkout, `pix-price-discount` calcula o desconto e `pix-payment-control` controla o método Pix.
9. No storefront, `pix-promo-storefront` apresenta a comunicação da promoção.

### Metafields de produto

O `shopify.app.toml` define, sob o namespace reservado do app:

| Chave | Tipo | Uso |
| --- | --- | --- |
| `pix_price_cents` | `number_integer` | Preço promocional Pix armazenado em centavos |
| `pix_promo_starts_at` | `date_time` | Início da validade da promoção |
| `pix_promo_ends_at` | `date_time` | Fim opcional da validade |

O código também possui rotinas de sincronização e remoção desses dados. Antes de mudar nomes, namespaces ou tipos, pesquise todos os consumidores nas Functions, backend e extensão de tema.

### Extensões e arquivos de entrada

| Extensão | Tipo/target | Arquivo principal | Responsabilidade |
| --- | --- | --- | --- |
| `pix-price-discount` | Function — descontos em linhas e opções de entrega | `extensions/pix-price-discount/src/cart_lines_discounts_generate_run.js` e `cart_delivery_options_discounts_generate_run.js` | Calcula o desconto para alcançar o preço Pix configurado |
| `pix-payment-control` | Function — `cart.payment-methods.transform.run` | `extensions/pix-payment-control/src/cart_payment_methods_transform_run.js` | Controla o método Pix de acordo com a configuração |
| `pix-promo-storefront` | Theme App Extension | `extensions/pix-promo-storefront/assets/pix-promo.js` e `pix-promo-vitrine.js` | Exibe informações da promoção em páginas e componentes da loja |

Arquivos centrais da aplicação:

| Arquivo | Papel |
| --- | --- |
| `app/routes/app._index.tsx` | Tela principal, campanhas, produtos avulsos, `loader`, `action` e envio das alterações |
| `app/lib/pixmais.server.ts` | Regra de negócio no servidor, GraphQL Admin API, metafields, configuração e infraestrutura das Functions |
| `app/lib/pixmais.client.ts` | Utilitários usados no lado cliente |
| `app/lib/pixmais.shared.ts` | Tipos e lógica compartilhada |
| `app/shopify.server.ts` | Autenticação, API version, sessão Prisma e distribuição do app |
| `app/db.server.ts` | Instância do Prisma Client |
| `prisma/schema.prisma` | Modelo de sessão e conexão PostgreSQL |
| `shopify.app.toml` | Identidade, URL, callback, scopes, webhooks e metafields do app |
| `react-router.config.ts` | Configuração SSR/React Router com preset de hospedagem |
| `vercel.json` | Configuração de implantação na Vercel |

### Shopify Functions e owners

Publicar uma Function com `shopify app deploy` torna seu código disponível no app, mas isso sozinho não garante sua execução no checkout. O backend usa `ensurePixMaisInfrastructure()` para:

- localizar a Function `pix-price-discount` pelo handle;
- garantir um desconto automático pertencente a essa Function;
- localizar a Function `pix-payment-control` pelo handle;
- garantir uma customização de pagamento ativa pertencente a essa Function.

Os handles são contratos entre a configuração das extensões e o backend. Alterá-los em apenas um lado impede que a infraestrutura seja encontrada ou criada.

Limitação registrada no README interno: a Function de desconto declara targets para linhas e opções de entrega, mas o owner atualmente documentado usa somente a classe de desconto de produto. Portanto, não se deve presumir que desconto/frete grátis esteja ativo apenas porque o target de entrega existe no código.

### Banco de dados

O Prisma usa PostgreSQL e o modelo `Session` para armazenar sessões OAuth da Shopify, incluindo tokens de acesso. Portanto:

- `DATABASE_URL` é obrigatória para o backend;
- o banco é parte crítica da autenticação;
- logs e dumps não podem expor o campo `accessToken`;
- alterações no schema exigem migração e validação antes do deploy;
- o banco não armazena sozinho toda a configuração comercial: parte relevante vive na Shopify.

### Variáveis de ambiente esperadas

O código referencia ao menos:

```text
DATABASE_URL
SHOPIFY_API_KEY
SHOPIFY_API_SECRET
SHOPIFY_APP_URL
SCOPES
SHOP_CUSTOM_DOMAIN        # opcional
```

Os valores reais não fazem parte do repositório. O arquivo `.env.local` existente na máquina é ignorado pelo Git.

### Scopes e distribuição

O app solicita:

- `write_products`;
- `write_discounts`;
- `write_payment_customizations`.

Em `app/shopify.server.ts`, a distribuição está configurada como `AppDistribution.AppStore`. O README interno explica que a instalação atual foi realizada dentro da organização proprietária e que isso **não equivale à aprovação ou distribuição pública pela Shopify App Store**. Não trate o procedimento interno documentado como autorização para distribuir o app a lojas externas.

### Estrutura

```text
PixMais_Backup_2026-09-12_1150/
├── app/
│   ├── lib/                 # lógica PixMais cliente/servidor/compartilhada
│   ├── routes/              # painel, autenticação e webhooks
│   ├── db.server.ts
│   └── shopify.server.ts
├── extensions/
│   ├── pix-payment-control/
│   ├── pix-price-discount/
│   └── pix-promo-storefront/
├── prisma/
│   ├── migrations/
│   └── schema.prisma
├── public/
├── _backups/                # versões históricas; não são os arquivos ativos
├── package.json
├── pnpm-workspace.yaml
├── shopify.app.toml
├── react-router.config.ts
├── vercel.json
└── README.md
```

Arquivos como `DONOR_HOMEPAGE_FINAL.jsx`, `DONOR_PIXMAIS_FINAL.txt` e o conteúdo de `_backups/` são referências históricas/doadoras. Uma IA não deve editá-los achando que são automaticamente carregados pela aplicação. O código ativo fica principalmente em `app/` e `extensions/`.

### Instalação e desenvolvimento

Versões declaradas:

- Node.js `>=20.19 <22` ou `>=22.12`;
- pnpm `11.25.0`;
- PostgreSQL acessível pelo Prisma;
- Shopify CLI autenticada.

```powershell
cd PixMais_Backup_2026-09-12_1150
pnpm install
pnpm setup
pnpm dev
```

Scripts disponíveis:

```powershell
pnpm build             # gera o build React Router
pnpm dev               # inicia o ambiente pela Shopify CLI
pnpm start             # executa build/server/index.js
pnpm setup             # prisma generate + prisma migrate deploy
pnpm lint              # executa ESLint
pnpm typecheck         # gera tipos das rotas e executa tsc --noEmit
pnpm graphql-codegen   # atualiza tipos/artefatos GraphQL
pnpm config:link       # vincula o diretório a um app Shopify
pnpm config:use        # escolhe uma configuração do app
pnpm deploy            # publica configuração e extensões na Shopify
```

### Implantação

Há duas entregas distintas:

1. **Aplicação web**: interface, rotas, backend e acesso ao banco são implantados na Vercel.
2. **Configuração/extensões Shopify**: Functions, extensão de tema, scopes e configurações são publicados com Shopify CLI.

Mudança apenas em backend/interface:

```powershell
pnpm build
vercel --prod
```

Mudança em extensões ou `shopify.app.toml`:

```powershell
pnpm build
shopify app deploy
vercel --prod
```

Esses comandos alteram ambientes externos. Antes de executá-los, confirme conta, organização, app, loja, projeto Vercel e variáveis selecionadas.

### Pontos de atenção para uma IA

- Use `app/routes/app._index.tsx` como ponto de partida para comportamento do painel.
- Use `app/lib/pixmais.server.ts` como ponto de partida para regras, GraphQL e persistência na Shopify.
- Não edite `_backups/` como solução principal; primeiro identifique o arquivo ativo equivalente.
- Não altere handles das Functions sem atualizar o backend que os procura.
- Não altere metafields sem atualizar todos os leitores e escritores.
- Não presuma que deploy da Vercel publique Functions Shopify, nem o inverso.
- Não execute migração, deploy ou vinculação a outro app sem conferir o ambiente de destino.
- Não presuma que o estado de produção documentado em setembro de 2026 continua igual; verifique antes de agir sobre produção.
- Consulte o [README específico do PixMais](./PixMais_Backup_2026-09-12_1150/README.md) para o histórico operacional detalhado.

---

## Segurança e arquivos ignorados

O [`.gitignore`](./.gitignore) da raiz exclui, em qualquer uma das pastas:

- `.env` e variantes locais;
- `node_modules`;
- builds, `dist` e `target`;
- metadados locais da Shopify, Vercel, Cursor e Gemini;
- caches, logs e bancos SQLite locais;
- configurações locais de IDE.

Nunca versionar:

- `SHOPIFY_API_SECRET`;
- tokens Admin API, Storefront API, GitHub ou Vercel;
- `DATABASE_URL` real;
- cookies, sessões ou dumps do banco;
- chaves privadas;
- conteúdo copiado de painéis que contenha credenciais.

IDs públicos de app e URLs públicas podem aparecer em configurações, mas devem ser revisados antes de tornar o repositório público.

## Procedimento recomendado para qualquer alteração

1. Leia este README e o README interno da pasta escolhida.
2. Confirme qual dos dois apps atende à solicitação.
3. Leia o `AGENTS.md` existente dentro da pasta.
4. Verifique `git status` antes de editar e preserve alterações não relacionadas.
5. Localize o arquivo ativo; não use automaticamente arquivos de `_backups` ou `DONOR_*`.
6. Faça a alteração no menor conjunto coerente de arquivos.
7. Execute as validações disponíveis para o projeto.
8. Revise `git diff` e procure credenciais antes do commit.
9. Só faça deploy quando o destino estiver explicitamente confirmado.

Validações mínimas sugeridas:

```powershell
# Projeto extension-only
cd app-bloqueio-pix
pnpm build

# Projeto PixMais completo
cd PixMais_Backup_2026-09-12_1150
pnpm typecheck
pnpm lint
pnpm build
```

## Git

O repositório Git existe na raiz e contém as duas pastas. Não inicialize outro `.git` dentro delas.

Fluxo sugerido:

```powershell
git checkout -b descricao-da-alteracao
git add .
git diff --cached
git commit -m "Descrição objetiva da alteração"
git push -u origin descricao-da-alteracao
```

## Checklist rápido para agentes de IA

Antes de responder que uma tarefa está concluída, confirme:

- [ ] a pasta correta foi alterada;
- [ ] arquivos históricos não foram confundidos com arquivos ativos;
- [ ] contratos entre tema, backend, metafields e Functions continuam consistentes;
- [ ] nenhum segredo foi adicionado;
- [ ] dependências e builds gerados não foram versionados;
- [ ] testes/build/typecheck relevantes foram executados ou a impossibilidade foi informada;
- [ ] nenhum deploy externo foi feito sem confirmar o destino;
- [ ] a documentação foi atualizada se arquitetura, comandos ou comportamento mudaram.
