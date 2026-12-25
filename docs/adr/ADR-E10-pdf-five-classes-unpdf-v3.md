# ADR-E10 — Pipeline PDF em 5 Classes sobre `unpdf@^3.1.0`

- **Status:** Ativo (`v2.0.2`)
- **Contexto:** Editais e acórdãos frequentemente misturam texto digital, cabeçalhos nativos com corpo escaneado e ativos visuais embutidos; dependências nativas de canvas quebram portabilidade em binários standalone Linux/Windows.
- **Decisão:** Padronizar `unpdf@^3.1.0` (zero canvas nativo) com hardening em `src/utils/pdf.ts` e classificação em 5 classes (`BORN_DIGITAL`, `FULL_PAGE_SCAN`, `HYBRID_HEADER_SCAN_TRAP`, `EMBEDDED_VISUAL_ASSET`, `OCR_LAYER_EMBEDDED`), filtrando brasões repetidos via SHA-256 na materialização em `assets/<stem>/pag_XXX_img_YY.png`.
- **Invariante Protegida:** Detecção confiável de páginas híbridas/escaneadas, sanitização determinística de bytes de controle pós-OCR (`0x00–0x08`, `0x0B`, `0x0C`, `0x0E–0x1F`, `0x7F`, preservando `\t\n\r`) com descarte de streams binários/imagem em `src/core/ocr.ts` e `src/utils/pdf/stream_fallback.ts`, e compilação 100% portátil nos binários `linux-x64` e `win-x64.exe`.
- **Onde Vive (`src` + `test`):** `package.json` (`unpdf@^3.1.0`), `src/utils/pdf.ts`, `src/utils/pdf/`, `test/docs/pdf_unpdf_v2_multimodal_forensics.test.ts`, `test/docs/ocr.test.ts`.
- **Critério de Revogação:** Upgrade de major de `unpdf` ou troca de parser exige prova de paridade nas 5 classes e build standalone verde em ambos os SOs.
