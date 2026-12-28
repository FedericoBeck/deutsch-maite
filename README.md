# Deutsch-Studio · Maite

Plataforma interactiva de alemán A1 para Maite con **Milo 🐱** (tutor socrático), audios neurales en alemán (`de-DE-TanjaNeural`) y seguimiento docente (**Modo Lehrer**).

- **Link exclusivo para Maite:** https://federicobeck.github.io/deutsch-maite/?u=maite-2026
- **Modo Lehrer (sin PIN):** https://federicobeck.github.io/deutsch-maite/?lehrer=1

## Temas actuales (13 módulos + Mejora Continua)
1. **Modalverben** (`können`, `wollen`, `möchten`, `dürfen`, `sollen`)
2. **Negación: `kein` vs. `nicht`**
3. **Fundamentos y Pronombres** (`du/Sie`, `sein/haben`, `TEKAMOLO`)
4. **Presente (`Präsens`)** (regulares y cambio vocálico)
5. **Imperativo y Verbos Separables**
6. **Perfekt con `haben`** (regulares, `-ieren`/`be-`/`ver-`, irregulares)
7. **Genus & Plural** (`der/die/das` y plurales, sin reloj)
8. **Nominativ** (Cap. 18, cartas reversibles y ejercicios infinitos, sin reloj)
9. **Akkusativ** (Caps. 19–20, cartas "Solo Azules", `Ein Tag in Deutschland` con Spickzettel, sin reloj)
10. **Dativ & `er / es / sie`** (MRMN, 7 preposiciones, verbos A1, pronombres Dativ y reemplazo de sustantivos, sin reloj)
11. **Personalpronomen im Akkusativ** (Cap. 24: `mich/dich/ihn/es/sie/uns/euch/sie/Sie`, `für/ohne` y trampas `anrufen`/`fragen`, sin reloj)
12. **Personalpronomen im Dativ** (Cap. 25: `mir/dir/ihm/ihr/uns/euch/ihnen/Ihnen`, `mit/bei/zu/von`, verbos Dativ y duelos Akk vs. Dat, sin reloj)
13. **Indefinitpronomen** (Cap. 26: `man`, `jemand`/`niemand`, `etwas`/`nichts`, `alles` vs. `alle` y `einer/eins/welche/keiner`, sin reloj)
- **🚀 Mejora Continua** (acceso separado en el header, 84 ejercicios basados en las métricas reales de Maite en `analytics/`)
- **🎲 Charla A1** (acceso separado en el header: dados animados con 11 temas actuales `#2..#12`, filtros por gramática de clase —incl. Cap. 24–26, Dativ, Modales y Perfekt—, frases puente, links directos a cada Spickzettel, *Redemittel* y vocabulario con audio neural)

## Estructura del repositorio
- `index.html`: fuente única de verdad (HTML standalone sin CDN, con CSS utilitario en `<head><style>` y soporte claro/oscuro).
- `audio/`: archivos MP3 neurales (`de-DE-TanjaNeural`).
- `analytics/`: CSVs sincronizados desde Apps Script con el progreso y errores de Maite.
- `scripts/`: extracción de frases, síntesis de audio, sincronización de analíticas y suites de verificación.

## Comandos locales
```bash
# Verificar las 6 suites automáticas
node scripts/verify_all.cjs

# Sincronizar métricas de Maite a analytics/*.csv
node scripts/sync_analytics_csv.cjs

# Extraer frases alemanas y generar audios MP3 faltantes
node scripts/extract_phrases.cjs
uv run --with edge-tts python3 scripts/generate_audio.py
```

## Cómo se actualiza
Cualquier cambio en `index.html` subido con `git push origin main` actualiza automáticamente GitHub Pages sin borrar el historial guardado en el navegador de Maite (`localStorage`).
