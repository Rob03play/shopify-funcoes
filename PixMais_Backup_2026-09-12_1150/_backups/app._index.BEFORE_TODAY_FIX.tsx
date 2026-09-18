import type {
  ActionFunctionArgs,
  LoaderFunctionArgs,
} from "react-router";
import {
  useFetcher,
  useLoaderData,
} from "react-router";
import {
  useEffect,
  useState,
} from "react";

import { authenticate } from "../shopify.server";
import {
  getResourceInfo,
  loadPixMais,
  removePromotionMetafields,
  savePixMaisConfig,
  syncPromotionMetafields,
  validatePixPrice,
} from "../lib/pixmais.server";
import {
  campaignPeriod,
  campaignStatus,
  centsToMoney,
  cloneConfig,
  findResource,
  inputValue,
  messageOf,
  moneyToCents,
  pickPromotionTargets,
  stripResource,
  targetLabel,
  todayInTimeZone,
} from "../lib/pixmais.client";

type Promotion = {
  resourceId: string;
  targetType: "PRODUCT" | "VARIANT";
  parentProductId: string | null;
  productTitle: string;
  variantTitle: string | null;
  pixPriceCents: number | null;
  startsAt: string | null;
  endsAt: string | null;
};

type Campaign = {
  id: string;
  name: string;
  startsAt: string;
  endsAt: string | null;
  promotions: Promotion[];
};

type PixMaisConfig = {
  version: number;
  campaigns: Campaign[];
  standalonePromotions: Promotion[];
};

type ResourceInfo = {
  targetType: "PRODUCT" | "VARIANT";
  normalCents: number;
  min: number;
  max: number;
  currency: string;
  productTitle: string;
  variantTitle: string | null;
};

function normalizeConfig(value: any): PixMaisConfig {
  return {
    version: 1,
    campaigns: Array.isArray(value?.campaigns)
      ? value.campaigns.map((campaign: any) => ({
          id: String(campaign?.id || ""),
          name: String(campaign?.name || "Campanha"),
          startsAt: String(campaign?.startsAt || ""),
          endsAt: campaign?.endsAt ? String(campaign.endsAt) : null,
          promotions: Array.isArray(campaign?.promotions)
            ? campaign.promotions.map(normalizePromotion)
            : [],
        }))
      : [],
    standalonePromotions: Array.isArray(value?.standalonePromotions)
      ? value.standalonePromotions.map(normalizePromotion)
      : [],
  };
}

function normalizePromotion(value: any): Promotion {
  return {
    resourceId: String(value?.resourceId || ""),
    targetType: value?.targetType === "VARIANT" ? "VARIANT" : "PRODUCT",
    parentProductId: value?.parentProductId
      ? String(value.parentProductId)
      : null,
    productTitle: String(value?.productTitle || "Produto"),
    variantTitle: value?.variantTitle
      ? String(value.variantTitle)
      : null,
    pixPriceCents:
      value?.pixPriceCents === null ||
      value?.pixPriceCents === undefined ||
      value?.pixPriceCents === ""
        ? null
        : Number(value.pixPriceCents),
    startsAt: value?.startsAt ? String(value.startsAt) : null,
    endsAt: value?.endsAt ? String(value.endsAt) : null,
  };
}

function serverToday(timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timeZone || "UTC",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());

  const map = Object.fromEntries(
    parts.map((part) => [part.type, part.value]),
  );

  return `${map.year}-${map.month}-${map.day}`;
}

function serverMoneyToCents(value: unknown) {
  if (typeof value !== "string") return null;

  let text = value.trim().replace(/\s/g, "");
  if (!text) return null;

  text = text.replace(/[^\d,.-]/g, "");

  if (text.includes(",")) {
    text = text.replace(/\./g, "").replace(",", ".");
  }

  const number = Number(text);

  if (!Number.isFinite(number) || number <= 0) {
    return null;
  }

  return Math.round(number * 100);
}

