// @ts-check

import {
  DiscountClass,
  ProductDiscountSelectionStrategy,
} from "../generated/api";

/**
 * @typedef {import("../generated/api").CartInput} CartInput
 * @typedef {import("../generated/api").CartLinesDiscountsGenerateRunResult} CartLinesDiscountsGenerateRunResult
 */

function diaDoMetafield(metafield) {
  const valor = metafield?.value;

  if (!valor || typeof valor !== "string") {
    return null;
  }

  return valor.slice(0, 10);
}

function promocaoAtiva(hoje, precoMetafield, inicioMetafield, fimMetafield) {
  const precoCents = Number(precoMetafield?.value);
  const inicio = diaDoMetafield(inicioMetafield);
  const fim = diaDoMetafield(fimMetafield);

  if (!Number.isInteger(precoCents) || precoCents <= 0) {
    return null;
  }

  // Início vazio = promoção já ativa (compatibilidade e regra da V1).
  if (inicio && hoje < inicio) {
    return null;
  }

  // Fim vazio = tempo indeterminado.
  if (fim && hoje > fim) {
    return null;
  }

  return precoCents;
}

function precoPixAplicavel(line, hoje) {
  const merchandise = line.merchandise;

  if (merchandise.__typename !== "ProductVariant") {
    return null;
  }

  // 1) Primeiro tenta a promoção específica da variação.
  const precoVariante = promocaoAtiva(
    hoje,
    merchandise.variantPixPrice,
    merchandise.variantStartsAt,
    merchandise.variantEndsAt,
  );

  if (precoVariante !== null) {
    return precoVariante;
  }

  // 2) Se não houver promoção ativa na variação,
  // usa a promoção do produto pai, se estiver ativa.
  return promocaoAtiva(
    hoje,
    merchandise.product.productPixPrice,
    merchandise.product.productStartsAt,
    merchandise.product.productEndsAt,
  );
}

/**
 * @param {CartInput} input
 * @returns {CartLinesDiscountsGenerateRunResult}
 */
export function cartLinesDiscountsGenerateRun(input) {
  const modoPagamento = input.cart.pixPromoMode?.value;

  if (modoPagamento !== "pix") {
    return { operations: [] };
  }

  const permiteDescontoProduto = input.discount.discountClasses.includes(
    DiscountClass.Product,
  );

  if (!permiteDescontoProduto) {
    return { operations: [] };
  }

  const hoje = String(input.shop.localTime.date);
  const candidates = [];

  for (const line of input.cart.lines) {
    const pixPriceCents = precoPixAplicavel(line, hoje);

    if (pixPriceCents === null) {
      continue;
    }

    const precoNormal = Number(line.cost.amountPerQuantity.amount);
    const precoPix = pixPriceCents / 100;

    if (
      !Number.isFinite(precoNormal) ||
      precoNormal <= 0 ||
      precoPix >= precoNormal
    ) {
      continue;
    }

    const valorDesconto = precoNormal - precoPix;

    candidates.push({
      targets: [
        {
          cartLine: {
            id: line.id,
          },
        },
      ],
      value: {
        fixedAmount: {
          amount: valorDesconto.toFixed(2),
          appliesToEachItem: true,
        },
      },
      message: "Preço especial no Pix",
    });
  }

  if (candidates.length === 0) {
    return { operations: [] };
  }

  return {
    operations: [
      {
        productDiscountsAdd: {
          candidates,
          selectionStrategy: ProductDiscountSelectionStrategy.All,
        },
      },
    ],
  };
}
