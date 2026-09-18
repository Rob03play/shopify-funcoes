import { useState } from "react";
import type {
  ActionFunctionArgs,
  HeadersFunction,
  LoaderFunctionArgs,
} from "react-router";
import {
  useFetcher,
  useLoaderData,
} from "react-router";

import { authenticate } from "../shopify.server";
import { boundary } from "@shopify/shopify-app-react-router/server";

type PixMaisConfig = {
  version: number;
  campaigns: unknown[];
  standalonePromotions: unknown[];
};

const CONFIG_NAMESPACE = "pixmais";
const CONFIG_KEY = "config_v1";

function configVazia(): PixMaisConfig {
  return {
    version: 1,
    campaigns: [],
    standalonePromotions: [],
  };
}

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { admin } = await authenticate.admin(request);

  const response = await admin.graphql(
    `#graphql
      query PixMaisHome {
        shop {
          name
        }

        currentAppInstallation {
          id
          metafield(namespace: "pixmais", key: "config_v1") {
            value
          }
        }
      }
    `,
  );

  const json = await response.json();

  const installation = json.data?.currentAppInstallation;
  const rawConfig = installation?.metafield?.value;

  let config = configVazia();
  let configExists = false;

  if (rawConfig) {
    try {
      const parsed = JSON.parse(rawConfig);

      config = {
        version: 1,
        campaigns: Array.isArray(parsed?.campaigns)
          ? parsed.campaigns
          : [],
        standalonePromotions: Array.isArray(parsed?.standalonePromotions)
          ? parsed.standalonePromotions
          : [],
      };

      configExists = true;
    } catch {
      config = configVazia();
    }
  }

  return {
    shopName: json.data?.shop?.name || "",
    installationId: installation?.id || "",
    config,
    configExists,
  };
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { admin } = await authenticate.admin(request);
  const formData = await request.formData();

  const intent = String(formData.get("intent") || "");

  if (intent !== "initialize") {
    return {
      success: false,
      error: "Ação inválida.",
    };
  }

  const queryResponse = await admin.graphql(
    `#graphql
      query PixMaisInstallation {
        currentAppInstallation {
          id
        }
      }
    `,
  );

  const queryJson = await queryResponse.json();
  const installationId = queryJson.data?.currentAppInstallation?.id;

  if (!installationId) {
    return {
      success: false,
      error: "Instalação do PixMais não encontrada.",
    };
  }

  const mutationResponse = await admin.graphql(
    `#graphql
      mutation PixMaisInitialize($metafields: [MetafieldsSetInput!]!) {
        metafieldsSet(metafields: $metafields) {
          metafields {
            id
            namespace
            key
            value
          }

          userErrors {
            field
            message
            code
          }
        }
      }
    `,
    {
      variables: {
        metafields: [
          {
            ownerId: installationId,
            namespace: CONFIG_NAMESPACE,
            key: CONFIG_KEY,
            type: "json",
            value: JSON.stringify(configVazia()),
          },
        ],
      },
    },
  );

  const mutationJson = await mutationResponse.json();

  const userErrors =
    mutationJson.data?.metafieldsSet?.userErrors || [];

  if (userErrors.length > 0) {
    return {
      success: false,
      error: userErrors[0].message,
    };
  }

  return {
    success: true,
    error: null,
  };
};

export default function Index() {
  const {
    shopName,
    config,
    configExists,
  } = useLoaderData<typeof loader>();

  const fetcher = useFetcher<typeof action>();

  const [aba, setAba] =
    useState<"campanhas" | "avulsas">("campanhas");

  const inicializando = fetcher.state !== "idle";

  return (
    <s-page heading="Preços por Pagamento">
      {!configExists ? (
        <s-section>
          <s-stack gap="base">
            <s-banner tone="warning">
              O armazenamento do PixMais ainda precisa ser inicializado nesta instalação.
            </s-banner>

            <s-paragraph>
              Loja conectada: <s-text type="strong">{shopName}</s-text>
            </s-paragraph>

            <s-button
              variant="primary"
              loading={inicializando}
              onClick={() =>
                fetcher.submit(
                  { intent: "initialize" },
                  { method: "POST" },
                )
              }
            >
              Inicializar PixMais
            </s-button>

            {fetcher.data?.error ? (
              <s-banner tone="critical">
                {fetcher.data.error}
              </s-banner>
            ) : null}
          </s-stack>
        </s-section>
      ) : (
        <>
          <s-section>
            <s-stack direction="inline" gap="base">
              <s-button
                variant={aba === "campanhas" ? "primary" : "tertiary"}
                onClick={() => setAba("campanhas")}
              >
                Campanhas
              </s-button>

              <s-button
                variant={aba === "avulsas" ? "primary" : "tertiary"}
                onClick={() => setAba("avulsas")}
              >
                Promoções avulsas
              </s-button>
            </s-stack>

            <s-paragraph>
              {aba === "campanhas"
                ? "Use campanhas quando vários produtos compartilham o mesmo período."
                : "Use promoções avulsas quando cada produto precisa de preço ou período próprios."}
            </s-paragraph>
          </s-section>

          {aba === "campanhas" ? (
            <>
              <s-section heading="Nova campanha">
                <s-paragraph>
                  A migração do painel foi conectada com sucesso à configuração da Shopify.
                </s-paragraph>
              </s-section>

              <s-section heading="Campanhas">
                <s-paragraph>
                  {config.campaigns.length === 0
                    ? "Nenhuma campanha cadastrada ainda."
                    : `${config.campaigns.length} campanha(s) encontrada(s).`}
                </s-paragraph>
              </s-section>
            </>
          ) : (
            <s-section heading="Promoções avulsas">
              <s-paragraph>
                {config.standalonePromotions.length === 0
                  ? "Nenhuma promoção avulsa cadastrada ainda."
                  : `${config.standalonePromotions.length} promoção(ões) encontrada(s).`}
              </s-paragraph>
            </s-section>
          )}
        </>
      )}
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) => {
  return boundary.headers(headersArgs);
};