function uniqueResourceIds(config: PixMaisConfig) {
  return [
    ...new Set(
      [
        ...config.standalonePromotions,
        ...config.campaigns.flatMap((campaign) => campaign.promotions),
      ]
        .map((promotion) => String(promotion.resourceId || ""))
        .filter(Boolean),
    ),
  ];
}

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { admin } = await authenticate.admin(request);
  const base = await loadPixMais(admin);
  const config = normalizeConfig(base.config);
  const resourceInfo: Record<string, ResourceInfo | null> = {};

  await Promise.all(
    uniqueResourceIds(config).map(async (resourceId) => {
      try {
        resourceInfo[resourceId] =
          (await getResourceInfo(admin, resourceId)) as ResourceInfo;
      } catch {
        resourceInfo[resourceId] = null;
      }
    }),
  );

  return {
    ...base,
    config,
    resourceInfo,
  };
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { admin } = await authenticate.admin(request);

  try {
    const formData = await request.formData();
    const intent = String(formData.get("intent") || "");

    if (intent !== "commit") {
      throw new Error("Ação inválida.");
    }

    const rawPayload = String(formData.get("payload") || "{}");
    const payload = JSON.parse(rawPayload);
    const config = normalizeConfig(payload?.config);

    const loaded = await loadPixMais(admin);
    const installationId = String(loaded.installationId || "");

    const removeResourceIds = Array.isArray(payload?.removeResourceIds)
      ? [
          ...new Set(
            payload.removeResourceIds
              .map((id: any) => String(id || ""))
              .filter(Boolean),
          ),
        ]
      : [];

    for (const resourceId of removeResourceIds) {
      await removePromotionMetafields(admin, resourceId);
    }

    const syncPromotions = Array.isArray(payload?.syncPromotions)
      ? payload.syncPromotions
      : [];

    for (const item of syncPromotions) {
      const resourceId = String(item?.resourceId || "");
      const pixPriceCents = Number(item?.pixPriceCents);
      const startsAt = String(item?.startsAt || "");
      const endsAt = item?.endsAt ? String(item.endsAt) : null;

      if (!resourceId) {
        throw new Error("Produto inválido.");
      }

      if (
        !Number.isFinite(pixPriceCents) ||
        pixPriceCents <= 0
      ) {
        throw new Error("Informe um preço Pix válido.");
      }

      const effectiveStart =
        startsAt || serverToday(loaded.timeZone || "UTC");

      if (endsAt && endsAt < effectiveStart) {
        throw new Error(
          "A data final não pode ser menor que a data inicial.",
        );
      }

      await validatePixPrice(
        admin,
        resourceId,
        pixPriceCents,
      );

      await syncPromotionMetafields(
        admin,
        resourceId,
        pixPriceCents,
        `${effectiveStart}T00:00:00.000Z`,
        endsAt ? `${endsAt}T23:59:59.999Z` : null,
      );
    }

    await savePixMaisConfig(
      admin,
      installationId,
      config,
    );

    return {
      ok: true,
      message: String(payload?.message || "Alterações salvas."),
    };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error
          ? error.message
          : "Não foi possível salvar as alterações.",
    };
  }
};

