export function cloneConfig(config: any) {
  return {
    version: 1,
    campaigns: config.campaigns.map((campaign: any) => ({
      ...campaign,
      promotions: [...campaign.promotions],
    })),
    standalonePromotions: [...config.standalonePromotions],
  };
}

export function findResource(config: any, resourceId: string) {
  const id = String(resourceId);

  const standalone = config.standalonePromotions.find(
    (item: any) => String(item.resourceId) === id,
  );

  if (standalone) {
    return {
      location: "standalone",
      item: standalone,
    };
  }

  for (const campaign of config.campaigns) {
    const item = campaign.promotions.find(
      (promotion: any) =>
        String(promotion.resourceId) === id,
    );

    if (item) {
      return {
        location: `campaign:${campaign.id}`,
        item,
      };
    }
  }

  return null;
}

export function stripResource(config: any, resourceId: string) {
  const id = String(resourceId);

  return {
    ...config,

    standalonePromotions:
      config.standalonePromotions.filter(
        (item: any) =>
          String(item.resourceId) !== id,
      ),

    campaigns: config.campaigns.map(
      (campaign: any) => ({
        ...campaign,

        promotions: campaign.promotions.filter(
          (item: any) =>
            String(item.resourceId) !== id,
        ),
      }),
    ),
  };
}

export function targetLabel(promotion: any) {
  return promotion.targetType === "VARIANT"
    ? `Variação: ${promotion.variantTitle || "Variação"}`
    : "Produto inteiro";
}

export function campaignStatus(
  campaign: any,
  today: string,
) {
  if (
    campaign.startsAt &&
    today < campaign.startsAt
  ) {
    return {
      label: "Agendada",
      tone: "info",
    };
  }

  if (
    campaign.endsAt &&
    today > campaign.endsAt
  ) {
    return {
      label: "Encerrada",
      tone: "neutral",
    };
  }

  return {
    label: "Ativa",
    tone: "success",
  };
}

export function campaignPeriod(campaign: any) {
  const start = campaign.startsAt || "Hoje";
  const end =
    campaign.endsAt || "Sem data final";

  return `${formatDate(start)} → ${formatDate(end)}`;
}

export function todayInTimeZone(timeZone: string) {
  const parts = new Intl.DateTimeFormat(
    "en-CA",
    {
      timeZone: timeZone || "UTC",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    },
  ).formatToParts(new Date());

  const map = Object.fromEntries(
    parts.map((part) => [
      part.type,
      part.value,
    ]),
  );

  return `${map.year}-${map.month}-${map.day}`;
}

export function moneyToCents(value: string) {
  if (typeof value !== "string") {
    return null;
  }

  let text = value
    .trim()
    .replace(/\s/g, "");

  if (!text) {
    return null;
  }

  text = text.replace(/[^\d,.-]/g, "");

  if (text.includes(",")) {
    text = text
      .replace(/\./g, "")
      .replace(",", ".");
  }

  const number = Number(text);

  if (
    !Number.isFinite(number) ||
    number <= 0
  ) {
    return null;
  }

  return Math.round(number * 100);
}

export function centsToMoney(value: any) {
  if (
    value === null ||
    value === undefined
  ) {
    return "";
  }

  return (Number(value) / 100).toFixed(2);
}

export function inputValue(event: any) {
  const target = event?.target;

  return target &&
    "value" in target
    ? String(target.value)
    : "";
}

export function messageOf(
  error: unknown,
  fallback: string,
) {
  return error instanceof Error &&
    error.message
    ? error.message
    : fallback;
}

export function formatDate(value: string) {
  if (
    !value ||
    value === "Hoje" ||
    value === "Sem data final"
  ) {
    return value;
  }

  const [year, month, day] =
    String(value)
      .slice(0, 10)
      .split("-");

  if (!year || !month || !day) {
    return value;
  }

  return `${day}/${month}/${year}`;
}

function resourcePickerToTargets(
  result: any[],
) {
  const targets: any[] = [];

  for (const product of result) {
    const variants =
      Array.isArray(product.variants)
        ? product.variants
        : [];

    const totalVariants =
      typeof product.totalVariants ===
      "number"
        ? product.totalVariants
        : variants.length;

    const wholeProduct =
      product.hasOnlyDefaultVariant === true ||
      variants.length === 0 ||
      (
        totalVariants > 0 &&
        variants.length >= totalVariants
      );

    if (wholeProduct) {
      targets.push({
        resourceId: product.id,
        targetType: "PRODUCT",
        parentProductId: null,
        productTitle:
          product.title || "Produto",
        variantTitle: null,
        pixPriceCents: null,
        startsAt: null,
        endsAt: null,
      });

      continue;
    }

    for (const variant of variants) {
      targets.push({
        resourceId: variant.id,
        targetType: "VARIANT",
        parentProductId: product.id,
        productTitle:
          product.title || "Produto",
        variantTitle:
          variant.title ||
          variant.displayName ||
          "Variação",
        pixPriceCents: null,
        startsAt: null,
        endsAt: null,
      });
    }
  }

  return targets;
}

export async function pickPromotionTargets(
  shopify: any,
) {
  const result =
    await shopify.resourcePicker({
      type: "product",
      action: "add",
      multiple: true,

      filter: {
        variants: true,
        draft: false,
        archived: false,
      },
    });

  if (!result?.length) {
    return [];
  }

  return resourcePickerToTargets(result);
}