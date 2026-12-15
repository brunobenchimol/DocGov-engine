// ============================================================================
// Decodificador Puro de Entidades HTML (Nomeadas, Decimais e Hexadecimais)
// docgov-engine — src/tools/juris/html_entities.ts
// ============================================================================

const NAMED_HTML_ENTITIES: Readonly<Record<string, string>> = {
  nbsp: " ",
  amp: "&",
  quot: '"',
  apos: "'",
  lt: "<",
  gt: ">",
  hellip: "…",
  ndash: "–",
  mdash: "—",
  lsquo: "‘",
  rsquo: "’",
  ldquo: "“",
  rdquo: "”",
  laquo: "«",
  raquo: "»",
  bull: "•",
  middot: "·",
  ordm: "º",
  ordf: "ª",
  sect: "§",
  deg: "°",
  copy: "©",
  reg: "®",
  trade: "™",
  times: "×",
  divide: "÷",
  plusmn: "±",
  aacute: "á",
  agrave: "à",
  acirc: "â",
  atilde: "ã",
  auml: "ä",
  eacute: "é",
  egrave: "è",
  ecirc: "ê",
  euml: "ë",
  iacute: "í",
  igrave: "ì",
  icirc: "î",
  iuml: "ï",
  oacute: "ó",
  ograve: "ò",
  ocirc: "ô",
  otilde: "õ",
  ouml: "ö",
  uacute: "ú",
  ugrave: "ù",
  ucirc: "û",
  uuml: "ü",
  ccedil: "ç",
  ntilde: "ñ",
  Aacute: "Á",
  Agrave: "À",
  Acirc: "Â",
  Atilde: "Ã",
  Auml: "Ä",
  Eacute: "É",
  Egrave: "È",
  Ecirc: "Ê",
  Euml: "Ë",
  Iacute: "Í",
  Igrave: "Ì",
  Icirc: "Î",
  Iuml: "Ï",
  Oacute: "Ó",
  Ograve: "Ò",
  Ocirc: "Ô",
  Otilde: "Õ",
  Ouml: "Ö",
  Uacute: "Ú",
  Ugrave: "Ù",
  Ucirc: "Û",
  Uuml: "Ü",
  Ccedil: "Ç",
  Ntilde: "Ñ",
};

const ENTITY_RE = /&(?:#x([0-9a-fA-F]{1,6})|#(\d{1,7})|([a-zA-Z][a-zA-Z0-9]{1,15}));/g;

/**
 * Decodifica entidades HTML em passagem única (sem dupla decodificação).
 * Deve ser chamada APÓS a remoção de tags `<[^>]+>` para preservar `<` e `>` literais.
 */
export function decodeHtmlEntities(input: string): string {
  if (!input || !input.includes("&")) return input || "";
  return input.replace(ENTITY_RE, (full, hex?: string, dec?: string, named?: string) => {
    if (hex) {
      const cp = Number.parseInt(hex, 16);
      if (cp === 0xa0) return " ";
      if (Number.isFinite(cp) && cp >= 0 && cp <= 0x10ffff) {
        try { return String.fromCodePoint(cp); } catch { return full; }
      }
      return full;
    }
    if (dec) {
      const cp = Number.parseInt(dec, 10);
      if (cp === 0xa0) return " ";
      if (Number.isFinite(cp) && cp >= 0 && cp <= 0x10ffff) {
        try { return String.fromCodePoint(cp); } catch { return full; }
      }
      return full;
    }
    if (named) {
      return NAMED_HTML_ENTITIES[named] ?? NAMED_HTML_ENTITIES[named.toLowerCase()] ?? full;
    }
    return full;
  });
}
