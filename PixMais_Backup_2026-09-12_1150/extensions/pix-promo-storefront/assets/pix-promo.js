console.log("[Preços por Pagamento] Extensão Pix carregada.");
document.documentElement.setAttribute("data-pix-promo-app", "active");
const PIX_ROOT = window.Shopify?.routes?.root || "/";
let contextoCheckout = { tipo: "cart" };
let timerBuyNow;
let produtoAtualCache;
async function jsonFetch(url, options = {}) {
  const resposta = await fetch(url, {
    cache: "no-store",
    ...options,
    headers: {
      Accept: "application/json",
      ...(options.headers || {}),
    },
  });
  if (!resposta.ok) {
    throw new Error(`${url} respondeu ${resposta.status}`);
  }
  return resposta.json();
}
async function buscarCarrinho() {
  return jsonFetch(`${PIX_ROOT}cart.js`);
}
function pixId(v){
  const s=String(v||"");
  return s.includes("/")?s.slice(s.lastIndexOf("/")+1):s;
}

function pixDia(v){
  return v?String(v).slice(0,10):"";
}

async function buscarPromocoes(productIds=[],variantIds=[]){
  const ps=new Set(productIds.map(pixId).filter(Boolean));
  const vs=new Set(variantIds.map(pixId).filter(Boolean));

  if(!ps.size&&!vs.size)return[];

  const hoje=window.PixMaisShopDate||new Date().toISOString().slice(0,10);
  const cfg=window.PixMaisConfig||{};
  const lista=[];

  const add=(p,g={})=>{
    if(!p||Number(p.pixPriceCents)<=0)return;

    const ini=pixDia(p.startsAt||g.startsAt);
    const fim=pixDia(p.endsAt||g.endsAt);

    if((ini&&hoje<ini)||(fim&&hoje>fim))return;

    const t=p.targetType==="VARIANT"?"VARIANT":"PRODUCT";
    const r=pixId(p.resourceId);
    const pid=t==="VARIANT"?pixId(p.parentProductId):r;
    const vid=t==="VARIANT"?r:"";

    if((pid&&ps.has(pid))||(vid&&vs.has(vid))){
      lista.push({
        ...p,
        targetType:t,
        resourceId:r,
        productId:pid,
        variantId:vid
      });
    }
  };

  (cfg.standalonePromotions||[]).forEach(p=>add(p));
  (cfg.campaigns||[]).forEach(g=>(g.promotions||[]).forEach(p=>add(p,g)));

  return lista;
}
function promocaoAplicavel(promocoes, productId, variantId) {
  const pid = String(productId || "");
  const vid = String(variantId || "");
  return (
    promocoes.find(
      (p) =>
        p.targetType === "VARIANT" &&
        String(p.variantId || p.resourceId) === vid,
    ) ||
    promocoes.find(
      (p) =>
        p.targetType === "PRODUCT" &&
        String(p.productId || p.resourceId) === pid,
    ) ||
    null
  );
}
async function verificarCarrinhoPix() {
  try {
    const carrinho = await buscarCarrinho();
    const productIds = carrinho.items.map((item) => item.product_id);
    const variantIds = carrinho.items.map((item) => item.variant_id);
    const promocoes = await buscarPromocoes(productIds, variantIds);
    const promotionalItems = carrinho.items
      .map((item) => ({
        item,
        promotion: promocaoAplicavel(
          promocoes,
          item.product_id,
          item.variant_id,
        ),
      }))
      .filter((linha) => linha.promotion);
    window.PixPromo = {
      cart: carrinho,
      promotions: promocoes,
      promotionalItems,
      hasPromotion: promotionalItems.length > 0,
      refresh: verificarCarrinhoPix,
    };
    if (promotionalItems.length) {
      document.documentElement.setAttribute("data-pix-promo-cart", "true");
    } else {
      document.documentElement.removeAttribute("data-pix-promo-cart");
    }
    console.log("[Preços por Pagamento] Estado do carrinho:", window.PixPromo);
    return window.PixPromo;
  } catch (erro) {
    console.error("[Preços por Pagamento] Erro ao verificar carrinho:", erro);
    return null;
  }
}
async function definirModoPagamento(modo) {
  return jsonFetch(`${PIX_ROOT}cart/update.js`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ attributes: { pix_promo_mode: modo } }),
  });
}
async function continuarCheckout(modo) {
  if (contextoCheckout.tipo === "buy-now") {
    const params = new URLSearchParams();
    params.set("attributes[pix_promo_mode]", modo);
    window.location.href = `${PIX_ROOT}cart/${contextoCheckout.variantId}:${contextoCheckout.quantity}?${params}`;
    return;
  }
  await definirModoPagamento(modo);
  window.location.href = `${PIX_ROOT}checkout`;
}
function removerModal() {
  document.getElementById("pix-promo-modal")?.remove();
}
function criarModal() {
  if (document.getElementById("pix-promo-modal")) return;
  const overlay = document.createElement("div");
  overlay.id = "pix-promo-modal";
  overlay.innerHTML = `
    <div class="pix-promo-modal-box">
      <button type="button" class="pix-promo-fechar" aria-label="Fechar">×</button>
      <h2>Escolha como pagar</h2>
      <p>Alguns produtos do seu carrinho têm preço especial no Pix. No cartão, esses produtos voltam ao valor normal.</p>
      <div class="pix-promo-acoes">
        <button type="button" class="pix-promo-pix">Continuar com Pix</button>
        <button type="button" class="pix-promo-normal">Continuar com cartão</button>
      </div>
    </div>`;
  document.body.appendChild(overlay);
  overlay.querySelector(".pix-promo-fechar")?.addEventListener("click", removerModal);
  overlay.querySelector(".pix-promo-pix")?.addEventListener("click", () => continuarCheckout("pix"));
  overlay.querySelector(".pix-promo-normal")?.addEventListener("click", () => continuarCheckout("normal"));
}
function ehCheckout(elemento) {
  if (!(elemento instanceof Element)) return null;
  return elemento.closest(
    'button[name="checkout"],input[name="checkout"],button[id*="checkout" i],a[href="/checkout"],a[href$="/checkout"],a[href*="/checkout?"]',
  );
}
async function interceptarCheckout(evento) {
  const botao = ehCheckout(evento.target);
  if (!botao) return;
  evento.preventDefault();
  evento.stopPropagation();
  evento.stopImmediatePropagation();
  const estado = await verificarCarrinhoPix();
  if (!estado?.hasPromotion) {
    window.location.href = `${PIX_ROOT}checkout`;
    return;
  }
  contextoCheckout = { tipo: "cart" };
  criarModal();
}
document.addEventListener("click", interceptarCheckout, true);
function controleVariante(form) {
  return (
    form.querySelector('input[name="id"]:checked') ||
    form.querySelector('select[name="id"]') ||
    form.querySelector('input[name="id"]:not([type="radio"])')
  );
}
function handleProdutoAtual() {
  const match = window.location.pathname.match(/\/products\/([^/?]+)/);
  return match ? decodeURIComponent(match[1]) : null;
}
async function resolverProdutoAtual() {
  if (produtoAtualCache) return produtoAtualCache;
  const metaId = window.meta?.product?.id;
  if (metaId) {
    produtoAtualCache = { id: String(metaId) };
    return produtoAtualCache;
  }
  const handle = handleProdutoAtual();
  if (!handle) return null;
  try {
    produtoAtualCache = await jsonFetch(`${PIX_ROOT}products/${handle}.js`);
    return produtoAtualCache;
  } catch (erro) {
    console.error("[Preços por Pagamento] Não foi possível resolver o produto atual:", erro);
    return null;
  }
}
async function dadosFormularioProduto(form) {
  const produtoAtual = await resolverProdutoAtual();
  const productId =
    form.querySelector('input[name="product-id"]')?.value ||
    produtoAtual?.id ||
    "";
  const variantId = controleVariante(form)?.value || "";
  let quantity = Number(form.querySelector('[name="quantity"]')?.value || 1);
  if (!Number.isInteger(quantity) || quantity < 1) quantity = 1;
  return {
    productId: String(productId),
    variantId: String(variantId),
    quantity,
  };
}
function removerBuyNowCustom(container) {
  container.style.display = "";
  container.parentElement?.querySelector(":scope > .pix-promo-buy-now")?.remove();
}
async function atualizarBuyNow(container) {
  const form = container.closest('form[action*="/cart/add"]');
  if (!form) return;
  const atual = await dadosFormularioProduto(form);
  if (!atual.productId || !atual.variantId) return;
  try {
    const promocoes = await buscarPromocoes([atual.productId], [atual.variantId]);
    const promocao = promocaoAplicavel(promocoes, atual.productId, atual.variantId);
    if (!promocao) {
      removerBuyNowCustom(container);
      return;
    }
    const botaoOriginal =
      container.querySelector("button") ||
      container.querySelector('[role="button"]');

    const estiloOriginal = botaoOriginal
      ? window.getComputedStyle(botaoOriginal)
      : null;

    container.style.display = "none";

    let botao = container.parentElement?.querySelector(":scope > .pix-promo-buy-now");
    if (!botao) {
      botao = document.createElement("button");
      botao.type = "button";
      botao.className = "pix-promo-buy-now";
      botao.textContent =
        botaoOriginal?.textContent?.trim() ||
        "Comprar agora";

      if (estiloOriginal) {
        botao.style.backgroundColor = estiloOriginal.backgroundColor;
        botao.style.color = estiloOriginal.color;
        botao.style.border = estiloOriginal.border;
        botao.style.borderRadius = estiloOriginal.borderRadius;
        botao.style.fontFamily = estiloOriginal.fontFamily;
        botao.style.fontSize = estiloOriginal.fontSize;
        botao.style.fontWeight = estiloOriginal.fontWeight;
        botao.style.letterSpacing = estiloOriginal.letterSpacing;
        botao.style.textTransform = estiloOriginal.textTransform;
        botao.style.minHeight =
          estiloOriginal.minHeight !== "0px"
            ? estiloOriginal.minHeight
            : estiloOriginal.height;
      }
      container.insertAdjacentElement("afterend", botao);
      botao.addEventListener("click", async () => {
        const dados = await dadosFormularioProduto(form);
        const lista = await buscarPromocoes([dados.productId], [dados.variantId]);
        const ativa = promocaoAplicavel(lista, dados.productId, dados.variantId);
        if (!ativa) {
          removerBuyNowCustom(container);
          return;
        }
        contextoCheckout = {
          tipo: "buy-now",
          variantId: dados.variantId,
          quantity: dados.quantity,
        };
        criarModal();
      });
    }
    if (form.dataset.pixPromoListener !== "true") {
      form.dataset.pixPromoListener = "true";
      form.addEventListener("change", () => {
        clearTimeout(timerBuyNow);
        timerBuyNow = setTimeout(() => atualizarBuyNow(container), 120);
      });
    }
  } catch (erro) {
    console.error("[Preços por Pagamento] Erro no Buy it now:", erro);
  }
}
function prepararBuyNow() {
  document
    .querySelectorAll(".shopify-payment-button")
    .forEach((container) => atualizarBuyNow(container));
}
let timerObserver;
new MutationObserver(() => {
  clearTimeout(timerObserver);
  timerObserver = setTimeout(prepararBuyNow, 150);
}).observe(document.documentElement, { childList: true, subtree: true });
verificarCarrinhoPix();
prepararBuyNow();


