# PixMais - Manoel Coelho

Aplicativo Shopify para cadastrar preco promocional no Pix, aplicar o desconto correspondente no checkout e controlar a exibicao do meio de pagamento Pix.

> Documento atualizado em 17/09/2026. Ele registra o procedimento realizado na loja **Sonho da Festa**, o estado verificado da instalacao e as diferencas entre instalar o app para uso proprio e distribui-lo publicamente. Nenhuma credencial deve ser adicionada a este arquivo.

## Resumo executivo

O projeto continua usando as duas Shopify Functions originais. A logica delas nao foi substituida e o app nao foi convertido em Custom App no codigo.

O que tornou a instalacao atual possivel foi:

1. criar um novo registro de app no Dev Dashboard da mesma organizacao Shopify da loja;
2. vincular o projeto local a esse registro;
3. publicar uma versao das extensoes com `shopify app deploy`;
4. hospedar a aplicacao web em uma URL real e persistente;
5. instalar o app na loja Sonho da Festa pelo fluxo interno do Dev Dashboard;
6. deixar o backend criar os objetos que ativam as Functions na loja.

Isso e diferente de publicar o app para qualquer lojista. O app ainda nao possui aprovacao nem listagem publica na Shopify App Store.

## A barreira original

A documentacao da Shopify estabelece, como regra geral:

- lojas de qualquer plano podem usar Functions fornecidas por apps publicos distribuidos pela Shopify App Store;
- Custom Apps que contem Shopify Functions sao permitidos somente em lojas Shopify Plus;
- algumas capacidades especificas de Functions continuam exclusivas do Plus.

Portanto, a interpretacao anterior sobre **Custom App + Shopify Functions + loja nao-Plus** estava correta. O ponto que faltava considerar era o fluxo interno de desenvolvimento e instalacao de um app pertencente a mesma organizacao da loja, sem transformar o projeto em uma Custom App distribuida por link.

Na instalacao atual:

- a loja Sonho da Festa usa o plano Grow, nao o Plus;
- o projeto continua configurado com `AppDistribution.AppStore` em `app/shopify.server.ts`;
- nao selecionamos nem implementamos Custom Distribution;
- o registro do app ainda nao e um app aprovado/listado publicamente;
- a instalacao foi feita internamente na loja da propria organizacao.

### Ressalva importante

O funcionamento observado nesta loja nao substitui a aprovacao da App Store para distribuicao geral. A documentacao publica da Shopify nao apresenta esse fluxo interno como uma forma de liberar um app com Functions para lojas externas em qualquer plano. Para repetir o processo fora da organizacao proprietaria, deve-se seguir o fluxo de distribuicao publica e revisao da Shopify, salvo mudanca oficial futura nas regras.

## Arquitetura em producao

| Componente             | Estado atual                                          |
| ---------------------- | ----------------------------------------------------- |
| App no Dev Dashboard   | `PixMais - Manoel Coelho`                             |
| Organizacao Shopify    | Sonho da Festa, ID `139442297`                        |
| Loja instalada         | `sonhodafestarj.myshopify.com`                        |
| Plano da loja          | Grow                                                  |
| Client ID              | `237a7625237066375ec9aff2cd8c974d`                    |
| Aplicacao web          | `https://pixmais-manoel-coelho.vercel.app`            |
| Hospedagem             | Vercel                                                |
| Banco de sessoes       | PostgreSQL provisionado pela integracao Prisma/Vercel |
| Framework              | React Router, app incorporado ao Shopify Admin        |
| Distribuicao no codigo | `AppDistribution.AppStore`                            |
| Aprovacao na App Store | Ainda nao realizada                                   |

O Client ID identifica o app e pode constar no repositorio. O Client Secret, tokens de acesso, `DATABASE_URL` e demais segredos nunca devem ser versionados.

## Shopify Functions mantidas

| Function              | Handle                | Target(s)                                                                            | Finalidade                                              |
| --------------------- | --------------------- | ------------------------------------------------------------------------------------ | ------------------------------------------------------- |
| Desconto Pix          | `pix-price-discount`  | `cart.lines.discounts.generate.run` e `cart.delivery-options.discounts.generate.run` | Calcula o desconto para chegar ao preco Pix configurado |
| Controle de pagamento | `pix-payment-control` | `cart.payment-methods.transform.run`                                                 | Controla o metodo Pix conforme a configuracao do app    |

