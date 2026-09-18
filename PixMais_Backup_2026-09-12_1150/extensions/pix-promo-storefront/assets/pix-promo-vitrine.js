(()=>{
  const ROOT=window.Shopify?.routes?.root||"/";
  const cache=new Map();
  let timer;

  async function j(url){
    const r=await fetch(url,{cache:"no-store",headers:{Accept:"application/json"}});
    if(!r.ok)throw new Error(`${url} respondeu ${r.status}`);
    return r.json();
  }

  async function produto(handle){
    if(cache.has(handle))return cache.get(handle);
    const p=j(`${ROOT}products/${handle}.js`).catch(()=>null);
    cache.set(handle,p);
    return p;
  }

  function idn(v){const s=String(v||"");return s.includes("/")?s.slice(s.lastIndexOf("/")+1):s;}
  function dia(v){return v?String(v).slice(0,10):"";}

  function promocoes(productIds=[],variantIds=[]){
    const ps=new Set(productIds.map(idn).filter(Boolean));
    const vs=new Set(variantIds.map(idn).filter(Boolean));

    if(!ps.size&&!vs.size)return[];

    const hoje=window.PixMaisShopDate||new Date().toISOString().slice(0,10);
    const cfg=window.PixMaisConfig||{};
    const out=[];

    const add=(x,p={})=>{
      if(!x||Number(x.pixPriceCents)<=0)return;

      const ini=dia(x.startsAt||p.startsAt);
      const fim=dia(x.endsAt||p.endsAt);

      if((ini&&hoje<ini)||(fim&&hoje>fim))return;

      const tipo=x.targetType==="VARIANT"?"VARIANT":"PRODUCT";
      const rid=idn(x.resourceId);
      const pid=tipo==="VARIANT"?idn(x.parentProductId):rid;
      const vid=tipo==="VARIANT"?rid:"";

      if((pid&&ps.has(pid))||(vid&&vs.has(vid))){
        out.push({
          ...x,
          targetType:tipo,
          resourceId:rid,
          productId:pid,
          variantId:vid
        });
      }
    };

    (cfg.standalonePromotions||[]).forEach(x=>add(x));
    (cfg.campaigns||[]).forEach(g=>(g.promotions||[]).forEach(x=>add(x,g)));

    return out;
  }

  function ativa(lista,productId,variantId){
    const p=String(productId||""),v=String(variantId||"");
    return lista.find(x=>x.targetType==="VARIANT"&&String(x.variantId||x.resourceId)===v)||
      lista.find(x=>x.targetType==="PRODUCT"&&String(x.productId||x.resourceId)===p)||null;
  }

  function moeda(cents){
    const c=window.Shopify?.currency?.active||"BRL";
    return new Intl.NumberFormat("pt-BR",{style:"currency",currency:c}).format(Number(cents||0)/100);
  }

  function texto(p){return `Pague apenas ${moeda(p.pixPriceCents)} no Pix`;}

  function css(){
    if(document.getElementById("pix-promo-vitrine-css"))return;
    const s=document.createElement("style");
    s.id="pix-promo-vitrine-css";
    s.textContent=".pix-promo-price-note{display:block;margin-top:.45rem;font-weight:700;line-height:1.25}.pix-promo-card-note{display:block;margin-top:.35rem;font-size:.95em;font-weight:700;line-height:1.25}";
    document.head.appendChild(s);
  }

  function handleAtual(){
    const m=location.pathname.match(/\/products\/([^/?]+)/);
    return m?decodeURIComponent(m[1]):null;
  }

  function handleLink(a){
    try{const m=new URL(a.href,location.origin).pathname.match(/\/products\/([^/?]+)/);return m?decodeURIComponent(m[1]):null;}
    catch{return null;}
  }

  function varianteForm(form){
    return form?.querySelector('input[name="id"]:checked')?.value||
      form?.querySelector('select[name="id"]')?.value||
      form?.querySelector('input[name="id"]:not([type="radio"])')?.value||"";
  }

  function visivel(el){
    if(!(el instanceof HTMLElement))return false;
    const r=el.getBoundingClientRect(),s=getComputedStyle(el);
    return r.width>0&&r.height>0&&s.display!=="none"&&s.visibility!=="hidden"&&Number(s.opacity)!==0;
  }

  function digitos(v){return String(v||"").replace(/\D/g,"");}

  function variante(p,vid){
    return p?.variants?.find(v=>String(v.id)===String(vid))||p?.variants?.[0]||null;
  }

  function esperado(p,vid){
    const v=variante(p,vid),n=Number(v?.price);
    return Number.isFinite(n)?String(Math.round(n)):"";
  }

  function escopoProduto(form){
    if(!form)return document.querySelector("main")||document.body;
    let e=form;
    for(let i=0;i<7&&e?.parentElement;i++,e=e.parentElement){
      const p=e.parentElement;
      if(p.matches("section,.shopify-section,main")&&p.querySelector('form[action*="/cart/add"]'))return p;
    }
    return form.closest("main")||document.querySelector("main")||document.body;
  }

  function score(el,valor,ref){
    if(!visivel(el))return-1;
    const t=(el.innerText||el.textContent||"").trim();
    if(!t||t.length>180||!digitos(t).includes(valor))return-1;
    let s=0;
    const marca=`${el.id||""} ${typeof el.className==="string"?el.className:""} ${[...el.attributes].map(a=>a.name).join(" ")}`;
    if(/price|pre[cÃƒÂ§]o|money|amount|cost/i.test(marca))s+=8;
    if(el.children.length<=5)s+=4;
    if(t.length<80)s+=3;
    if(["SPAN","S","DEL","INS","P","DIV"].includes(el.tagName))s+=2;
    if(ref){
      const a=el.getBoundingClientRect(),b=ref.getBoundingClientRect();
      if(a.bottom<=b.top+40)s+=3;
      s-=Math.min(Math.abs(a.top-b.top)/500,3);
    }
    if(el.closest("dialog,[role=dialog],[aria-hidden=true]"))s-=20;
    return s;
  }

  function alvoPreco(scope,valor,ref){
    if(!scope||!valor)return null;
    const seletores='[data-product-price],[data-price],[itemprop="price"],[class*="price" i],[id*="price" i],[class*="money" i],[class*="amount" i]';
    let candidatos=[...scope.querySelectorAll(seletores)];
    if(!candidatos.some(e=>score(e,valor,ref)>=0)){
      candidatos=[...scope.querySelectorAll("span,s,del,ins,p,div")].filter(e=>e.children.length<=6);
    }
    candidatos=candidatos.map(e=>({e,s:score(e,valor,ref)})).filter(x=>x.s>=0).sort((a,b)=>b.s-a.s);
    if(!candidatos.length)return null;
    let e=candidatos[0].e;
    for(let i=0;i<3;i++){
      const p=e.parentElement;
      if(!p||p===scope||!scope.contains(p)||!visivel(p))break;
      const t=(p.innerText||"").trim();
      if(!t||t.length>180||!digitos(t).includes(valor)||p.querySelector("button,input,select,textarea"))break;
      const marca=`${p.id||""} ${typeof p.className==="string"?p.className:""}`;
      if(/price|pre[cÃƒÂ§]o|money|amount|cost/i.test(marca)||p.children.length<=4)e=p;else break;
    }
    return e;
  }

  async function paginaProduto(){
    const h=handleAtual();
    if(!h)return;
    const p=await produto(h);
    if(!p)return;
    const forms=[...document.querySelectorAll('form[action*="/cart/add"]')].filter(visivel);
    const form=forms[0]||document.querySelector('form[action*="/cart/add"]');
    const vid=varianteForm(form)||p.variants?.[0]?.id||"";
    const lista=await promocoes([p.id],[vid]);
    const pr=ativa(lista,p.id,vid);
    let aviso=document.querySelector("[data-pix-promo-product-price]");
    if(!pr){aviso?.remove();return;}
    const alvo=alvoPreco(escopoProduto(form),esperado(p,vid),form);
    if(!alvo&&!form)return;
    if(!aviso){
      aviso=document.createElement("div");
      aviso.className="pix-promo-price-note";
      aviso.dataset.pixPromoProductPrice="true";
    }
    if(alvo){
      if(aviso.previousElementSibling!==alvo)alvo.insertAdjacentElement("afterend",aviso);
    }else if(form&&aviso.nextElementSibling!==form){
      form.insertAdjacentElement("beforebegin",aviso);
    }
    const t=texto(pr);if(aviso.textContent!==t)aviso.textContent=t;
  }

  function cardDoLink(a){
    const padrao=a.closest(".card-wrapper,.card,.product-card,.product-item,.product-grid-item,[data-product-card]");
    if(padrao)return padrao;
    let e=a;
    for(let i=0;i<6&&e?.parentElement;i++,e=e.parentElement){
      const p=e.parentElement;
      if(!p||p===document.body)break;
      const links=p.querySelectorAll('a[href*="/products/"]');
      const img=p.querySelector("img");
      const r=p.getBoundingClientRect();
      if(img&&links.length<=4&&r.width>80&&r.height>80&&r.width<900&&r.height<1200)return p;
    }
    return null;
  }

  async function cards(){
    const pares=[],vistos=new Set();
    document.querySelectorAll('a[href*="/products/"]').forEach(a=>{
      const h=handleLink(a),c=cardDoLink(a);
      if(!h||!c||vistos.has(c))return;vistos.add(c);pares.push({h,c});
    });
    if(!pares.length)return;
    const handles=[...new Set(pares.map(x=>x.h))].slice(0,40);
    const produtos=(await Promise.all(handles.map(produto))).filter(Boolean);
    const mapa=new Map(produtos.map(p=>[p.handle,p]));
    const pids=produtos.map(p=>p.id);
    const vids=produtos.filter(p=>p.variants?.length===1).map(p=>p.variants[0].id);
    const lista=await promocoes(pids,vids);
    pares.forEach(({h,c})=>{
      const p=mapa.get(h);if(!p)return;
      const vid=p.variants?.length===1?p.variants[0].id:"";
      const pr=ativa(lista,p.id,vid);
      let aviso=c.querySelector("[data-pix-promo-card-price]");
      if(!pr){aviso?.remove();return;}
      const alvo=alvoPreco(c,esperado(p,vid),null);
      if(!alvo)return;
      if(!aviso){
        aviso=document.createElement("div");
        aviso.className="pix-promo-card-note";
        aviso.dataset.pixPromoCardPrice="true";
      }

      if(alvo instanceof HTMLElement){
        alvo.style.setProperty("margin-bottom","0","important");
        alvo.style.setProperty("padding-bottom","0","important");
      }

      aviso.style.setProperty("margin","3px 0 0 0","important");
      aviso.style.setProperty("padding","0","important");
      aviso.style.setProperty("line-height","1.2","important");

      if(aviso.previousElementSibling!==alvo){
        alvo.insertAdjacentElement("afterend",aviso);
      }

      const t=texto(pr);
      if(aviso.textContent!==t)aviso.textContent=t;
    });
  }

  async function atualizar(){
    css();
    try{await paginaProduto();}catch(e){console.error("[PreÃƒÂ§os por Pagamento] Vitrine produto:",e);}
    try{await cards();}catch(e){console.error("[PreÃƒÂ§os por Pagamento] Vitrine cards:",e);}
  }

  function agendar(){clearTimeout(timer);timer=setTimeout(atualizar,180);}
  document.addEventListener("change",e=>{if(e.target instanceof Element&&e.target.closest('form[action*="/cart/add"]'))agendar();},true);
  new MutationObserver(agendar).observe(document.documentElement,{childList:true,subtree:true});
  atualizar();
})();

