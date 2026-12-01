import type { ItemLanguage, Unit } from "./api/types";

/** Unit labels per item language (docs/design.md, R11): шт / Stk. / pcs, кг / kg, г / g, л / l. */
const LABELS: Record<Unit, Record<ItemLanguage, string>> = {
  pcs: { ru: "шт", de: "Stk.", en: "pcs" },
  kg: { ru: "кг", de: "kg", en: "kg" },
  g: { ru: "г", de: "g", en: "g" },
  l: { ru: "л", de: "l", en: "l" },
};

export function unitLabel(unit: Unit, language: ItemLanguage): string {
  return LABELS[unit][language];
}

/** "2 шт", "1,5 кг" (the decimal separator follows the language). */
export function formatQuantity(
  quantity: number,
  unit: Unit | null,
  language: ItemLanguage,
): string {
  const number = quantity.toLocaleString(
    language === "en" ? "en-US" : language === "de" ? "de-DE" : "ru-RU",
    {
      maximumFractionDigits: 3,
    },
  );
  return unit ? `${number} ${unitLabel(unit, language)}` : number;
}

// Unit words as people type them (mirrors backend app/catalog.py split_quantity).
const UNIT_WORDS: Record<string, Unit> = {
  pcs: "pcs",
  pc: "pcs",
  x: "pcs",
  шт: "pcs",
  штук: "pcs",
  штуки: "pcs",
  штука: "pcs",
  stk: "pcs",
  stück: "pcs",
  stueck: "pcs",
  kg: "kg",
  кг: "kg",
  g: "g",
  gr: "g",
  г: "g",
  гр: "g",
  l: "l",
  л: "l",
};
const UNIT_RE = Object.keys(UNIT_WORDS)
  .sort((a, b) => b.length - a.length)
  .join("|");
const NUMBER = String.raw`(\d{1,4}(?:[.,]\d{1,3})?)`;
const TRAILING = new RegExp(
  String.raw`^(.*?\S)\s+(?:x\s*)?${NUMBER}\s*(${UNIT_RE})?\.?$`,
  "iu",
);
const LEADING = new RegExp(
  String.raw`^${NUMBER}\s*(${UNIT_RE})?\.?\s+(\S.*)$`,
  "iu",
);

export type SplitText = {
  name: string;
  quantity: number | null;
  unit: Unit | null;
};

/** "Яйца 10шт" → { name: "Яйца", quantity: 10, unit: "pcs" }. Packs of 4 or 8 are one product. */
export function splitQuantity(text: string): SplitText {
  const clean = text.trim().replace(/\s+/g, " ");
  const trailing = TRAILING.exec(clean);
  const leading = trailing ? null : LEADING.exec(clean);
  const [name, number, unit] = trailing
    ? [trailing[1], trailing[2], trailing[3]]
    : leading
      ? [leading[3], leading[1], leading[2]]
      : [clean, undefined, undefined];
  const quantity = number ? Number(number.replace(",", ".")) : 0;
  if (!number || !(quantity > 0))
    return { name: clean, quantity: null, unit: null };
  return { name, quantity, unit: unit ? UNIT_WORDS[unit.toLowerCase()] : null };
}
