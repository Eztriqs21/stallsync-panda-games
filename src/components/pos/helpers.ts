import type { GameDTO, VariantDTO } from "@/lib/types";

export interface AmountBounds {
  min: number;
  max: number;
}

/** Allowed stake range for a game + optional selected option. Fixed options win. */
export function boundsFor(game: GameDTO, variant: VariantDTO | null): AmountBounds {
  if (variant) {
    if (variant.fixedAmount && variant.fixedAmount > 0) {
      return { min: variant.fixedAmount, max: variant.fixedAmount };
    }
    return { min: variant.minAmount, max: variant.maxAmount };
  }
  return { min: game.minAmount, max: game.maxAmount };
}

/** Sensible starting stake when a game or option is picked. */
export function initialAmountFor(game: GameDTO | null, variant: VariantDTO | null): number {
  if (!game) return 50;
  const { min, max } = boundsFor(game, variant);
  if (min === max) return min;
  if (game.defaultAmount >= min && game.defaultAmount <= max) return game.defaultAmount;
  return min;
}

/** Quick amount chips for the register: common carnival stakes inside the allowed range. */
export function amountChipsFor(bounds: AmountBounds): number[] {
  const candidates = [40, 50, 100, 120, 150, 200];
  const values = new Set<number>([bounds.min, ...candidates.filter((v) => v >= bounds.min && v <= bounds.max), bounds.max]);
  return Array.from(values).sort((a, b) => a - b);
}

export function selectableVariantsOf(game: GameDTO | null): VariantDTO[] {
  if (!game) return [];
  return game.variants.filter((variant) => variant.selectable && variant.active);
}

/** 4+1 free plays are capped at ₹50 single-player games (never Squad). */
export function freeEligibleGames(games: GameDTO[]): GameDTO[] {
  return games.filter((game) => game.active && !game.isSquadBundle && game.minAmount <= 50);
}