export default function Index() {
  const data = useLoaderData<typeof loader>();
  const fetcher = useFetcher<typeof action>();

  const [tab, setTab] = useState<"campanhas" | "avulsas">(
    "campanhas",
  );
  const [config, setConfig] = useState<PixMaisConfig>(
    normalizeConfig(data.config),
  );
  const [error, setError] = useState("");

  const busy = fetcher.state !== "idle";
  const actionData = fetcher.data as
    | {
        ok?: boolean;
        message?: string;
        error?: string;
      }
    | undefined;

  useEffect(() => {
    setConfig(normalizeConfig(data.config));
  }, [data.config]);

  useEffect(() => {
    if (!actionData) return;

    const shopify = (window as any).shopify;

    if (actionData.ok) {
      setError("");

      if (actionData.message) {
        shopify?.toast?.show?.(actionData.message);
      }

      return;
    }

    if (actionData.error) {
      setError(actionData.error);
    }
  }, [actionData]);

  function commit(
    nextConfig: PixMaisConfig,
    options: {
      syncPromotions?: Array<{
        resourceId: string;
        pixPriceCents: number;
        startsAt: string;
        endsAt: string | null;
      }>;
      removeResourceIds?: string[];
      message?: string;
    } = {},
  ) {
    setError("");
    setConfig(nextConfig);

    const formData = new FormData();
    formData.set("intent", "commit");
    formData.set(
      "payload",
      JSON.stringify({
        config: nextConfig,
        syncPromotions: options.syncPromotions || [],
        removeResourceIds: options.removeResourceIds || [],
        message: options.message || "Alterações salvas.",
      }),
    );

    fetcher.submit(formData, {
      method: "post",
    });
  }

  function createCampaign(form: {
    name: string;
    startsAt: string;
    endsAt: string;
  }) {
    const name = String(form.name || "").trim();

    if (!name) {
      throw new Error("Informe o nome da campanha.");
    }

    const startsAt =
      form.startsAt || todayInTimeZone(data.timeZone);
    const endsAt = form.endsAt || null;

    if (endsAt && endsAt < startsAt) {
      throw new Error(
        "A data final não pode ser menor que a data inicial.",
      );
    }

    const campaign: Campaign = {
      id: `${Date.now()}-${Math.floor(Math.random() * 1000000)}`,
      name,
      startsAt,
      endsAt,
      promotions: [],
    };

    const nextConfig: PixMaisConfig = {
      ...config,
      campaigns: [campaign, ...config.campaigns],
    };

    commit(nextConfig, {
      message: "Campanha criada.",
    });
  }

  function updateCampaign(
    campaignId: string,
    form: {
      name: string;
      startsAt: string;
      endsAt: string;
    },
    priceDrafts: Record<string, string>,
  ) {
    const name = String(form.name || "").trim();

    if (!name) {
      throw new Error("Informe o nome da campanha.");
    }

    const startsAt =
      form.startsAt || todayInTimeZone(data.timeZone);
    const endsAt = form.endsAt || null;

    if (endsAt && endsAt < startsAt) {
      throw new Error(
        "A data final não pode ser menor que a data inicial.",
      );
    }

    const campaign = config.campaigns.find(
      (item) => String(item.id) === String(campaignId),
    );

    if (!campaign) {
      throw new Error("Campanha não encontrada.");
    }

    const promotions: Promotion[] = [];
    const syncPromotions: Array<{
      resourceId: string;
      pixPriceCents: number;
      startsAt: string;
      endsAt: string | null;
    }> = [];

    for (const promotion of campaign.promotions) {
      const draft =
        Object.prototype.hasOwnProperty.call(
          priceDrafts,
          promotion.resourceId,
        )
          ? priceDrafts[promotion.resourceId]
          : centsToMoney(promotion.pixPriceCents);

      const pixPriceCents =
        serverMoneyToCents(String(draft || ""));

      if (pixPriceCents === null) {
        throw new Error(
          `Informe um preço Pix válido para ${promotion.productTitle}.`,
        );
      }

      const nextPromotion = {
        ...promotion,
        pixPriceCents,
      };

      promotions.push(nextPromotion);

      syncPromotions.push({
        resourceId: promotion.resourceId,
        pixPriceCents,
        startsAt,
        endsAt,
      });
    }

    const nextConfig: PixMaisConfig = {
      ...config,
      campaigns: config.campaigns.map((item) =>
        String(item.id) === String(campaignId)
          ? {
              ...item,
              name,
              startsAt,
              endsAt,
              promotions,
            }
          : item,
      ),
    };

    commit(nextConfig, {
      syncPromotions,
      message: "Campanha salva.",
    });
  }

  function deleteCampaign(campaignId: string) {
    const campaign = config.campaigns.find(
      (item) => String(item.id) === String(campaignId),
    );

    if (!campaign) return;

    const removeResourceIds = campaign.promotions
      .filter(
        (promotion) =>
          Number(promotion.pixPriceCents) > 0,
      )
      .map((promotion) => promotion.resourceId);

    const nextConfig: PixMaisConfig = {
      ...config,
      campaigns: config.campaigns.filter(
        (item) => String(item.id) !== String(campaignId),
      ),
    };

    commit(nextConfig, {
      removeResourceIds,
      message: "Campanha excluída.",
    });
  }

  async function addProductsToCampaign(
    campaignId: string,
  ) {
    const shopify = (window as any).shopify;

    if (!shopify) {
      throw new Error(
        "Não foi possível abrir o seletor de produtos.",
      );
    }

    const targets = await pickPromotionTargets(shopify);

    if (!targets.length) return;

    let nextConfig = cloneConfig(config) as PixMaisConfig;
    const removeResourceIds: string[] = [];

    for (const target of targets) {
      const existing = findResource(
        nextConfig,
        target.resourceId,
      );

      if (
        existing &&
        existing.location !== `campaign:${campaignId}` &&
        Number(existing.item.pixPriceCents) > 0
      ) {
        removeResourceIds.push(target.resourceId);
      }

      const preserved =
        existing?.location === `campaign:${campaignId}`
          ? existing.item
          : {
              ...(existing?.item || target),
              startsAt: null,
              endsAt: null,
            };

      nextConfig = stripResource(
        nextConfig,
        target.resourceId,
      ) as PixMaisConfig;

      nextConfig = {
        ...nextConfig,
        campaigns: nextConfig.campaigns.map(
          (campaign) =>
            String(campaign.id) === String(campaignId)
              ? {
                  ...campaign,
                  promotions: [
                    ...campaign.promotions,
                    normalizePromotion(preserved),
                  ],
                }
              : campaign,
        ),
      };
    }

    commit(nextConfig, {
      removeResourceIds,
      message: "Produtos adicionados à campanha.",
    });
  }

  function removeCampaignProduct(
    campaignId: string,
    resourceId: string,
  ) {
    const nextConfig: PixMaisConfig = {
      ...config,
      campaigns: config.campaigns.map((campaign) =>
        String(campaign.id) === String(campaignId)
          ? {
              ...campaign,
              promotions: campaign.promotions.filter(
                (promotion) =>
                  String(promotion.resourceId) !==
                  String(resourceId),
              ),
            }
          : campaign,
      ),
    };

    commit(nextConfig, {
      removeResourceIds: [resourceId],
      message: "Produto removido da campanha.",
    });
  }

  async function addStandaloneProducts() {
    const shopify = (window as any).shopify;

    if (!shopify) {
      throw new Error(
        "Não foi possível abrir o seletor de produtos.",
      );
    }

    const targets = await pickPromotionTargets(shopify);

    if (!targets.length) return;

    let nextConfig = cloneConfig(config) as PixMaisConfig;
    const removeResourceIds: string[] = [];

    for (const target of targets) {
      const existing = findResource(
        nextConfig,
        target.resourceId,
      );

      if (
        existing &&
        existing.location !== "standalone" &&
        Number(existing.item.pixPriceCents) > 0
      ) {
        removeResourceIds.push(target.resourceId);
      }

      const preserved =
        existing?.location === "standalone"
          ? existing.item
          : target;

      nextConfig = stripResource(
        nextConfig,
        target.resourceId,
      ) as PixMaisConfig;

      nextConfig = {
        ...nextConfig,
        standalonePromotions: [
          ...nextConfig.standalonePromotions,
          normalizePromotion(preserved),
        ],
      };
    }

    commit(nextConfig, {
      removeResourceIds,
      message: "Produtos adicionados às promoções avulsas.",
    });
  }

  function saveStandalone(
    resourceId: string,
    form: {
      pixPrice: string;
      startsAt: string;
      endsAt: string;
    },
  ) {
    const pixPriceCents = moneyToCents(
      String(form.pixPrice || ""),
    );

    if (pixPriceCents === null) {
      throw new Error("Informe um preço Pix válido.");
    }

    const startsAt =
      form.startsAt || todayInTimeZone(data.timeZone);
    const endsAt = form.endsAt || null;

    if (endsAt && endsAt < startsAt) {
      throw new Error(
        "A data final não pode ser menor que a data inicial.",
      );
    }

    const nextConfig: PixMaisConfig = {
      ...config,
      standalonePromotions:
        config.standalonePromotions.map((item) =>
          String(item.resourceId) === String(resourceId)
            ? {
                ...item,
                pixPriceCents,
                startsAt,
                endsAt,
              }
            : item,
        ),
    };

    commit(nextConfig, {
      syncPromotions: [
        {
          resourceId,
          pixPriceCents,
          startsAt,
          endsAt,
        },
      ],
      message: "Promoção salva.",
    });
  }

  function removeStandalone(resourceId: string) {
    const nextConfig: PixMaisConfig = {
      ...config,
      standalonePromotions:
        config.standalonePromotions.filter(
          (item) =>
            String(item.resourceId) !==
            String(resourceId),
        ),
    };

    commit(nextConfig, {
      removeResourceIds: [resourceId],
      message: "Promoção removida.",
    });
  }

  return (
    <s-page heading="Preços por Pagamento">
      {error && (
        <s-section>
          <s-banner tone="critical">{error}</s-banner>
        </s-section>
      )}

      <s-section>
        <s-stack gap="base">
          <s-stack direction="inline" gap="small">
            <s-button
              variant={
                tab === "campanhas"
                  ? "primary"
                  : "secondary"
              }
              onClick={() => setTab("campanhas")}
            >
              Campanhas
            </s-button>

            <s-button
              variant={
                tab === "avulsas"
                  ? "primary"
                  : "secondary"
              }
              onClick={() => setTab("avulsas")}
            >
              Promoções avulsas
            </s-button>
          </s-stack>

          <s-paragraph>
            {tab === "campanhas"
              ? "Use campanhas quando vários produtos compartilham o mesmo período."
              : "Use promoções avulsas quando cada produto precisa de preço ou período próprios."}
          </s-paragraph>
        </s-stack>
      </s-section>

      {tab === "campanhas" ? (
        <CampaignsTab
          config={config}
          timeZone={data.timeZone}
          busy={busy}
          resourceInfo={data.resourceInfo}
          onCreate={createCampaign}
          onUpdate={updateCampaign}
          onDelete={deleteCampaign}
          onAddProducts={addProductsToCampaign}
          onRemoveProduct={removeCampaignProduct}
        />
      ) : (
        <StandaloneTab
          promotions={config.standalonePromotions}
          busy={busy}
          resourceInfo={data.resourceInfo}
          onAddProducts={addStandaloneProducts}
          onSave={saveStandalone}
          onRemove={removeStandalone}
        />
      )}
    </s-page>
  );
}

