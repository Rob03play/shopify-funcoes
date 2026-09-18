use crate::schema;

use shopify_function::prelude::*;
use shopify_function::Result;

#[shopify_function]
fn cart_payment_methods_transform_run(
    input: schema::run::Input,
) -> Result<schema::CartPaymentMethodsTransformRunResult> {
    let mut tem_variante_pix = false;
    let mut tem_variante_cartao = false;

    for line in input.cart().lines().iter() {
        match line.merchandise() {
            schema::run::input::cart::lines::Merchandise::ProductVariant(variant) => {
                let titulo = variant
                    .title()
                    .map(|titulo| titulo.to_ascii_lowercase())
                    .unwrap_or_default();

                if titulo.contains("pix") {
                    tem_variante_pix = true;
                }

                if titulo.contains("cartão")
                    || titulo.contains("cartao")
                    || titulo.contains("crédito")
                    || titulo.contains("credito")
                    || titulo.contains("débito")
                    || titulo.contains("debito")
                {
                    tem_variante_cartao = true;
                }
            }
            _ => {}
        }
    }

    let mut operations: Vec<schema::Operation> = vec![];

    for method in input.payment_methods().iter() {
        let nome = method.name().to_ascii_lowercase();

        let deve_ocultar = if tem_variante_cartao {
            // Se existir qualquer item com variação Cartão,
            // o pedido inteiro deve ser pago no cartão.
            // Então escondemos Pix.
            nome.contains("pix")
        } else if tem_variante_pix {
            // Se não existir Cartão, mas existir Pix,
            // o pedido inteiro deve ser pago no Pix.
            // Então escondemos cartão.
            nome.contains("cartão")
                || nome.contains("cartao")
                || nome.contains("crédito")
                || nome.contains("credito")
                || nome.contains("credit")
                || nome.contains("visa")
                || nome.contains("master")
                || nome.contains("amex")
                || nome.contains("elo")
        } else {
            false
        };

        if deve_ocultar {
            operations.push(schema::Operation::PaymentMethodHide(
                schema::PaymentMethodHideOperation {
                    payment_method_id: method.id().to_string(),
                    placements: None,
                },
            ));
        }
    }

    Ok(schema::CartPaymentMethodsTransformRunResult {
        operations,
    })
}