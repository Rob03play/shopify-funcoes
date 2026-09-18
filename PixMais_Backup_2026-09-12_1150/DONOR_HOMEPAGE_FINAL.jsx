import {useEffect, useState} from 'preact/hooks';

import {
  campaignPeriod,
  campaignStatus,
  centsToMoney,
  cloneConfig,
  findResource,
  inputValue,
  loadPixMais,
  messageOf,
  moneyToCents,
  pickPromotionTargets,
  removePromotionMetafields,
  savePixMaisConfig,
  stripResource,
  syncCampaignMetafields,
  syncPromotionMetafields,
  targetLabel,
  todayInTimeZone,
  validatePixPrice,
} from '../lib/pixmais.js';

export default function HomePage({initialTab = 'campanhas'}) {
  const [tab, setTab] = useState(initialTab);
  const [installationId, setInstallationId] = useState('');
  const [timeZone, setTimeZone] = useState('UTC');
  const [config, setConfig] = useState({
    version: 1,
    campaigns: [],
    standalonePromotions: [],
  });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    load();
  }, []);

  async function load() {
    setLoading(true);
    setError('');

    try {
      const data = await loadPixMais();
      setInstallationId(data.installationId);
      setTimeZone(data.timeZone);
      setConfig(data.config);
    } catch (err) {
      console.error(err);
      setError(messageOf(err, 'Não foi possível carregar o PixMais.'));
    } finally {
      setLoading(false);
    }
  }

  async function createCampaign(form) {
    const name = String(form.name || '').trim();
    if (!name) throw new Error('Informe o nome da campanha.');

    const startsAt = form.startsAt || todayInTimeZone(timeZone);
    const endsAt = form.endsAt || null;

    if (endsAt && endsAt < startsAt) {
      throw new Error('A data final não pode ser menor que a data inicial.');
    }

    const campaign = {
      id: `${Date.now()}-${Math.floor(Math.random() * 1000000)}`,
      name,
      startsAt,
      endsAt,
      promotions: [],
    };

    const nextConfig = {
      ...config,
      campaigns: [campaign, ...config.campaigns],
    };

    await savePixMaisConfig(installationId, nextConfig);
    setConfig(nextConfig);
    shopify.toast.show('Campanha criada.');
  }

  async function updateCampaign(campaignId, form, priceDrafts = {}) {
    const name = String(form.name || '').trim();
    if (!name) throw new Error('Informe o nome da campanha.');

    const startsAt = form.startsAt || todayInTimeZone(timeZone);
    const endsAt = form.endsAt || null;

    if (endsAt && endsAt < startsAt) {
      throw new Error('A data final não pode ser menor que a data inicial.');
    }

    const campaign = config.campaigns.find(
      (item) => String(item.id) === String(campaignId),
    );
    if (!campaign) throw new Error('Campanha não encontrada.');

    const promotions = [];

    for (const promotion of campaign.promotions) {
      const draft = Object.prototype.hasOwnProperty.call(
        priceDrafts,
        promotion.resourceId,
      )
        ? priceDrafts[promotion.resourceId]
        : centsToMoney(promotion.pixPriceCents);

      const pixPriceCents = moneyToCents(String(draft || ''));

      if (pixPriceCents === null) {
        throw new Error(
          `Informe um preço Pix válido para ${promotion.productTitle}.`,
        );
      }

      await validatePixPrice(promotion.resourceId, pixPriceCents);

      promotions.push({
        ...promotion,
        pixPriceCents,
      });
    }

    await syncCampaignMetafields(
      promotions,
      `${startsAt}T00:00:00.000Z`,
      endsAt ? `${endsAt}T23:59:59.999Z` : null,
    );

    const nextConfig = {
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

    await savePixMaisConfig(installationId, nextConfig);
    setConfig(nextConfig);
    shopify.toast.show('Campanha salva.');
  }

  async function deleteCampaign(campaignId) {
    const campaign = config.campaigns.find(
      (item) => String(item.id) === String(campaignId),
    );
    if (!campaign) return;

    setBusy(true);
    setError('');

    try {
      for (const promotion of campaign.promotions) {
        if (Number(promotion.pixPriceCents) > 0) {
          await removePromotionMetafields(promotion.resourceId);
        }
      }

      const nextConfig = {
        ...config,
        campaigns: config.campaigns.filter(
          (item) => String(item.id) !== String(campaignId),
        ),
      };

      await savePixMaisConfig(installationId, nextConfig);
      setConfig(nextConfig);
      shopify.toast.show('Campanha excluída.');
    } catch (err) {
      console.error(err);
      setError(messageOf(err, 'Não foi possível excluir a campanha.'));
    } finally {
      setBusy(false);
    }
  }

  async function addProductsToCampaign(campaignId) {
    setError('');

    try {
      const targets = await pickPromotionTargets();
      if (!targets.length) return;

      setBusy(true);
      let nextConfig = cloneConfig(config);

      for (const target of targets) {
        const existing = findResource(nextConfig, target.resourceId);

        if (
          existing &&
          existing.location !== `campaign:${campaignId}` &&
          Number(existing.item.pixPriceCents) > 0
        ) {
          await removePromotionMetafields(target.resourceId);
        }

        const preserved =
          existing?.location === `campaign:${campaignId}`
            ? existing.item
            : target;

        nextConfig = stripResource(nextConfig, target.resourceId);
        nextConfig = {
          ...nextConfig,
          campaigns: nextConfig.campaigns.map((campaign) =>
            String(campaign.id) === String(campaignId)
              ? {
                  ...campaign,
                  promotions: [...campaign.promotions, preserved],
                }
              : campaign,
          ),
        };
      }

      await savePixMaisConfig(installationId, nextConfig);
      setConfig(nextConfig);
      shopify.toast.show('Produtos adicionados à campanha.');
    } catch (err) {
      console.error(err);
      setError(messageOf(err, 'Não foi possível adicionar os produtos.'));
    } finally {
      setBusy(false);
    }
  }

  async function removeCampaignProduct(campaignId, resourceId) {
    await removePromotionMetafields(resourceId);

    const nextConfig = {
      ...config,
      campaigns: config.campaigns.map((item) =>
        String(item.id) === String(campaignId)
          ? {
              ...item,
              promotions: item.promotions.filter(
                (promotion) =>
                  String(promotion.resourceId) !== String(resourceId),
              ),
            }
          : item,
      ),
    };

    await savePixMaisConfig(installationId, nextConfig);
    setConfig(nextConfig);
    shopify.toast.show('Produto removido da campanha.');
  }

  async function addStandaloneProducts() {
    setError('');

    try {
      const targets = await pickPromotionTargets();
      if (!targets.length) return;

      setBusy(true);
      let nextConfig = cloneConfig(config);

      for (const target of targets) {
        const existing = findResource(nextConfig, target.resourceId);

        if (
          existing &&
          existing.location !== 'standalone' &&
          Number(existing.item.pixPriceCents) > 0
        ) {
          await removePromotionMetafields(target.resourceId);
        }

        const preserved =
          existing?.location === 'standalone'
            ? existing.item
            : target;

        nextConfig = stripResource(nextConfig, target.resourceId);
        nextConfig = {
          ...nextConfig,
          standalonePromotions: [
            ...nextConfig.standalonePromotions,
            preserved,
          ],
        };
      }

      await savePixMaisConfig(installationId, nextConfig);
      setConfig(nextConfig);
      shopify.toast.show('Produtos adicionados às promoções avulsas.');
    } catch (err) {
      console.error(err);
      setError(messageOf(err, 'Não foi possível adicionar os produtos.'));
    } finally {
      setBusy(false);
    }
  }

  async function saveStandalone(resourceId, form) {
    const pixPriceCents = moneyToCents(form.pixPrice);
    if (pixPriceCents === null) {
      throw new Error('Informe um preço Pix válido.');
    }

    const startsAt = form.startsAt || todayInTimeZone(timeZone);
    const endsAt = form.endsAt || null;

    if (endsAt && endsAt < startsAt) {
      throw new Error('A data final não pode ser menor que a data inicial.');
    }

    await validatePixPrice(resourceId, pixPriceCents);

    await syncPromotionMetafields(
      resourceId,
      pixPriceCents,
      `${startsAt}T00:00:00.000Z`,
      endsAt ? `${endsAt}T23:59:59.999Z` : null,
    );

    const nextConfig = {
      ...config,
      standalonePromotions: config.standalonePromotions.map((item) =>
        String(item.resourceId) === String(resourceId)
          ? {...item, pixPriceCents, startsAt, endsAt}
          : item,
      ),
    };

    await savePixMaisConfig(installationId, nextConfig);
    setConfig(nextConfig);
    shopify.toast.show('Promoção salva.');
  }

  async function removeStandalone(resourceId) {
    await removePromotionMetafields(resourceId);

    const nextConfig = {
      ...config,
      standalonePromotions: config.standalonePromotions.filter(
        (item) => String(item.resourceId) !== String(resourceId),
      ),
    };

    await savePixMaisConfig(installationId, nextConfig);
    setConfig(nextConfig);
    shopify.toast.show('Promoção removida.');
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
              variant={tab === 'campanhas' ? 'primary' : 'secondary'}
              onClick={() => setTab('campanhas')}
            >
              Campanhas
            </s-button>

            <s-button
              variant={tab === 'avulsas' ? 'primary' : 'secondary'}
              onClick={() => setTab('avulsas')}
            >
              Promoções avulsas
            </s-button>
          </s-stack>

          <s-paragraph>
            {tab === 'campanhas'
              ? 'Use campanhas quando vários produtos compartilham o mesmo período.'
              : 'Use promoções avulsas quando cada produto precisa de preço ou período próprios.'}
          </s-paragraph>
        </s-stack>
      </s-section>

      {loading ? (
        <s-section>
          <s-paragraph>Carregando...</s-paragraph>
        </s-section>
      ) : tab === 'campanhas' ? (
        <CampaignsTab
          config={config}
          timeZone={timeZone}
          busy={busy}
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
  onCreate,
  onUpdate,
  onDelete,
  onAddProducts,
  onRemoveProduct,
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
          <s-paragraph>Nenhuma campanha cadastrada ainda.</s-paragraph>
        </s-section>
      ) : (
        config.campaigns.map((campaign) => (
          <CampaignCard
            key={campaign.id}
            campaign={campaign}
            busy={busy}
            timeZone={timeZone}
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

function NewCampaignForm({timeZone, busy, onCreate}) {
  const [name, setName] = useState('');
  const [startsAt, setStartsAt] = useState('');
  const [endsAt, setEndsAt] = useState('');
  const [status, setStatus] = useState('idle');
  const [error, setError] = useState('');

  async function create() {
    setStatus('saving');
    setError('');

    try {
      await onCreate({name, startsAt, endsAt});
      setName('');
      setStartsAt('');
      setEndsAt('');
    } catch (err) {
      console.error(err);
      setError(messageOf(err, 'Não foi possível criar a campanha.'));
    } finally {
      setStatus('idle');
    }
  }

  const locked = busy || status !== 'idle';

  return (
    <s-section heading="Nova campanha">
      <s-stack gap="base">
        <s-text-field
          label="Nome"
          placeholder="Ex.: Aniversário da Loja"
          value={name}
          disabled={locked}
          onInput={(event) => setName(inputValue(event))}
        />

        <s-grid
          gridTemplateColumns="minmax(0,1fr) minmax(0,1fr) auto"
          gap="base"
          alignItems="end"
        >
          <s-date-field
            label="Início"
            value={startsAt}
            disabled={locked}
            onInput={(event) => setStartsAt(inputValue(event))}
          />

          <s-date-field
            label="Fim (opcional)"
            value={endsAt}
            disabled={locked}
            onInput={(event) => setEndsAt(inputValue(event))}
          />

          <s-button
            variant="primary"
            loading={status === 'saving'}
            disabled={locked}
            onClick={create}
          >
            Criar campanha
          </s-button>
        </s-grid>

        <s-text tone="subdued">
          Início vazio = hoje ({todayInTimeZone(timeZone)}). Fim vazio = sem data final.
        </s-text>

        {error && <s-banner tone="critical">{error}</s-banner>}
      </s-stack>
    </s-section>
  );
}

function CampaignCard({
  campaign,
  busy,
  timeZone,
  onUpdate,
  onDelete,
  onAddProducts,
  onRemoveProduct,
}) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(campaign.name || '');
  const [startsAt, setStartsAt] = useState(campaign.startsAt || '');
  const [endsAt, setEndsAt] = useState(campaign.endsAt || '');
  const [priceDrafts, setPriceDrafts] = useState({});
  const [status, setStatus] = useState('idle');
  const [error, setError] = useState('');

  useEffect(() => {
    setName(campaign.name || '');
    setStartsAt(campaign.startsAt || '');
    setEndsAt(campaign.endsAt || '');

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

  async function saveCampaign() {
    setStatus('saving');
    setError('');

    try {
      await onUpdate(
        campaign.id,
        {name, startsAt, endsAt},
        priceDrafts,
      );
      setEditing(false);
    } catch (err) {
      console.error(err);
      setError(messageOf(err, 'Não foi possível salvar a campanha.'));
    } finally {
      setStatus('idle');
    }
  }

  async function deleteCampaign() {
    setStatus('deleting');
    setError('');

    try {
      await onDelete(campaign.id);
    } catch (err) {
      console.error(err);
      setError(messageOf(err, 'Não foi possível excluir a campanha.'));
    } finally {
      setStatus('idle');
    }
  }

  const currentStatus = campaignStatus(
    campaign,
    todayInTimeZone(timeZone),
  );
  const locked = busy || status !== 'idle';

  return (
    <s-section>
      <s-stack gap="base">
        <s-grid
          gridTemplateColumns="minmax(0,1fr) auto"
          gap="base"
          alignItems="start"
        >
          <s-stack gap="small">
            <s-stack direction="inline" gap="small" alignItems="center">
              <s-heading>{campaign.name}</s-heading>
              <s-badge tone={currentStatus.tone}>
                {currentStatus.label}
              </s-badge>
            </s-stack>

            <s-text tone="subdued">
              {campaignPeriod(campaign)} · {campaign.promotions.length} item(ns)
            </s-text>
          </s-stack>

          <s-stack direction="inline" gap="small">
            <s-button
              disabled={locked}
              onClick={() => onAddProducts(campaign.id)}
            >
              + Produtos / variações
            </s-button>

            <s-button
              variant="tertiary"
              disabled={locked}
              onClick={() => setEditing(!editing)}
            >
              {editing ? 'Fechar edição' : 'Editar nome ou datas'}
            </s-button>

            <s-button
              tone="critical"
              variant="tertiary"
              loading={status === 'deleting'}
              disabled={locked}
              onClick={deleteCampaign}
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
                disabled={locked}
                onInput={(event) => setName(inputValue(event))}
              />

              <s-grid
                gridTemplateColumns="minmax(0,1fr) minmax(0,1fr)"
                gap="base"
              >
                <s-date-field
                  label="Início"
                  value={startsAt}
                  disabled={locked}
                  onInput={(event) => setStartsAt(inputValue(event))}
                />

                <s-date-field
                  label="Fim (opcional)"
                  value={endsAt}
                  disabled={locked}
                  onInput={(event) => setEndsAt(inputValue(event))}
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
                value={priceDrafts[promotion.resourceId] || ''}
                disabled={locked}
                onChange={(value) =>
                  setPriceDrafts((current) => ({
                    ...current,
                    [promotion.resourceId]: value,
                  }))
                }
                onRemove={() =>
                  onRemoveProduct(campaign.id, promotion.resourceId)
                }
              />
            ))}
          </s-stack>
        )}

        {error && <s-banner tone="critical">{error}</s-banner>}

        <s-stack direction="inline" gap="small">
          <s-button
            variant="primary"
            loading={status === 'saving'}
            disabled={locked}
            onClick={saveCampaign}
          >
            Salvar campanha
          </s-button>

          <s-text tone="subdued">
            Salva nome, datas e todos os preços Pix de uma vez.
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
  onChange,
  onRemove,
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
            <s-text type="strong">{promotion.productTitle}</s-text>
            <s-text tone="subdued">{targetLabel(promotion)}</s-text>
          </s-stack>

          <s-stack gap="small">
            <s-text tone="subdued">Preço normal</s-text>
            <NormalPrice resourceId={promotion.resourceId} />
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
          onInput={(event) => onChange(inputValue(event))}
        />
      </s-stack>
    </s-box>
  );
}

function StandaloneTab({
  promotions,
  busy,
  onAddProducts,
  onSave,
  onRemove,
}) {
  return (
    <s-section>
      <s-stack gap="base">
        <s-grid gridTemplateColumns="minmax(0,1fr) auto" gap="base" alignItems="start">
          <s-stack gap="small">
            <s-heading>Promoções avulsas</s-heading>
            <s-paragraph>
              Cada produto ou variação possui seu próprio preço Pix e período.
              Deixe o fim vazio para não definir data de término.
            </s-paragraph>
          </s-stack>

          <s-button
            variant="primary"
            loading={busy}
            disabled={busy}
            onClick={onAddProducts}
          >
            + Produtos / variações
          </s-button>
        </s-grid>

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

function StandaloneCard({promotion, onSave, onRemove}) {
  const [pixPrice, setPixPrice] = useState(centsToMoney(promotion.pixPriceCents));
  const [startsAt, setStartsAt] = useState(promotion.startsAt || '');
  const [endsAt, setEndsAt] = useState(promotion.endsAt || '');
  const [status, setStatus] = useState('idle');
  const [error, setError] = useState('');

  useEffect(() => {
    setPixPrice(centsToMoney(promotion.pixPriceCents));
    setStartsAt(promotion.startsAt || '');
    setEndsAt(promotion.endsAt || '');
  }, [
    promotion.resourceId,
    promotion.pixPriceCents,
    promotion.startsAt,
    promotion.endsAt,
  ]);

  async function save() {
    setStatus('saving');
    setError('');

    try {
      await onSave(promotion.resourceId, {pixPrice, startsAt, endsAt});
    } catch (err) {
      console.error(err);
      setError(messageOf(err, 'Não foi possível salvar a promoção.'));
    } finally {
      setStatus('idle');
    }
  }

  async function remove() {
    setStatus('removing');
    setError('');

    try {
      await onRemove(promotion.resourceId);
    } catch (err) {
      console.error(err);
      setError(messageOf(err, 'Não foi possível remover a promoção.'));
      setStatus('idle');
    }
  }

  const locked = status !== 'idle';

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
            <s-text type="strong">{promotion.productTitle}</s-text>
            <s-text tone="subdued">{targetLabel(promotion)}</s-text>
          </s-stack>

          <s-stack gap="small">
            <s-text tone="subdued">Preço normal</s-text>
            <NormalPrice resourceId={promotion.resourceId} />
          </s-stack>

          <s-button
            tone="critical"
            variant="tertiary"
            loading={status === 'removing'}
            disabled={locked}
            onClick={remove}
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
            disabled={locked}
            onInput={(event) => setPixPrice(inputValue(event))}
          />

          <s-date-field
            label="Início"
            value={startsAt}
            disabled={locked}
            onInput={(event) => setStartsAt(inputValue(event))}
          />

          <s-date-field
            label="Fim (opcional)"
            value={endsAt}
            disabled={locked}
            onInput={(event) => setEndsAt(inputValue(event))}
          />

          <s-button
            variant="primary"
            loading={status === 'saving'}
            disabled={locked}
            onClick={save}
          >
            Salvar
          </s-button>
        </s-grid>

        {error && <s-banner tone="critical">{error}</s-banner>}
      </s-stack>
    </s-box>
  );
}

function NormalPrice({resourceId}) {
  const [label, setLabel] = useState('Carregando...');

  useEffect(() => {
    let alive = true;

    async function run() {
      try {
        const result = await shopify.query(
          `
            query PixMaisNormalPriceLabel($id: ID!) {
              node(id: $id) {
                __typename

                ... on Product {
                  priceRangeV2 {
                    minVariantPrice { amount currencyCode }
                    maxVariantPrice { amount currencyCode }
                  }
                }

                ... on ProductVariant {
                  price
                  product {
                    priceRangeV2 {
                      minVariantPrice { currencyCode }
                    }
                  }
                }
              }
            }
          `,
          {variables: {id: resourceId}},
        );

        if (result.errors?.length) {
          throw new Error(result.errors[0]?.message || 'Erro na Shopify.');
        }

        const node = result.data?.node;
        if (!node) throw new Error('Produto não encontrado.');

        if (node.__typename === 'ProductVariant') {
          const currency =
            node.product?.priceRangeV2?.minVariantPrice?.currencyCode || 'BRL';

          if (alive) {
            setLabel(formatMoney(Number(node.price), currency));
          }
          return;
        }

        const min = Number(node.priceRangeV2?.minVariantPrice?.amount || 0);
        const max = Number(node.priceRangeV2?.maxVariantPrice?.amount || 0);
        const currency =
          node.priceRangeV2?.minVariantPrice?.currencyCode || 'BRL';

        if (alive) {
          setLabel(
            min !== max
              ? `${formatMoney(min, currency)} – ${formatMoney(max, currency)}`
              : formatMoney(min, currency),
          );
        }
      } catch (err) {
        console.error(err);
        if (alive) setLabel('Indisponível');
      }
    }

    run();

    return () => {
      alive = false;
    };
  }, [resourceId]);

  return <s-text type="strong">{label}</s-text>;
}

function formatMoney(amount, currency) {
  try {
    return new Intl.NumberFormat('pt-BR', {
      style: 'currency',
      currency: currency || 'BRL',
    }).format(amount);
  } catch {
    return String(amount);
  }
}