function CampaignsTab({
  config,
  timeZone,
  busy,
  resourceInfo,
  onCreate,
  onUpdate,
  onDelete,
  onAddProducts,
  onRemoveProduct,
}: {
  config: PixMaisConfig;
  timeZone: string;
  busy: boolean;
  resourceInfo: Record<string, ResourceInfo | null>;
  onCreate: (form: {
    name: string;
    startsAt: string;
    endsAt: string;
  }) => void;
  onUpdate: (
    campaignId: string,
    form: {
      name: string;
      startsAt: string;
      endsAt: string;
    },
    priceDrafts: Record<string, string>,
  ) => void;
  onDelete: (campaignId: string) => void;
  onAddProducts: (campaignId: string) => Promise<void>;
  onRemoveProduct: (
    campaignId: string,
    resourceId: string,
  ) => void;
}) {
  return (
    <>
      <NewCampaignForm
        timeZone={timeZone}
        busy={busy}
        onCreate={onCreate}
      />

      {config.campaigns.length === 0 ? (
        <s-section>
          <s-paragraph>
            Nenhuma campanha cadastrada ainda.
          </s-paragraph>
        </s-section>
      ) : (
        config.campaigns.map((campaign) => (
          <CampaignCard
            key={campaign.id}
            campaign={campaign}
            busy={busy}
            timeZone={timeZone}
            resourceInfo={resourceInfo}
            onUpdate={onUpdate}
            onDelete={onDelete}
            onAddProducts={onAddProducts}
            onRemoveProduct={onRemoveProduct}
          />
        ))
      )}
    </>
  );
}

