# Analíticas de Maite (CSV)

Esta carpeta almacena las métricas de aprendizaje de Maite en formato CSV dentro del repositorio para que puedan consultarse fácilmente y usarlas como base para generar ejercicios nuevos.

## Archivos

- **`maite_attempts.csv`**: historial acumulativo y deduplicado de ejercicios (excluye eventos `_system`), ordenado cronológicamente. Conserva datos aunque la ventana de Apps Script devuelva solo los últimos 200 registros.
- **`maite_skills_summary.csv`**: resumen por tema y habilidad (`topic_id`, `skill_id`) ordenado de **menor a mayor precisión** (puntos más flojos primero).
- **`maite_activity.csv`**: eventos del sistema (`visit`, `click`, `reset_activity`), deduplicados y separados de los ejercicios.
- **`maite_overview.csv`**: evolución diaria (1 fila por fecha `YYYY-MM-DD`) con XP, racha, medallas, ingresos, último clic, precisión global y top 3 de habilidades más flojas.

## Sincronización manual (local)

Desde la raíz del repositorio:

```bash
LEHRER_PIN="TU_PIN" node scripts/sync_analytics_csv.cjs
```

También podés guardar tu PIN en un archivo local `.env.local` (ignorado por Git):

```env
LEHRER_PIN=TU_PIN
```

Y luego ejecutar simplemente:

```bash
node scripts/sync_analytics_csv.cjs
```

> Nunca subas tu PIN ni `.env.local` al repositorio.

## Sincronización automática (GitHub Actions)

Dejamos una plantilla lista en [`scripts/sync-analytics.github-workflow.yml`](../scripts/sync-analytics.github-workflow.yml) para actualizar estos CSV automáticamente dos veces por día (00:00 y 12:00 hora Argentina) o de forma manual desde la pestaña **Actions**.

Para activarla:
1. En GitHub, ir a **Settings → Secrets and variables → Actions** y crear un secreto llamado **`LEHRER_PIN`** con el PIN de Google Apps Script.
2. Copiar el contenido de `scripts/sync-analytics.github-workflow.yml` a **`.github/workflows/sync-analytics.yml`** desde la web de GitHub (**Add file → Create new file**), o habilitar el permiso `workflow` en local (`gh auth refresh -s workflow`) y mover el archivo.

Si el secreto todavía no está configurado, el workflow termina limpiamente sin errores ni cambios.

## Exportación rápida desde el navegador

En **Modo Lehrer** (`?lehrer=1`), también hay un botón **📥 Exportar CSV** que descarga `maite_attempts_YYYY-MM-DD.csv` directamente desde el navegador.
