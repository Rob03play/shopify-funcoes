(async function () {
  const ROOT = window.Shopify?.routes?.root || '/';

  function normalize(text) {
    return String(text || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
  }

  function getCondition(title) {
    const t = normalize(title);

    if (t.includes('pix')) {
      return 'pix';
    }

    if (
      t.includes('cartao') ||
      t.includes('credito') ||
      t.includes('debito')
    ) {
      return 'cartao';
    }

    return null;
  }

  async function getCart() {
    const response = await fetch(`${ROOT}cart.js`, {
      credentials: 'same-origin',
    });

    if (!response.ok) {
      throw new Error('Não foi possível carregar o carrinho.');
    }

    return response.json();
  }

  async function getProduct(handle) {
    const response = await fetch(`${ROOT}products/${handle}.js`, {
      credentials: 'same-origin',
    });

    if (!response.ok) {
      throw new Error(`Não foi possível carregar o produto ${handle}.`);
    }

    return response.json();
  }

  function findVariant(product, condition) {
    if (!product?.variants) {
      return null;
    }

    return product.variants.find((variant) => {
      const title = normalize(variant.title);

      if (condition === 'pix') {
        return title.includes('pix');
      }

      if (condition === 'cartao') {
        return (
          title.includes('cartao') ||
          title.includes('credito') ||
          title.includes('debito')
        );
      }

      return false;
    });
  }

  async function addVariant(variantId, quantity, properties = {}) {
    const response = await fetch(`${ROOT}cart/add.js`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      credentials: 'same-origin',
      body: JSON.stringify({
        items: [
          {
            id: variantId,
            quantity,
            properties,
          },
        ],
      }),
    });

    if (!response.ok) {
      const data = await response.json().catch(() => null);

      throw new Error(
        data?.description ||
          data?.message ||
          'Não foi possível adicionar a variante correta.'
      );
    }

    return response.json();
  }

  async function removeLine(lineKey) {
    const response = await fetch(`${ROOT}cart/change.js`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      credentials: 'same-origin',
      body: JSON.stringify({
        id: lineKey,
        quantity: 0,
      }),
    });

    if (!response.ok) {
      const data = await response.json().catch(() => null);

      throw new Error(
        data?.description ||
          data?.message ||
          'Não foi possível remover a variante antiga.'
      );
    }

    return response.json();
  }

  function hasMixedConditions(cart) {
    let hasPix = false;
    let hasCard = false;

    for (const item of cart.items || []) {
      const condition = getCondition(item.variant_title);

      if (condition === 'pix') {
        hasPix = true;
      }

      if (condition === 'cartao') {
        hasCard = true;
      }
    }

    return hasPix && hasCard;
  }

  function setButtonsLoading(activeButton) {
    document
      .querySelectorAll('[data-promo-payment-action]')
      .forEach((button) => {
        button.disabled = true;

        if (button === activeButton) {
          button.dataset.originalText = button.textContent;
          button.textContent = 'Ajustando...';
        }
      });
  }

  async function adjustAll(condition, activeButton) {
    setButtonsLoading(activeButton);

    try {
      let cart = await getCart();

      /*
       * Trabalhamos com uma cópia das linhas originais.
       * Cada linha incorreta será:
       * 1. convertida para a variante correta via /cart/add.js
       * 2. removida pela key original via /cart/change.js
       */
      const itemsToChange = cart.items.filter((item) => {
        const currentCondition = getCondition(item.variant_title);

        return (
          currentCondition &&
          currentCondition !== condition
        );
      });

      for (const item of itemsToChange) {
        const product = await getProduct(item.handle);

        const targetVariant = findVariant(product, condition);

        if (!targetVariant) {
          throw new Error(
            `O produto "${item.product_title}" não possui uma variante compatível com ${
              condition === 'pix' ? 'Pix' : 'Cartão'
            }.`
          );
        }

        /*
         * Adiciona primeiro a variante correta.
         * Assim não perdemos o item se houver algum erro na inclusão.
         */
        await addVariant(
          targetVariant.id,
          item.quantity,
          item.properties || {}
        );

        /*
         * Depois remove exatamente a linha antiga usando a key.
         */
        await removeLine(item.key);

        /*
         * Atualiza o carrinho entre as operações.
         */
        cart = await getCart();
      }

      const finalCart = await getCart();

      if (hasMixedConditions(finalCart)) {
        throw new Error(
          'Ainda existem produtos com condições diferentes no carrinho.'
        );
      }

      window.location.reload();
    } catch (error) {
      console.error('Erro ao ajustar condição da promoção:', error);

      alert(
        error?.message ||
          'Não foi possível ajustar os produtos. Atualize a página e tente novamente.'
      );

      window.location.reload();
    }
  }

  function createModal() {
    if (document.querySelector('[data-promo-payment-modal]')) {
      return;
    }

    const overlay = document.createElement('div');

    overlay.setAttribute('data-promo-payment-modal', 'true');

    overlay.innerHTML = `
      <div style="
        position:fixed;
        inset:0;
        background:rgba(0,0,0,.55);
        z-index:999999;
        display:flex;
        align-items:center;
        justify-content:center;
        padding:20px;
      ">
        <div style="
          background:#fff;
          max-width:520px;
          width:100%;
          border-radius:16px;
          padding:26px;
          box-shadow:0 20px 60px rgba(0,0,0,.25);
        ">
          <h2 style="margin:0 0 12px;">
            Ajuste a condição da promoção
          </h2>

          <p style="margin:0 0 12px; line-height:1.5;">
            Você adicionou produtos promocionais com condições de pagamento diferentes.
          </p>

          <p style="margin:0 0 20px; line-height:1.5;">
            Para continuar, escolha uma única condição para todos os itens promocionais.
            Os preços serão atualizados automaticamente.
          </p>

          <div style="
            display:flex;
            flex-direction:column;
            gap:10px;
          ">
            <button
              type="button"
              data-promo-payment-action="pix"
              style="
                padding:13px 18px;
                border-radius:10px;
                border:0;
                cursor:pointer;
                font-weight:700;
              "
            >
              Ajustar tudo para Pix
            </button>

            <button
              type="button"
              data-promo-payment-action="cartao"
              style="
                padding:13px 18px;
                border-radius:10px;
                border:1px solid #ccc;
                cursor:pointer;
                font-weight:700;
                background:#fff;
              "
            >
              Ajustar tudo para Cartão
            </button>
          </div>

          <p style="
            margin:16px 0 0;
            font-size:13px;
            opacity:.7;
          ">
            Exemplo: ao escolher Cartão, produtos Pix serão substituídos pela variante Cartão correspondente.
          </p>
        </div>
      </div>
    `;

    document.body.appendChild(overlay);

    const pixButton = overlay.querySelector(
      '[data-promo-payment-action="pix"]'
    );

    const cardButton = overlay.querySelector(
      '[data-promo-payment-action="cartao"]'
    );

    pixButton?.addEventListener('click', () => {
      adjustAll('pix', pixButton);
    });

    cardButton?.addEventListener('click', () => {
      adjustAll('cartao', cardButton);
    });
  }

  async function checkCart() {
    try {
      const cart = await getCart();

      if (hasMixedConditions(cart)) {
        createModal();
      }
    } catch (error) {
      console.error('Erro ao verificar carrinho:', error);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', checkCart);
  } else {
    checkCart();
  }
})();