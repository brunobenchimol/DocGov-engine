import type { DocumentCartography, ImpugnationZoneId } from "../types/index.ts";
import { ALL_IMPUGNATION_ZONE_IDS } from "./cartography_rules.ts";

export function byteLen(s: string): number {
  return Buffer.byteLength(s, "utf8");
}

export function truncateSnippet(raw: string, maxChars: number): string {
  const clean = (raw || "").replace(/\s+/g, " ").trim();
  return clean.length <= maxChars ? clean : `${clean.slice(0, Math.max(12, maxChars - 1))}…`;
}

/**
 * Monta o Bloco 1.3 (Radar Z1..Z14) dentro do orçamento `radarBudget`.
 * - Se couber 100%, devolve integral sem nenhum corte.
 * - Caso contrário, garante cota mínima de 1 hit por zona ativa (anti-monopólio)
 *   e distribui o saldo em round-robin entre as demais zonas.
 */
export function buildBalancedRadarLines(
  cartography: DocumentCartography,
  radarBudget: number
): string[] {
  const header = "### 1.3. Radar Léxico das 14 Zonas de Impugnação (`Z1` a `Z14`)";

  const fullLines: string[] = [header];
  for (const zoneId of ALL_IMPUGNATION_ZONE_IDS) {
    const hits = cartography.impugnation_zones[zoneId] || [];
    if (hits.length === 0) {
      fullLines.push(`- **${zoneId}**: *(0 ocorrências)*`);
    } else {
      fullLines.push(`- **${zoneId}** (${hits.length} ocorrência(s)):`);
      for (const hit of hits) {
        fullLines.push(`  - \`${hit.coord}\` [${hit.keyword}]: "${hit.snippet}"`);
      }
    }
  }
  fullLines.push("");
  if (byteLen(fullLines.join("\n")) <= radarBudget) {
    return fullLines;
  }

  const activeZones = ALL_IMPUGNATION_ZONE_IDS.filter(
    (z) => (cartography.impugnation_zones[z] || []).length > 0
  );
  const selectedByZone = new Map<ImpugnationZoneId, string[]>();
  for (const z of activeZones) selectedByZone.set(z, []);

  const avgSnip = activeZones.length >= 8 ? 58 : 80;
  const formatHitLine = (coord: string, kw: string, snip: string, maxSnip: number) =>
    `  - \`${coord}\` [${truncateSnippet(kw, 32)}]: "${truncateSnippet(snip, maxSnip)}"`;

  const renderState = (): string[] => {
    const out: string[] = [header];
    for (const zoneId of ALL_IMPUGNATION_ZONE_IDS) {
      const hits = cartography.impugnation_zones[zoneId] || [];
      if (hits.length === 0) {
        out.push(`- **${zoneId}**: *(0 ocorrências)*`);
        continue;
      }
      const picked = selectedByZone.get(zoneId) || [];
      out.push(`- **${zoneId}** (${hits.length} ocorrência(s)):`);
      out.push(...picked);
      const omitted = hits.length - picked.length;
      if (omitted > 0) {
        out.push(`  - *(+${omitted} hit(s) — ver \`matriz_zonas_caso.md\`)*`);
      }
    }
    out.push("");
    return out;
  };

  for (const zoneId of activeZones) {
    const first = cartography.impugnation_zones[zoneId][0];
    selectedByZone.get(zoneId)!.push(formatHitLine(first.coord, first.keyword, first.snippet, avgSnip));
  }

  if (byteLen(renderState().join("\n")) > radarBudget) {
    for (const zoneId of activeZones) {
      const first = cartography.impugnation_zones[zoneId][0];
      selectedByZone.set(zoneId, [
        `  - \`${first.coord}\` [${truncateSnippet(first.keyword, 22)}]: "${truncateSnippet(first.snippet, 28)}"`,
      ]);
    }
  }

  let round = 1;
  let progressed = true;
  while (progressed) {
    progressed = false;
    for (const zoneId of activeZones) {
      const hits = cartography.impugnation_zones[zoneId] || [];
      if (round >= hits.length) continue;
      const list = selectedByZone.get(zoneId)!;
      const candidate = formatHitLine(
        hits[round].coord,
        hits[round].keyword,
        hits[round].snippet,
        avgSnip
      );
      list.push(candidate);
      if (byteLen(renderState().join("\n")) <= radarBudget) {
        progressed = true;
      } else {
        list.pop();
      }
    }
    round++;
  }

  return renderState();
}
