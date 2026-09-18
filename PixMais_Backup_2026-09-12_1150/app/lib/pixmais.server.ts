export const CONFIG_NAMESPACE = "pixmais";
export const CONFIG_KEY = "config_v1";

export const EMPTY_CONFIG = {
  version: 1,
  campaigns: [],
  standalonePromotions: [],
};

const DISCOUNT_FUNCTION_HANDLE = "pix-price-discount";
const PAYMENT_FUNCTION_HANDLE = "pix-payment-control";

function throwUserErrors(errors: any[] | undefined) {
  if (errors?.length) {
    throw new Error(
      errors[0]?.message || "A Shopify recusou a alteração.",
    );
  }
}

async function graphql(
  admin: any,
  query: string,
  variables?: Record<string, unknown>,
) {
  const response = variables
    ? await admin.graphql(query, { variables })
    : await admin.graphql(query);

  const json: any = await response.json();

  if (json.errors?.length) {
    throw new Error(
      json.errors[0]?.message || "Erro na API da Shopify.",
    );
  }

  return json.data;
}

export function normalizeConfig(value: any) {
  return {
    version: 1,
    campaigns: Array.isArray(value?.campaigns)
      ? value.campaigns.map((campaign: any) => ({
          id: String(campaign.id || ""),
          name: String(campaign.name || "Campanha"),
          startsAt: campaign.startsAt || "",
          endsAt: campaign.endsAt || null,
          promotions: Array.isArray(campaign.promotions)
            ? campaign.promotions
            : [],
        }))
      : [],
    standalonePromotions: Array.isArray(value?.standalonePromotions)
      ? value.standalonePromotions
      : [],
  };
}