function NewCampaignForm({
  timeZone,
  busy,
  onCreate,
}: {
  timeZone: string;
  busy: boolean;
  onCreate: (form: {
    name: string;
    startsAt: string;
    endsAt: string;
  }) => void;
}) {
  const [name, setName] = useState("");
  const [startsAt, setStartsAt] = useState("");
  const [endsAt, setEndsAt] = useState("");
  const [error, setError] = useState("");

  function create() {
    setError("");

    try {
      onCreate({
        name,
        startsAt,
        endsAt,
      });

      setName("");
      setStartsAt("");
      setEndsAt("");
    } catch (err) {
      setError(
        messageOf(
          err,
          "Não foi possível criar a campanha.",
        ),
      );
    }
  }

  return (
    <s-section heading="Nova campanha">
      <s-stack gap="base">
        <s-text-field
          label="Nome"
          placeholder="Ex.: Aniversário da Loja"
          value={name}
          disabled={busy}
          onInput={(event) =>
            setName(inputValue(event))
          }
        />

        <s-grid
          gridTemplateColumns="minmax(0,1fr) minmax(0,1fr) auto"
          gap="base"
          alignItems="end"
        >
          <s-date-field
            label="Início"
            value={startsAt}
            disabled={busy}
            onInput={(event) =>
              setStartsAt(inputValue(event))
            }
          />

          <s-date-field
            label="Fim (opcional)"
            value={endsAt}
            disabled={busy}
            onInput={(event) =>
              setEndsAt(inputValue(event))
            }
          />

          <s-button
            variant="primary"
            loading={busy}
            disabled={busy}
            onClick={create}
          >
            Criar campanha
          </s-button>
        </s-grid>

        <s-text tone="subdued">
          Início vazio = hoje (
          {todayInTimeZone(timeZone)}). Fim vazio =
          sem data final.
        </s-text>

        {error && (
          <s-banner tone="critical">{error}</s-banner>
        )}
      </s-stack>
    </s-section>
  );
}