Os fontes e os handles originais foram preservados. As extensoes ficam em:

- `extensions/pix-price-discount`;
- `extensions/pix-payment-control`.

### Como as Functions ficam ativas

Executar `shopify app deploy` publica o codigo WebAssembly e a configuracao das extensoes em uma versao do app. Isso disponibiliza as Functions para a instalacao, mas nao cria sozinho os objetos que as executam.

Ao abrir o PixMais, `ensurePixMaisInfrastructure()` em `app/lib/pixmais.server.ts`:

1. consulta as Functions disponiveis pelos handles;
2. procura um desconto automatico pertencente a `pix-price-discount`;
3. cria, se necessario, o desconto automatico **Preco especial no Pix**;
4. procura uma customizacao pertencente a `pix-payment-control`;
5. cria, se necessario, a customizacao **Controle de pagamento Pix**, habilitada.

Esses objetos sao os _owners_ das Functions. Sem eles, a extensao pode estar publicada e ainda assim nao executar no checkout.

### Observacao sobre frete

A Function de desconto declara um target de linhas do carrinho e outro de opcoes de entrega. Entretanto, o owner atualmente criado usa somente `discountClasses: ["PRODUCT"]`. Assim, o desconto de produto esta habilitado, mas a parte de frete gratis/desconto de entrega nao esta efetivamente habilitada pelo owner atual.

## O que foi alterado

### Shopify

- Criado um novo registro de app na organizacao correta.
- Projeto vinculado ao Client ID atual.
- Nome alterado para `PixMais - Manoel Coelho`.
- `application_url` e callback OAuth apontados para a Vercel.
- Mantidos os scopes:
  - `write_products`;
  - `write_discounts`;
  - `write_payment_customizations`.
- Publicadas novas versoes do app e das extensoes.
- Removidas de `shopify.app.toml` tres declaracoes de metafields de **variantes** que a validacao da CLI nao aceitava. As declaracoes de produto permaneceram.
- A gravacao em variantes nao foi removida da logica: o app continua usando `metafieldsSet` em tempo de execucao.

### Hospedagem e banco

- Adicionado o preset `@vercel/react-router`.
- Criados `react-router.config.ts` e `vercel.json`.
- Aplicacao publicada em `https://pixmais-manoel-coelho.vercel.app`.
- Prisma migrado de SQLite local para PostgreSQL persistente.
- Variaveis protegidas configuradas na Vercel para producao, preview e desenvolvimento.

Antes dessa hospedagem, o app instalado abria `example.com`, porque a URL do registro ainda era apenas a URL de exemplo. Publicar as Functions nao hospeda a interface web; sao duas entregas separadas.

## Arquivos principais modificados

| Arquivo                     | Alteracao                                                                         |
| --------------------------- | --------------------------------------------------------------------------------- |
| `shopify.app.toml`          | Novo app, nome, URL, callback, scopes e definicoes de metafields aceitas pela CLI |
| `shopify.app.linked.toml`   | Vinculo local com o novo registro do app                                          |
| `app/shopify.server.ts`     | Configuracao Shopify; permanece com `AppDistribution.AppStore`                    |
| `app/lib/pixmais.server.ts` | Provisionamento automatico dos owners das duas Functions                          |
| `prisma/schema.prisma`      | Provider alterado para PostgreSQL e `DATABASE_URL`                                |
| `prisma/migrations/*`       | Migracoes adaptadas para PostgreSQL                                               |
| `react-router.config.ts`    | SSR com preset da Vercel                                                          |
| `vercel.json`               | Framework React Router na Vercel                                                  |
| `package.json`              | Dependencia Vercel, scripts e versao do pnpm                                      |
| `pnpm-workspace.yaml`       | Overrides de dependencias                                                         |
| `pnpm-lock.yaml`            | Lockfile atualizado                                                               |
| `.gitignore`                | Protecao para `.vercel`, `.env*` e outros artefatos locais                        |

Nao foram alterados os algoritmos das duas Functions para viabilizar a instalacao.

## Procedimento realizado

### 1. Vincular o projeto ao app correto

Na raiz do projeto:

