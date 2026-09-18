import {useState} from 'preact/hooks';

const PAYMENT_FUNCTION_HANDLE = 'bloqueio-cartao-pix';
const VALIDATION_FUNCTION_HANDLE = 'validar-carrinho-pix-cartao';

const CREATE_PAYMENT_CUSTOMIZATION = `
  mutation CreatePaymentCustomization($paymentCustomization: PaymentCustomizationInput!) {
    paymentCustomizationCreate(paymentCustomization: $paymentCustomization) {
      paymentCustomization {
        id
        title
        enabled
      }
      userErrors {
        field
        message
      }
    }
  }
`;

const CREATE_VALIDATION = `
  mutation CreateValidation($validation: ValidationCreateInput!) {
    validationCreate(validation: $validation) {
      validation {
        id
        title
      }
      userErrors {
        field
        message
      }
    }
  }
`;

export default function HomePage() {
  const [loadingPayment, setLoadingPayment] = useState(false);
  const [loadingValidation, setLoadingValidation] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  async function graphqlRequest(query, variables) {
    const response = await fetch('shopify:admin/api/graphql.json', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        query,
        variables,
      }),
    });

    return response.json();
  }

  async function criarPersonalizacaoPagamento() {
    setLoadingPayment(true);
    setMessage('');
    setError('');

    try {
      const result = await graphqlRequest(CREATE_PAYMENT_CUSTOMIZATION, {
        paymentCustomization: {
          title: 'Bloquear forma de pagamento incorreta',
          enabled: true,
          functionHandle: PAYMENT_FUNCTION_HANDLE,
        },
      });

      const payload = result?.data?.paymentCustomizationCreate;
      const userErrors = payload?.userErrors || [];

      if (result.errors?.length) {
        setError(result.errors.map((err) => err.message).join(' | '));
        return;
      }

      if (userErrors.length > 0) {
        setError(userErrors.map((err) => err.message).join(' | '));
        return;
      }

      const created = payload?.paymentCustomization;

      setMessage(
        `Personalização de pagamento criada com sucesso: ${
          created?.title || 'Bloquear forma de pagamento incorreta'
        }`
      );
    } catch (err) {
      setError(
        err?.message ||
          'Erro inesperado ao criar a personalização de pagamento.'
      );
    } finally {
      setLoadingPayment(false);
    }
  }

  async function criarValidacaoCarrinho() {
    setLoadingValidation(true);
    setMessage('');
    setError('');

    try {
      const result = await graphqlRequest(CREATE_VALIDATION, {
        validation: {
          title: 'Bloquear carrinho com Pix e Cartão misturados',
          functionHandle: VALIDATION_FUNCTION_HANDLE,
        },
      });

      const payload = result?.data?.validationCreate;
      const userErrors = payload?.userErrors || [];

      if (result.errors?.length) {
        setError(result.errors.map((err) => err.message).join(' | '));
        return;
      }

      if (userErrors.length > 0) {
        setError(userErrors.map((err) => err.message).join(' | '));
        return;
      }

      const created = payload?.validation;

      setMessage(
        `Validação de carrinho criada com sucesso: ${
          created?.title || 'Bloquear carrinho com Pix e Cartão misturados'
        }`
      );
    } catch (err) {
      setError(
        err?.message ||
          'Erro inesperado ao criar a validação de carrinho.'
      );
    } finally {
      setLoadingValidation(false);
    }
  }

  return (
    <s-page heading="Regras de pagamento da promoção">
      <s-section heading="1. Personalização de pagamento">
        <s-stack gap="base">
          <s-paragraph>
            Cria a regra que esconde a forma de pagamento incorreta no checkout.
          </s-paragraph>

          <s-paragraph>
            Se o carrinho estiver em Pix, esconde cartão. Se estiver em Cartão,
            esconde Pix.
          </s-paragraph>

          <s-button
            variant="primary"
            onClick={criarPersonalizacaoPagamento}
            loading={loadingPayment ? 'true' : undefined}
          >
            Criar personalização de pagamento
          </s-button>
        </s-stack>
      </s-section>

      <s-section heading="2. Validação de carrinho">
        <s-stack gap="base">
          <s-paragraph>
            Cria a trava que impede finalizar a compra quando houver produtos
            promocionais em Pix e Cartão no mesmo carrinho.
          </s-paragraph>

          <s-paragraph>
            Essa é a proteção contra carrinho misturado, como Pix R$ 28,99
            junto com Cartão R$ 29,99.
          </s-paragraph>

          <s-button
            variant="primary"
            onClick={criarValidacaoCarrinho}
            loading={loadingValidation ? 'true' : undefined}
          >
            Criar validação de carrinho
          </s-button>
        </s-stack>
      </s-section>

      {message && (
        <s-section>
          <s-banner tone="success">
            <s-paragraph>{message}</s-paragraph>
          </s-banner>
        </s-section>
      )}

      {error && (
        <s-section>
          <s-banner tone="critical">
            <s-paragraph>{error}</s-paragraph>
          </s-banner>
        </s-section>
      )}

      <s-section heading="Depois de criar">
        <s-stack gap="small">
          <s-paragraph>
            A personalização de pagamento aparece em Configurações &gt;
            Pagamentos &gt; Personalizações de formas de pagamento.
          </s-paragraph>

          <s-paragraph>
            A validação de carrinho fica ativa no checkout e bloqueia Pix +
            Cartão misturados.
          </s-paragraph>
        </s-stack>
      </s-section>
    </s-page>
  );
}