import { fromDbBool } from "./db";
import type { GameTable, GameVariantTable, RawWebhookLogTable, StallTable, TransactionTable } from "./db/types";
import { paiseToRupees, toPaise } from "./money";
import type { GameDTO, RawLogDTO, StallDTO, TransactionDTO, VariantDTO } from "./types";

export function toStallDTO(row: StallTable): StallDTO {
  return {
    id: row.id,
    name: row.name,
    currency: row.currency,
    createdAt: row.created_at,
    webhookSecretPrefix: row.webhook_secret_prefix,
  };
}

export function toTransactionDTO(row: TransactionTable): TransactionDTO {
  return {
    txId: row.tx_id,
    createdAt: row.created_at,
    recordedAt: row.recorded_at,
    type: row.type,
    mode: row.mode,
    gameId: row.game_id,
    gameName: row.game_name,
    variantId: row.variant_id,
    variantName: row.variant_name,
    amount: paiseToRupees(toPaise(row.amount)),
    payer: row.payer,
    utr: row.utr, // keep as string: leading zeros must survive untouched
    status: row.status,
    voidReason: row.void_reason,
    voidedAt: row.voided_at,
    fingerprint: row.fingerprint,
    clientRequestId: row.client_request_id,
    note: row.note,
    rawLogId: row.raw_log_id,
    createdBy: row.created_by,
  };
}

export function toVariantDTO(row: GameVariantTable): VariantDTO {
  return {
    id: row.id,
    name: row.name,
    selectable: fromDbBool(row.selectable),
    minAmount: row.min_amount,
    maxAmount: row.max_amount,
    fixedAmount: row.fixed_amount,
    multiplier: row.multiplier,
    payoutNote: row.payout_note,
    sortOrder: row.sort_order,
    active: fromDbBool(row.active),
  };
}

export function toGameDTO(row: GameTable, variants: GameVariantTable[]): GameDTO {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    rulesText: row.rules_text,
    minAmount: row.min_amount,
    maxAmount: row.max_amount,
    defaultAmount: row.default_amount,
    isSquadBundle: fromDbBool(row.is_squad_bundle),
    bundleCount: row.bundle_count,
    sortOrder: row.sort_order,
    active: fromDbBool(row.active),
    variants: variants
      .filter((v) => fromDbBool(v.active))
      .sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name))
      .map(toVariantDTO),
  };
}

export function toRawLogDTO(row: RawWebhookLogTable): RawLogDTO {
  return {
    id: Number(row.id),
    createdAt: row.created_at,
    outcome: row.outcome,
    reason: row.reason,
    source: row.source,
    rawTitle: row.raw_title,
    rawText: row.raw_text,
    parsedAmount: row.parsed_amount === null || row.parsed_amount === undefined ? null : paiseToRupees(toPaise(row.parsed_amount)),
    parsedUtr: row.parsed_utr,
    parsedPayer: row.parsed_payer,
    txId: row.tx_id,
    requestId: row.request_id,
  };
}