function CampaignCard({
  campaign,
  busy,
  timeZone,
  resourceInfo,
  onUpdate,
  onDelete,
  onAddProducts,
  onRemoveProduct,
}: {
  campaign: Campaign;
  busy: boolean;
  timeZone: string;
  resourceInfo: Record<string, ResourceInfo | null>;
  onUpdate: (
    campaignId: string,
    form: {
      name: string;
      startsAt: string;
      endsAt: string;
    },
    priceDrafts: Record<string, string>,
  ) => void;
  onDelete: (campaignId: string) => void;
  onAddProducts: (campaignId: string) => Promise<void>;
  onRemoveProduct: (
    campaignId: string,
    resourceId: string,
  ) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(
    campaign.name || "",
  );
  const [startsAt, setStartsAt] = useState(
    campaign.startsAt || "",
  );
  const [endsAt, setEndsAt] = useState(
    campaign.endsAt || "",
  );
  const [priceDrafts, setPriceDrafts] = useState<
    Record<string, string>
  >({});
  const [error, setError] = useState("");

  useEffect(() => {
    setName(campaign.name || "");
    setStartsAt(campaign.startsAt || "");
    setEndsAt(campaign.endsAt || "");

    setPriceDrafts(
      Object.fromEntries(
        campaign.promotions.map((promotion) => [
          promotion.resourceId,
          centsToMoney(promotion.pixPriceCents),
        ]),
      ),
    );
  }, [
    campaign.name,
    campaign.startsAt,
    campaign.endsAt,
    campaign.promotions,
  ]);

  function saveCampaign() {
    setError("");

    try {
      onUpdate(
        campaign.id,
        {
          name,
          startsAt,
          endsAt,
        },
        priceDrafts,
      );

      setEditing(false);
    } catch (err) {
      setError(
        messageOf(
          err,
          "Não foi possível salvar a campanha.",
        ),
      );
    }
  }

  async function addProducts() {
    setError("");

    try {
      await onAddProducts(campaign.id);
    } catch (err) {
      setError(
        messageOf(
          err,
          "Não foi possível adicionar os produtos.",
        ),
      );
    }
  }

  const currentStatus = campaignStatus(
    campaign,
    todayInTimeZone(timeZone),
  );

  return (
    <s-section>
      <s-stack gap="base">
        <s-grid
          gridTemplateColumns="minmax(0,1fr) auto"
          gap="base"
          alignItems="start"
        >
          <s-stack gap="small">
            <s-stack
              direction="inline"
              gap="small"
              alignItems="center"
            >
              <s-heading>{campaign.name}</s-heading>
              <s-badge tone={currentStatus.tone as any}>
                {currentStatus.label}
              </s-badge>
            </s-stack>

            <s-text tone="subdued">
              {campaignPeriod(campaign)} ·{" "}
              {campaign.promotions.length} item(ns)
            </s-text>
          </s-stack>

          <s-stack direction="inline" gap="small">
            <s-button
              disabled={busy}
              onClick={addProducts}
            >
              + Produtos / variações
            </s-button>

            <s-button
              variant="tertiary"
              disabled={busy}
              onClick={() => setEditing(!editing)}
            >
              {editing
                ? "Fechar edição"
                : "Editar nome ou datas"}
            </s-button>

            <s-button
              tone="critical"
              variant="tertiary"
              disabled={busy}
              onClick={() =>
                onDelete(campaign.id)
              }
            >
              Excluir campanha
            </s-button>
          </s-stack>
        </s-grid>

        {editing && (
          <s-box
            padding="base"
            borderWidth="small"
            borderColor="base"
            borderRadius="base"
          >
            <s-stack gap="base">
              <s-text-field
                label="Nome"
                value={name}
                disabled={busy}
                onInput={(event) =>
                  setName(inputValue(event))
                }
              />

              <s-grid
                gridTemplateColumns="minmax(0,1fr) minmax(0,1fr)"
                gap="base"
              >
                <s-date-field
                  label="Início"
                  value={startsAt}
                  disabled={busy}
                  onInput={(event) =>
                    setStartsAt(inputValue(event))
                  }
                />

                <s-date-field
                  label="Fim (opcional)"
                  value={endsAt}
                  disabled={busy}
                  onInput={(event) =>
                    setEndsAt(inputValue(event))
                  }
                />
              </s-grid>
            </s-stack>
          </s-box>
        )}

        {campaign.promotions.length === 0 ? (
          <s-text tone="subdued">
            Nenhum produto nesta campanha ainda.
          </s-text>
        ) : (
          <s-stack gap="small">
            {campaign.promotions.map((promotion) => (
              <CampaignProductCard
                key={promotion.resourceId}
                promotion={promotion}
                value={
                  priceDrafts[
                    promotion.resourceId
                  ] || ""
                }
                disabled={busy}
                info={
                  dataHasOwn(
                    resourceInfo,
                    promotion.resourceId,
                  )
                    ? resourceInfo[
                        promotion.resourceId
                      ]
                    : undefined
                }
                onChange={(value) =>
                  setPriceDrafts((current) => ({
                    ...current,
                    [promotion.resourceId]:
                      value,
                  }))
                }
                onRemove={() =>
                  onRemoveProduct(
                    campaign.id,
                    promotion.resourceId,
                  )
                }
              />
            ))}
          </s-stack>
        )}

        {error && (
          <s-banner tone="critical">{error}</s-banner>
        )}

        <s-stack direction="inline" gap="small">
          <s-button
            variant="primary"
            loading={busy}
            disabled={busy}
            onClick={saveCampaign}
          >
            Salvar campanha
          </s-button>

          <s-text tone="subdued">
            Salva nome, datas e todos os preços Pix de
            uma vez.
          </s-text>
        </s-stack>
      </s-stack>
    </s-section>
  );
}

function CampaignProductCard({
  promotion,
  value,
  disabled,
  info,
  onChange,
  onRemove,
}: {
  promotion: Promotion;
  value: string;
  disabled: boolean;
  info: ResourceInfo | null | undefined;
  onChange: (value: string) => void;
  onRemove: () => void;
}) {
  return (
    <s-box
      padding="base"
      borderWidth="small"
      borderColor="base"
      borderRadius="base"
    >
      <s-stack gap="base">
        <s-grid
          gridTemplateColumns="minmax(0,1fr) auto auto"
          gap="base"
          alignItems="center"
        >
          <s-stack gap="small">
            <s-text type="strong">
              {promotion.productTitle}
            </s-text>
            <s-text tone="subdued">
              {targetLabel(promotion)}
            </s-text>
          </s-stack>

          <s-stack gap="small">
            <s-text tone="subdued">
              Preço normal
            </s-text>
            <NormalPrice info={info} />
          </s-stack>

          <s-button
            tone="critical"
            variant="tertiary"
            disabled={disabled}
            onClick={onRemove}
          >
            Remover
          </s-button>
        </s-grid>

        <s-money-field
          label="Preço Pix"
          value={value}
          min={0.01}
          disabled={disabled}
          onInput={(event) =>
            onChange(inputValue(event))
          }
        />
      </s-stack>
    </s-box>
  );
}

function StandaloneTab({
  promotions,
  busy,
  resourceInfo,
  onAddProducts,
  onSave,
  onRemove,
}: {
  promotions: Promotion[];
  busy: boolean;
  resourceInfo: Record<string, ResourceInfo | null>;
  onAddProducts: () => Promise<void>;
  onSave: (
    resourceId: string,
    form: {
      pixPrice: string;
      startsAt: string;
      endsAt: string;
    },
  ) => void;
  onRemove: (resourceId: string) => void;
}) {
  const [error, setError] = useState("");

  async function addProducts() {
    setError("");

    try {
      await onAddProducts();
    } catch (err) {
      setError(
        messageOf(
          err,
          "Não foi possível adicionar os produtos.",
        ),
      );
    }
  }

  return (
    <s-section>
      <s-stack gap="base">
        <s-grid
          gridTemplateColumns="minmax(0,1fr) auto"
          gap="base"
          alignItems="start"
        >
          <s-stack gap="small">
            <s-heading>Promoções avulsas</s-heading>
            <s-paragraph>
              Cada produto ou variação possui seu
              próprio preço Pix e período. Deixe o fim
              vazio para não definir data de término.
            </s-paragraph>
          </s-stack>

          <s-button
            variant="primary"
            loading={busy}
            disabled={busy}
            onClick={addProducts}
          >
            + Produtos / variações
          </s-button>
        </s-grid>

        {error && (
          <s-banner tone="critical">{error}</s-banner>
        )}

        {promotions.length === 0 ? (
          <s-text tone="subdued">
            Nenhuma promoção avulsa cadastrada ainda.
          </s-text>
        ) : (
          <s-stack gap="base">
            {promotions.map((promotion) => (
              <StandaloneCard
                key={promotion.resourceId}
                promotion={promotion}
                busy={busy}
                info={
                  dataHasOwn(
                    resourceInfo,
                    promotion.resourceId,
                  )
                    ? resourceInfo[
                        promotion.resourceId
                      ]
                    : undefined
                }
                onSave={onSave}
                onRemove={onRemove}
              />
            ))}
          </s-stack>
        )}
      </s-stack>
    </s-section>
  );
}

function StandaloneCard({
  promotion,
  busy,
  info,
  onSave,
  onRemove,
}: {
  promotion: Promotion;
  busy: boolean;
  info: ResourceInfo | null | undefined;
  onSave: (
    resourceId: string,
    form: {
      pixPrice: string;
      startsAt: string;
      endsAt: string;
    },
  ) => void;
  onRemove: (resourceId: string) => void;
}) {
  const [pixPrice, setPixPrice] = useState(
    centsToMoney(promotion.pixPriceCents),
  );
  const [startsAt, setStartsAt] = useState(
    promotion.startsAt || "",
  );
  const [endsAt, setEndsAt] = useState(
    promotion.endsAt || "",
  );
  const [error, setError] = useState("");

  useEffect(() => {
    setPixPrice(
      centsToMoney(promotion.pixPriceCents),
    );
    setStartsAt(promotion.startsAt || "");
    setEndsAt(promotion.endsAt || "");
  }, [
    promotion.resourceId,
    promotion.pixPriceCents,
    promotion.startsAt,
    promotion.endsAt,
  ]);

  function save() {
    setError("");

    try {
      onSave(promotion.resourceId, {
        pixPrice,
        startsAt,
        endsAt,
      });
    } catch (err) {
      setError(
        messageOf(
          err,
          "Não foi possível salvar a promoção.",
        ),
      );
    }
  }

  return (
    <s-box
      padding="base"
      borderWidth="small"
      borderColor="base"
      borderRadius="base"
    >
      <s-stack gap="base">
        <s-grid
          gridTemplateColumns="minmax(0,1fr) auto auto"
          gap="base"
          alignItems="center"
        >
          <s-stack gap="small">
            <s-text type="strong">
              {promotion.productTitle}
            </s-text>
            <s-text tone="subdued">
              {targetLabel(promotion)}
            </s-text>
          </s-stack>

          <s-stack gap="small">
            <s-text tone="subdued">
              Preço normal
            </s-text>
            <NormalPrice info={info} />
          </s-stack>

          <s-button
            tone="critical"
            variant="tertiary"
            disabled={busy}
            onClick={() =>
              onRemove(promotion.resourceId)
            }
          >
            Remover
          </s-button>
        </s-grid>

        <s-grid
          gridTemplateColumns="minmax(150px,.8fr) minmax(170px,1fr) minmax(170px,1fr) auto"
          gap="base"
          alignItems="end"
        >
          <s-money-field
            label="Preço Pix"
            value={pixPrice}
            min={0.01}
            disabled={busy}
            onInput={(event) =>
              setPixPrice(inputValue(event))
            }
          />

          <s-date-field
            label="Início"
            value={startsAt}
            disabled={busy}
            onInput={(event) =>
              setStartsAt(inputValue(event))
            }
          />

          <s-date-field
            label="Fim (opcional)"
            value={endsAt}
            disabled={busy}
            onInput={(event) =>
              setEndsAt(inputValue(event))
            }
          />

          <s-button
            variant="primary"
            loading={busy}
            disabled={busy}
            onClick={save}
          >
            Salvar
          </s-button>
        </s-grid>

        {error && (
          <s-banner tone="critical">{error}</s-banner>
        )}
      </s-stack>
    </s-box>
  );
}

function NormalPrice({
  info,
}: {
  info: ResourceInfo | null | undefined;
}) {
  if (info === undefined) {
    return <s-text type="strong">Carregando...</s-text>;
  }

  if (info === null) {
    return <s-text type="strong">Indisponível</s-text>;
  }

  const label =
    info.min !== info.max
      ? `${formatMoney(info.min, info.currency)} – ${formatMoney(info.max, info.currency)}`
      : formatMoney(info.min, info.currency);

  return <s-text type="strong">{label}</s-text>;
}

function dataHasOwn(
  object: Record<string, unknown>,
  key: string,
) {
  return Object.prototype.hasOwnProperty.call(
    object,
    key,
  );
}

function formatMoney(
  amount: number,
  currency: string,
) {
  try {
    return new Intl.NumberFormat("pt-BR", {
      style: "currency",
      currency: currency || "BRL",
    }).format(amount);
  } catch {
    return String(amount);
  }
}