export async function ensurePixMaisInfrastructure(admin: any) {
  const data = await graphql(
    admin,
    `#graphql
      query PixMaisInfrastructureCheck {
        shopifyFunctions(first: 50) {
          nodes {
            id
            handle
            apiType
          }
        }

        discountNodes(first: 100) {
          edges {
            node {
              discount {
                ... on DiscountAutomaticApp {
                  discountId
                  title
                  status
                  appDiscountType {
                    functionId
                  }
                }
              }
            }
          }
        }

        paymentCustomizations(first: 100) {
          nodes {
            id
            title
            enabled
            shopifyFunction {
              id
              handle
            }
          }
        }
      }
    `,
  );

  const functions = data?.shopifyFunctions?.nodes || [];

  const discountFunction = functions.find(
    (item: any) =>
      item.handle === DISCOUNT_FUNCTION_HANDLE,
  );

  const paymentFunction = functions.find(
    (item: any) =>
      item.handle === PAYMENT_FUNCTION_HANDLE,
  );

  if (!discountFunction) {
    throw new Error(
      "A função de desconto do PixMais não está disponível nesta instalação.",
    );
  }

  if (!paymentFunction) {
    throw new Error(
      "A função de pagamento do PixMais não está disponível nesta instalação.",
    );
  }

  const discounts = (data?.discountNodes?.edges || [])
    .map((edge: any) => edge?.node?.discount)
    .filter(Boolean);

  const hasDiscount = discounts.some(
    (discount: any) =>
      discount?.appDiscountType?.functionId ===
      discountFunction.id,
  );

  const defaultDiscountTitle = "Preço especial no Pix";

  const discountTitleTaken = discounts.some(
    (discount: any) =>
      discount?.title === defaultDiscountTitle &&
      discount?.appDiscountType?.functionId !==
        discountFunction.id,
  );

  const discountTitle = discountTitleTaken
    ? "Preço especial no Pix - PixMais"
    : defaultDiscountTitle;

  const paymentCustomizations =
    data?.paymentCustomizations?.nodes || [];

  const hasPaymentCustomization =
    paymentCustomizations.some(
      (customization: any) =>
        customization?.shopifyFunction?.id ===
        paymentFunction.id,
    );

  const defaultPaymentTitle = "Controle de pagamento Pix";

  const paymentTitleTaken = paymentCustomizations.some(
    (customization: any) =>
      customization?.title === defaultPaymentTitle &&
      customization?.shopifyFunction?.id !==
        paymentFunction.id,
  );

  const paymentTitle = paymentTitleTaken
    ? "Controle de pagamento Pix - PixMais"
    : defaultPaymentTitle;

  if (!hasDiscount) {
    const result = await graphql(
      admin,
      `#graphql
        mutation PixMaisCreateDiscount(
          $automaticAppDiscount: DiscountAutomaticAppInput!
        ) {
          discountAutomaticAppCreate(
            automaticAppDiscount: $automaticAppDiscount
          ) {
            automaticAppDiscount {
              discountId
              title
              status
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
        automaticAppDiscount: {
          title: discountTitle,
          functionHandle: DISCOUNT_FUNCTION_HANDLE,
          discountClasses: ["PRODUCT"],
          appliesOnOneTimePurchase: true,
          appliesOnSubscription: true,
          startsAt: new Date().toISOString(),
          combinesWith: {
            orderDiscounts: false,
            productDiscounts: false,
            shippingDiscounts: false,
          },
        },
      },
    );

    throwUserErrors(
      result?.discountAutomaticAppCreate?.userErrors,
    );
  }

  if (!hasPaymentCustomization) {
    const result = await graphql(
      admin,
      `#graphql
        mutation PixMaisCreatePaymentCustomization(
          $paymentCustomization: PaymentCustomizationInput!
        ) {
          paymentCustomizationCreate(
            paymentCustomization: $paymentCustomization
          ) {
            paymentCustomization {
              id
              title
              enabled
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
        paymentCustomization: {
          title: paymentTitle,
          enabled: true,
          functionHandle: PAYMENT_FUNCTION_HANDLE,
          metafields: [
            {
              namespace: "$app",
              key: "configuration",
              type: "json",
              value: JSON.stringify({
                pixMethodNameContains: ["pix"],
              }),
            },
          ],
        },
      },
    );

    throwUserErrors(
      result?.paymentCustomizationCreate?.userErrors,
    );
  }

  return {
    discountReady: true,
    paymentCustomizationReady: true,
  };
}

export async function loadPixMais(admin: any) {
  await ensurePixMaisInfrastructure(admin);

  const data = await graphql(
    admin,
    `#graphql
      query PixMaisLoad {
        shop {
          name
          ianaTimezone
        }

        currentAppInstallation {
          id
          metafield(
            namespace: "pixmais"
            key: "config_v1"
          ) {
            value
          }
        }
      }
    `,
  );

  const installation = data?.currentAppInstallation;
  const raw = installation?.metafield?.value;

  let config = { ...EMPTY_CONFIG };

  if (raw) {
    try {
      config = normalizeConfig(JSON.parse(raw));
    } catch {
      config = { ...EMPTY_CONFIG };
    }
  }

  return {
    shopName: data?.shop?.name || "",
    timeZone: data?.shop?.ianaTimezone || "UTC",
    installationId: installation?.id || "",
    config,
    configExists: Boolean(raw),
  };
}

export async function savePixMaisConfig(
  admin: any,
  installationId: string,
  config: any,
) {
  if (!installationId) {
    throw new Error(
      "Instalação do PixMais não encontrada.",
    );
  }

  const data = await graphql(
    admin,
    `#graphql
      mutation PixMaisSaveConfig(
        $metafields: [MetafieldsSetInput!]!
      ) {
        metafieldsSet(metafields: $metafields) {
          metafields {
            id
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
      metafields: [
        {
          ownerId: installationId,
          namespace: CONFIG_NAMESPACE,
          key: CONFIG_KEY,
          type: "json",
          value: JSON.stringify(config),
        },
      ],
    },
  );

  throwUserErrors(data?.metafieldsSet?.userErrors);
}

export async function getResourceInfo(
  admin: any,
  resourceId: string,
) {
  const data = await graphql(
    admin,
    `#graphql
      query PixMaisResourceInfo($id: ID!) {
        node(id: $id) {
          __typename

          ... on Product {
            id
            title
            priceRangeV2 {
              minVariantPrice {
                amount
                currencyCode
              }

              maxVariantPrice {
                amount
                currencyCode
              }
            }
          }

          ... on ProductVariant {
            id
            title
            price

            product {
              id
              title

              priceRangeV2 {
                minVariantPrice {
                  currencyCode
                }
              }
            }
          }
        }
      }
    `,
    {
      id: resourceId,
    },
  );

  const node = data?.node;

  if (!node) {
    throw new Error(
      "Produto ou variação não encontrado na Shopify.",
    );
  }

  if (node.__typename === "ProductVariant") {
    const amount = Number(node.price);
    const currency =
      node.product?.priceRangeV2?.minVariantPrice
        ?.currencyCode || "BRL";

    return {
      targetType: "VARIANT",
      normalCents: Math.round(amount * 100),
      min: amount,
      max: amount,
      currency,
      productTitle: node.product?.title || "",
      variantTitle: node.title || "Variação",
    };
  }

  if (node.__typename === "Product") {
    const min = Number(
      node.priceRangeV2?.minVariantPrice?.amount || 0,
    );

    const max = Number(
      node.priceRangeV2?.maxVariantPrice?.amount || 0,
    );

    const currency =
      node.priceRangeV2?.minVariantPrice?.currencyCode ||
      "BRL";

    return {
      targetType: "PRODUCT",
      normalCents: Math.round(min * 100),
      min,
      max,
      currency,
      productTitle: node.title || "",
      variantTitle: null,
    };
  }

  throw new Error(
    "O recurso selecionado não é um produto válido.",
  );
}

export async function validatePixPrice(
  admin: any,
  resourceId: string,
  pixPriceCents: number,
) {
  const info = await getResourceInfo(
    admin,
    resourceId,
  );

  if (
    !Number.isFinite(info.normalCents) ||
    info.normalCents <= 0
  ) {
    throw new Error(
      "Não foi possível identificar o preço normal.",
    );
  }

  if (pixPriceCents >= info.normalCents) {
    throw new Error(
      info.targetType === "VARIANT"
        ? "O preço Pix precisa ser menor que o preço normal desta variação."
        : "O preço Pix precisa ser menor que o menor preço normal das variações do produto.",
    );
  }

  return info;
}

export async function syncPromotionMetafields(
  admin: any,
  ownerId: string,
  pixPriceCents: number,
  startsAtIso: string,
  endsAtIso: string | null,
) {
  const metafields: any[] = [
    {
      ownerId,
      namespace: "$app",
      key: "pix_price_cents",
      type: "number_integer",
      value: String(pixPriceCents),
    },
    {
      ownerId,
      namespace: "$app",
      key: "pix_promo_starts_at",
      type: "date_time",
      value: startsAtIso,
    },
  ];

  if (endsAtIso) {
    metafields.push({
      ownerId,
      namespace: "$app",
      key: "pix_promo_ends_at",
      type: "date_time",
      value: endsAtIso,
    });
  }

  const data = await graphql(
    admin,
    `#graphql
      mutation PixMaisSyncMetafields(
        $metafields: [MetafieldsSetInput!]!
      ) {
        metafieldsSet(metafields: $metafields) {
          metafields {
            id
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
      metafields,
    },
  );

  throwUserErrors(data?.metafieldsSet?.userErrors);

  if (!endsAtIso) {
    await deletePromotionMetafields(
      admin,
      ownerId,
      ["pix_promo_ends_at"],
    );
  }
}

export async function syncCampaignMetafields(
  admin: any,
  promotions: any[],
  startsAtIso: string,
  endsAtIso: string | null,
) {
  for (const promotion of promotions) {
    const pixPriceCents = Number(
      promotion.pixPriceCents,
    );

    if (
      !Number.isFinite(pixPriceCents) ||
      pixPriceCents <= 0
    ) {
      continue;
    }

    await syncPromotionMetafields(
      admin,
      promotion.resourceId,
      pixPriceCents,
      startsAtIso,
      endsAtIso,
    );
  }
}

async function deletePromotionMetafields(
  admin: any,
  ownerId: string,
  keys: string[],
) {
  const data = await graphql(
    admin,
    `#graphql
      mutation PixMaisDeleteMetafields(
        $metafields: [MetafieldIdentifierInput!]!
      ) {
        metafieldsDelete(metafields: $metafields) {
          deletedMetafields {
            key
          }

          userErrors {
            field
            message
          }
        }
      }
    `,
    {
      metafields: keys.map((key) => ({
        ownerId,
        namespace: "$app",
        key,
      })),
    },
  );

  throwUserErrors(data?.metafieldsDelete?.userErrors);
}

export async function removePromotionMetafields(
  admin: any,
  ownerId: string,
) {
  await deletePromotionMetafields(
    admin,
    ownerId,
    [
      "pix_price_cents",
      "pix_promo_starts_at",
      "pix_promo_ends_at",
    ],
  );
}