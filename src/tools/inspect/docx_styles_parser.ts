// ============================================================================
// Parser de word/styles.xml (w:name, w:basedOn, w:outlineLvl) & Headings PT-BR
// docgov-engine v2.0.7 — src/tools/inspect/docx_styles_parser.ts
// ============================================================================

import { DOMParser } from "@xmldom/xmldom";
import {
  getAllElements,
  getDirectChildElements,
  sanitizeXmlString,
} from "../../utils/xml.ts";

export interface ResolvedDocxStyleInfo {
  styleId: string;
  effectiveName?: string;
  effectiveOutlineLvl?: number; // 0..8 para heading real; undefined quando body text (9) ou ausente
  isHeadingStyle: boolean;
  headingLevel?: number; // 1..9
}

export interface DocxStylesResolver {
  resolveStyle: (styleId: string | null) => ResolvedDocxStyleInfo | null;
}

interface RawStyleNode {
  styleId: string;
  name?: string;
  basedOn?: string;
  rawOutlineLvl?: number; // 0..9
}

// Reconhece estilos de título em EN/PT-BR (inclui bug do Word PT-BR: styleId="Ttulo1" sem acento)
// Exclui explicitamente "Header" (cabeçalho de página), "Footer", "TOC" e títulos de tabela/legenda.
const HEADING_STYLE_NAME_RE =
  /^(?:heading|ttulo|titulo|t[ií]tulo|se[çc][ãa]o|title|subtitle)(?:\s*(\d))?$/i;

function getAttr(el: any, localName: string): string | undefined {
  if (!el?.getAttribute) return undefined;
  return (
    el.getAttribute(`w:${localName}`) ||
    el.getAttribute(localName) ||
    undefined
  );
}

/**
 * Extrai <w:pPr>/<w:outlineLvl w:val="N"/> direto de um elemento <w:p> ou <w:style>.
 * Retorna 0..9 (onde 9 significa explicitamente "body text" no OpenXML).
 */
export function extractRawOutlineLevelFromPPr(container: any): number | undefined {
  if (!container) return undefined;
  const pPrList = getDirectChildElements(container, "w:pPr");
  const pPr = pPrList[0];
  if (!pPr) return undefined;
  const outlineList = getDirectChildElements(pPr, "w:outlineLvl");
  const el = outlineList[0];
  if (!el) return undefined;
  const valStr = getAttr(el, "val");
  if (valStr === undefined) return undefined;
  const parsed = Number.parseInt(valStr, 10);
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > 9) return undefined;
  return parsed;
}

function matchHeadingName(raw?: string): { matched: boolean; level?: number } {
  if (!raw) return { matched: false };
  const cleaned = raw.replace(/\s+/g, " ").trim();
  if (!cleaned) return { matched: false };
  if (/^(?:header|footer|toc\b|table\s*of\s*contents|caption|legenda|sum[aá]rio)/i.test(cleaned)) {
    return { matched: false };
  }
  const m = cleaned.match(HEADING_STYLE_NAME_RE);
  if (!m) return { matched: false };
  if (m[1]) {
    const lvl = Number.parseInt(m[1], 10);
    return { matched: true, level: Number.isFinite(lvl) && lvl >= 1 ? lvl : 1 };
  }
  return { matched: true, level: 1 };
}

/**
 * Constrói resolvedor de estilos DOCX com suporte a <w:basedOn> (anti-ciclo)
 * e herança de <w:outlineLvl>.
 */
export function createDocxStylesResolver(
  stylesXmlStr: string | null
): DocxStylesResolver {
  const nodes = new Map<string, RawStyleNode>();

  if (stylesXmlStr && stylesXmlStr.trim().length > 0) {
    try {
      const parser = new DOMParser();
      const xmlDoc = parser.parseFromString(
        sanitizeXmlString(stylesXmlStr),
        "application/xml"
      );
      const styleElements = getAllElements(xmlDoc, "w:style");
      for (const st of styleElements) {
        const type = getAttr(st, "type");
        if (type && type !== "paragraph") continue;
        const styleId = getAttr(st, "styleId");
        if (!styleId) continue;
        const nameEl = getDirectChildElements(st, "w:name")[0];
        const basedOnEl = getDirectChildElements(st, "w:basedOn")[0];
        const name = nameEl ? getAttr(nameEl, "val") : undefined;
        const basedOn = basedOnEl ? getAttr(basedOnEl, "val") : undefined;
        const rawOutlineLvl = extractRawOutlineLevelFromPPr(st);
        nodes.set(styleId, { styleId, name, basedOn, rawOutlineLvl });
      }
    } catch {
      // Fail-soft: mantém fallback por styleId caso styles.xml esteja malformado
    }
  }

  function resolveStyle(styleId: string | null): ResolvedDocxStyleInfo | null {
    if (!styleId) return null;
    const trimmedId = styleId.trim();
    if (!trimmedId) return null;

    const visited = new Set<string>();
    let currentId: string | undefined = trimmedId;
    let effectiveName: string | undefined;
    let effectiveRawOutlineLvl: number | undefined;
    let matchedNameHeading: { matched: boolean; level?: number } = { matched: false };

    let hops = 0;
    while (currentId && hops < 16 && !visited.has(currentId)) {
      visited.add(currentId);
      hops++;
      const node = nodes.get(currentId);
      if (!node) {
        if (!matchedNameHeading.matched) {
          matchedNameHeading = matchHeadingName(currentId);
        }
        break;
      }
      if (effectiveName === undefined && node.name) {
        effectiveName = node.name;
      }
      if (effectiveRawOutlineLvl === undefined && node.rawOutlineLvl !== undefined) {
        effectiveRawOutlineLvl = node.rawOutlineLvl;
      }
      if (!matchedNameHeading.matched) {
        const idCheck = matchHeadingName(node.styleId);
        const nameCheck = matchHeadingName(node.name);
        if (nameCheck.matched) {
          matchedNameHeading = nameCheck;
        } else if (idCheck.matched) {
          matchedNameHeading = idCheck;
        }
      }
      currentId = node.basedOn;
    }

    // outlineLvl=9 é "body text" explícito no OpenXML e cancela herança de estilo de título
    if (effectiveRawOutlineLvl === 9) {
      return {
        styleId: trimmedId,
        ...(effectiveName ? { effectiveName } : {}),
        isHeadingStyle: false,
      };
    }

    if (effectiveRawOutlineLvl !== undefined && effectiveRawOutlineLvl >= 0 && effectiveRawOutlineLvl <= 8) {
      return {
        styleId: trimmedId,
        ...(effectiveName ? { effectiveName } : {}),
        effectiveOutlineLvl: effectiveRawOutlineLvl,
        isHeadingStyle: true,
        headingLevel: effectiveRawOutlineLvl + 1,
      };
    }

    if (matchedNameHeading.matched) {
      const level = matchedNameHeading.level ?? 1;
      return {
        styleId: trimmedId,
        ...(effectiveName ? { effectiveName } : {}),
        effectiveOutlineLvl: Math.max(0, Math.min(8, level - 1)),
        isHeadingStyle: true,
        headingLevel: level,
      };
    }

    return {
      styleId: trimmedId,
      ...(effectiveName ? { effectiveName } : {}),
      isHeadingStyle: false,
    };
  }

  return { resolveStyle };
}
