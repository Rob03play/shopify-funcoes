// @ts-check

/**
 * @typedef {import("../generated/api").CartPaymentMethodsTransformRunInput} CartPaymentMethodsTransformRunInput
 * @typedef {import("../generated/api").CartPaymentMethodsTransformRunResult} CartPaymentMethodsTransformRunResult
 */

const NO_CHANGES = {
  operations: [],
};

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
    return false;
  }

  // Início vazio = promoção já ativa (compatibilidade e regra da V1).
  if (inicio && hoje < inicio) {
    return false;
  }

  if (fim && hoje > fim) {
    return false;
  }

  return true;
}

function linhaTemPromocaoAtiva(line, hoje) {
  const merchandise = line.merchandise;

  if (merchandise.__typename !== "ProductVariant") {
    return false;
  }

  const promocaoVariante = promocaoAtiva(
    hoje,
    merchandise.variantPixPrice,
    merchandise.variantStartsAt,
    merchandise.variantEndsAt,
  );

  if (promocaoVariante) {
    return true;
  }

  return promocaoAtiva(
    hoje,
    merchandise.product.productPixPrice,
    merchandise.product.productStartsAt,
    merchandise.product.productEndsAt,
  );
}

/**
 * @param {CartPaymentMethodsTransformRunInput} input
 * @returns {CartPaymentMethodsTransformRunResult}
 */
export function cartPaymentMethodsTransformRun(input) {
  const modo = input.cart.pixPromoMode?.value;

  if (modo !== "pix" && modo !== "normal") {
    return NO_CHANGES;
  }

  const hoje = String(input.shop.localTime.date);

  const temProdutoPromocional = input.cart.lines.some((line) =>
    linhaTemPromocaoAtiva(line, hoje),
  );

  if (!temProdutoPromocional) {
    return NO_CHANGES;
  }

  const configuracao = input.paymentCustomization?.metafield?.jsonValue;
  const termosPix = configuracao?.pixMethodNameContains;

  if (!Array.isArray(termosPix) || termosPix.length === 0) {
    return NO_CHANGES;
  }

  const termosNormalizados = termosPix
    .filter((termo) => typeof termo === "string")
    .map((termo) => termo.trim().toLowerCase())
    .filter(Boolean);

  if (termosNormalizados.length === 0) {
    return NO_CHANGES;
  }

  const metodosPix = input.paymentMethods.filter((metodo) => {
    const nome = metodo.name.toLowerCase();

    return termosNormalizados.some((termo) => nome.includes(termo));
  });

  // Nunca escondemos todos os meios de pagamento se nenhum Pix foi encontrado.
  if (metodosPix.length === 0) {
    return NO_CHANGES;
  }

  const idsPix = new Set(metodosPix.map((metodo) => metodo.id));
  const operations = [];

  for (const metodo of input.paymentMethods) {
    const ehPix = idsPix.has(metodo.id);

    if (modo === "pix" && !ehPix) {
      operations.push({
        paymentMethodHide: {
          paymentMethodId: metodo.id,
        },
      });
    }

    if (modo === "normal" && ehPix) {
      operations.push({
        paymentMethodHide: {
          paymentMethodId: metodo.id,
        },
      });
    }
  }

  return {
    operations,
  };
}
