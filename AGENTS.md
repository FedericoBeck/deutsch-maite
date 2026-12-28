# AGENTS.md — Deutsch-Studio · Maite (`deutsch-maite`)

## Alcance estricto del workspace
- Este proyecto corresponde **EXCLUSIVAMENTE** a la plataforma de alemán A1 para **Maite** (`FedericoBeck/deutsch-maite`).
- **No leer ni modificar** otros proyectos como `deutsch-studio-pro` o `english-studio`.

## Fuente única de verdad
- `index.html` es la única fuente de verdad (HTML standalone sin CDN; todo el CSS utilitario vive dentro de `<head><style>` y soporta modo claro/oscuro).
- No depender de artefactos externos ni de carpetas fuera de este repositorio. Todas las rutas de `scripts/` son relativas a la raíz del repo.

## URLs clave
- **Link exclusivo para Maite:** `https://federicobeck.github.io/deutsch-maite/?u=maite-2026`
- **Modo Lehrer (sin PIN):** `https://federicobeck.github.io/deutsch-maite/?lehrer=1`
- **Endpoint Apps Script (sin PIN):** `https://script.google.com/macros/s/AKfycby3jUxTLHLShF6Zp-i9IcjlmLJcSh22c_OUNTs3QzMx7kNmfo85-w_WfbZj9El793zi/exec`

## Invariantes obligatorias
- **No cambiar ni romper:** `STORAGE_KEY`, `MAITE_STUDENT_KEY`, `LEHRER_DEVICE_KEY`, `LEHRER_SYNC_URL`, `#btn-lehrer-open`, `#btn-repaso-open`, `#btn-sprechen-open`.
- **Medallas:** mantener al menos las 26 medallas actuales (`BADGES.length >= 26`) para preservar el progreso de Maite.
- **`Mejora Continua`:** siempre debe permanecer fuera de `#topic-switcher` (`isStandalone: true`), accesible desde su botón propio `#btn-repaso-open` en el header.
- **Evolución progresiva de `Charla A1` (`#btn-sprechen-open`):** cada vez que se agreguen capítulos o temas gramaticales nuevos vistos en clase, actualizar `SPRECHEN_TOPICS` (`grammarLinks`, `classPhrases`, `redemittel`) y `SPRECHEN_GRAMMAR_FILTERS` para ir incorporando las nuevas estructuras en la conversación real.
- **Milo 🐱 (tutor socrático):** nunca revelar la respuesta exacta en `miloHint`; dar pistas breves para que Maite deduzca la regla sola.
- **Temas sin reloj (`UNTIMED_TOPICS`):** `genus_plural`, `nominativ`, `akkusativ`, `dativ_pronomen`, `pronomen_akk`, `pronomen_dat`, `indefinitpronomen`, `repaso`.
- **Helpers JS:** no existe `shuffle()` en `index.html`; usar `.slice().sort(() => Math.random() - 0.5)`.
- **Audio y verificación:** `scripts/verify_audio_and_all.cjs` valida el conteo muestreado de audios de Espejo (`beforeEspejoAudio + 54` para 9 temas con Espejo; actualizar ese número si se agrega un nuevo tema con Espejo).
- **GitHub Actions:** el token OAuth local no tiene permiso `workflow`; **nunca** crear archivos en `.github/workflows/`. El template queda en `scripts/sync-analytics.github-workflow.yml`.

## Flujo de trabajo y comandos
1. Editar `index.html`.
2. Si se agregaron frases alemanas nuevas:
   - `node scripts/extract_phrases.cjs`
   - `uv run --with edge-tts python3 scripts/generate_audio.py` (voz `de-DE-TanjaNeural`)
   - Actualizar `AUDIO_KEYS` en `index.html` con las nuevas claves.
3. Validar siempre con:
   - `node scripts/verify_all.cjs`
4. Desplegar a GitHub Pages:
   - `git push origin main`
5. Para descargar métricas nuevas de Maite a `analytics/*.csv`:
   - `node scripts/sync_analytics_csv.cjs`
