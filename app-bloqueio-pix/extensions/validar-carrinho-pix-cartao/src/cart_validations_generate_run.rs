use crate::schema;
use shopify_function::prelude::*;
use shopify_function::Result;

#[shopify_function]
fn cart_validations_generate_run(
    input: schema::run::Input,
) -> Result<schema::CartValidationsGenerateRunResult> {
    let mut tem_pix = false;
    let mut tem_cartao = false;

    for line in input.cart().lines().iter() {
        match line.merchandise() {
            schema::run::input::cart::lines::Merchandise::ProductVariant(variant) => {
                let titulo = variant
                    .title()
                    .map(|titulo| titulo.to_ascii_lowercase())
                    .unwrap_or_default();

                if titulo.contains("pix") {
                    tem_pix = true;
                }

                if titulo.contains("cartão")
                    || titulo.contains("cartao")
                    || titulo.contains("crédito")
                    || titulo.contains("credito")
                    || titulo.contains("débito")
                    || titulo.contains("debito")
                {
                    tem_cartao = true;
                }
            }
            _ => {}
        }
    }

    if tem_pix && tem_cartao {
        return Ok(schema::CartValidationsGenerateRunResult {
            operations: vec![schema::Operation::ValidationAdd(
                schema::ValidationAddOperation {
                    errors: vec![schema::ValidationError {
                        message: "Você escolheu produtos com condições de pagamento diferentes. Para finalizar, deixe todos os itens promocionais na condição Pix ou todos na condição Cartão. Para comprar com condições diferentes, finalize pedidos separados.".to_string(),
                        target: "$.cart".to_string(),
                    }],
                },
            )],
        });
    }

    Ok(schema::CartValidationsGenerateRunResult {
        operations: vec![],
    })
}