```powershell
shopify app config link
```

Foi selecionado/criado o app na organizacao Sonho da Festa. O projeto antigo estava ligado a um Client ID de outra organizacao, que retornava erro de autorizacao.

### 2. Conferir a configuracao

Os pontos essenciais de `shopify.app.toml` ficaram equivalentes a:

```toml
client_id = "237a7625237066375ec9aff2cd8c974d"
name = "PixMais - Manoel Coelho"
application_url = "https://pixmais-manoel-coelho.vercel.app"
embedded = true

[access_scopes]
scopes = "write_products,write_discounts,write_payment_customizations"

[auth]
redirect_urls = ["https://pixmais-manoel-coelho.vercel.app/auth/callback"]
```

### 3. Instalar dependencias e validar o build

```powershell
pnpm install
pnpm run build
```

O build de producao do React Router foi concluido. Existe uma pendencia separada no `pnpm typecheck`: arquivos antigos dentro de `_backups` e alguns tipos da interface ainda geram erros, embora nao impeçam o build de producao atual.

### 4. Publicar as extensoes Shopify

```powershell
shopify app deploy
```

Foram liberadas estas versoes:

- `pixmais-2026-09-12-1150`;
- `pixmais-production-2026-09-17` — versao atual documentada.

Versao atual no Dev Dashboard:

`https://dev.shopify.com/dashboard/139442297/apps/424388198401/versions/1132638896129`

O `deploy` cria uma versao imutavel da configuracao e das extensoes e a libera para as instalacoes do app. Nao e necessario executar `shopify app dev` para producao.

### 5. Preparar banco e hospedagem

O app foi associado ao projeto Vercel `pixmais-manoel-coelho`, recebeu um PostgreSQL persistente e teve as variaveis abaixo configuradas no ambiente protegido da plataforma:

```text
DATABASE_URL
SHOPIFY_API_KEY
SHOPIFY_API_SECRET
SHOPIFY_APP_URL
SCOPES
```

Depois, o deploy de producao foi realizado. Os valores dessas variaveis nao pertencem ao README nem ao Git.

### 6. Instalar na loja

No Dev Dashboard:

1. abrir o app `PixMais - Manoel Coelho`;
2. escolher a opcao de instalar o app;
3. selecionar a loja Sonho da Festa;
4. aceitar os scopes solicitados;
5. abrir o app pelo Shopify Admin.

Nao foi usado tunnel, preview local ou `shopify app dev` para manter a instalacao atual. A loja acessa diretamente o backend hospedado na Vercel.

### 7. Criar a infraestrutura funcional

Na primeira abertura autenticada, o backend executou `ensurePixMaisInfrastructure()` e criou ou confirmou:

- o desconto automatico ligado a `pix-price-discount`;
- a customizacao de pagamento ligada a `pix-payment-control`.

## Evidencias verificadas em 17/09/2026

Uma consulta somente de leitura na Admin API da loja confirmou:

```text
DISCOUNT_FUNCTION_AVAILABLE=true
PAYMENT_FUNCTION_AVAILABLE=true
DISCOUNT_OWNER_ACTIVE=true
PAYMENT_CUSTOMIZATION_ENABLED=true
PIXMAIS_DISCOUNTS=Preco especial no Pix:ACTIVE
PIXMAIS_PAYMENT_CUSTOMIZATIONS=Controle de pagamento Pix:true
```

Isso comprova que as duas extensoes estao disponiveis para a instalacao e que seus owners estao ativos/habilitados. Nao comprova, por si so, todos os resultados possiveis no checkout. Antes de considerar cada versao pronta, ainda deve ser feito um pedido de teste e devem ser conferidos os logs de execucao das Functions.

## O que esta solucao permite — e o que nao permite

### Permite atualmente

- usar o app instalado na loja Sonho da Festa;
- executar a aplicacao em uma loja real Grow;
- publicar novas versoes das duas Functions;
- manter a interface e as sessoes em infraestrutura de producao;
- cadastrar promocoes e manter os owners das Functions ativos.

### Nao permite automaticamente

- oferecer o app a qualquer loja externa sem revisao;
- chamar o app de aprovado ou listado na Shopify App Store;
- distribuir uma Custom App com Functions para lojas comuns;
- presumir que todas as capacidades Plus estejam liberadas;
- garantir que um comportamento interno nao documentado permanecera identico se a Shopify mudar suas politicas.

### Limites da Payment Customization

Mesmo quando a Function esta ativa, continuam valendo as limitacoes oficiais. Entre elas:

- operacoes sobre formas de pagamento restritas podem ser ignoradas;
- ocultar apenas um `placement` especifico e recurso Plus;
- Payment Customization nao roda no Shopify POS;
- no Shop Pay, as operacoes nao se aplicam aos metodos de pagamento, com excecao do campo nativo de vale-presente;
- carteiras e metodos com logotipo possuem restricoes de renomeacao e ordenacao;
- termos de pagamento sao recurso Plus.

## Uso antes da aprovacao x distribuicao publica

**Uso antes da aprovacao**, neste projeto, significa que o proprietario criou o app no proprio ambiente de desenvolvimento, publicou suas versoes, hospedou o backend e o instalou internamente em uma loja da mesma organizacao.

**Distribuicao publica** significa disponibilizar o app para comerciantes independentes. Para lojas de plano comum usarem um app publico com Functions, a regra documentada exige distribuicao pela Shopify App Store e, portanto, submissao e aprovacao no processo de revisao.

O primeiro caso resolve o uso proprio atual. Ele nao concede o segundo.

## Pode ser repetido em futuros apps?

Sim, para apps internos destinados a lojas que pertencem a mesma organizacao, desde que o Dev Dashboard permita a instalacao e a API/Function especifica esteja disponivel no plano. O roteiro e:

1. criar um registro separado para cada app;
2. vincular o projeto com `shopify app config link`;
3. declarar os scopes e URLs corretos;
4. implementar e compilar as Functions;
5. publicar uma versao com `shopify app deploy`;
6. hospedar o backend e usar banco persistente;
7. instalar na loja pelo Dev Dashboard;
8. criar o owner de cada Function;
9. testar o checkout e conferir os logs;
10. reavaliar a documentacao oficial para o plano e API utilizados.

Para distribuir o futuro app a lojas externas nao-Plus, planeje desde o inicio a modalidade publica e a revisao da App Store. Nao use esta instalacao interna como substituto desse processo.

## Fluxo para futuras atualizacoes

Quando houver mudanca somente no backend/interface:

```powershell
pnpm run build
vercel --prod
```

Quando houver mudanca em `shopify.app.toml` ou nas extensoes:

```powershell
pnpm run build
shopify app deploy
vercel --prod
```

Sempre conferir antes do deploy:

- se o projeto esta vinculado ao app correto;
- se nenhum `.env`, token ou Client Secret entrou no Git;
- se as migracoes do banco foram aplicadas;
- se os scopes novos foram aprovados pelo lojista;
- se as duas Functions e seus owners continuam ativos;
- se um checkout de teste produz o resultado esperado.

## Desenvolvimento local

Requisitos:

- Node.js `>=20.19 <22` ou `>=22.12`;
- pnpm `11.25.0`;
- Shopify CLI autenticada;
- variaveis de ambiente locais validas;
- PostgreSQL acessivel para o Prisma.

Comandos principais:

```powershell
pnpm install
pnpm run setup
pnpm run dev
```

Scripts uteis:

```powershell
pnpm run build
pnpm run typecheck
pnpm run lint
pnpm run deploy
pnpm run config:link
```

## Referencias oficiais

- [Shopify Functions: disponibilidade e conceitos](https://shopify.dev/docs/apps/build/functions)
- [Criar e instalar apps pelo Dev Dashboard](https://shopify.dev/docs/apps/build/dev-dashboard/create-apps-using-dev-dashboard)
- [Metodos de distribuicao de apps](https://shopify.dev/docs/apps/launch/distribution/select-distribution-method)
- [Desenvolvimento e teste local com Shopify CLI](https://shopify.dev/docs/apps/build/cli-for-apps/test-apps-locally)
- [Functions de customizacao de pagamentos e limitacoes](https://shopify.dev/docs/apps/build/checkout/payments)
- [Processo de revisao da Shopify App Store](https://shopify.dev/docs/apps/launch/app-store-review/review-process)
- [Shopify App React Router](https://shopify.dev/docs/api/shopify-app-react-router)
