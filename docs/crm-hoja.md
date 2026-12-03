# La hoja de Google de un perfil, copiada en su CRM

Para el cliente que lleva sus leads en una hoja de Google y no la va a dejar.
El primero fue Hugo («En Forma con Hugo», perfil `enformaconhugo`), en
diciembre de 2026. Él sigue trabajando en su hoja y HELM la copia sola en el
CRM del perfil.

- Código: `api/_lib/crm-hoja.js` (la lógica, sin red) y `scripts/crm-hoja-sync.mjs` (lee la hoja y escribe).
- Pruebas: `tests/crm-hoja.test.js`.

## Qué hace

Va en **un solo sentido**, de la hoja a HELM. HELM nunca escribe en la hoja.

| En la hoja | En el CRM de HELM |
|---|---|
| Fila nueva | Contacto nuevo, en el pipeline por defecto |
| Cambia una celda de una fila | Se actualizan los campos que vienen de la hoja |
| La fila no ha cambiado | No se toca, aunque en HELM se haya editado algo |
| Se vacía una celda | No borra lo que HELM ya tenga |
| Desaparece una fila | El contacto se queda. Solo se apunta `custom_fields.hoja.fuera` con la fecha |

- **Qué fila es qué contacto.** Por el correo y, si no hay, por los 9 últimos dígitos del teléfono.
  - Si la persona ya estaba en HELM porque entró por la landing o por Stripe, la fila se engancha a ese contacto. No se duplica.
  - Si se corrige el correo de una fila que tiene teléfono, sigue siendo el mismo contacto.
  - Las filas sin correo ni teléfono válidos no se pasan. Sale un aviso en el log con su número de fila.
- **Si dos filas tienen el mismo correo o teléfono,** manda la de más abajo y la otra sale en los avisos.
- **La hoja manda en lo que trae.** Cuando una fila cambia, sus campos pisan lo que hubiera en HELM.
  - Si en HELM se editó a mano un campo que también está en la hoja, ese cambio dura hasta que se toque esa fila en la hoja.
  - Lo que la hoja no trae, como las subetapas, el responsable o las actividades, no se toca nunca.
- **Etiquetas.** Las de la hoja se suman a las que ya tenía el contacto.
- **Fecha de entrada.** Si una columna va a `created_at` y la fecha es de otro día, el contacto entra con esa fecha. Si es de hoy o no hay fecha, entra con la hora real, como cualquier lead nuevo.
  - Por eso el aviso de leads por WhatsApp de la agencia (`~/helm-ops/whatsapp-avisos`) solo salta con los de hoy y no con el histórico.
- **Notas.** Si varias columnas van a `notes`, cada una entra en una línea como «Título: valor».
- **Columnas sin campo.** Las que no tienen campo asignado se guardan en `custom_fields.hoja.columnas`.
- **Reporte del día.** El disparador `helm_report_crm_event` (migración 130) apunta en el reporte de hoy a quien entra o se mueve a contactado, interesado o venta.
  - En la primera carga, el guion quita del reporte de hoy los eventos que haya generado la propia carga, porque esos leads ya estaban así.
  - Después, un cambio de etapa en la hoja sí cuenta como movimiento del día.

Cada contacto que viene de la hoja lleva en `crm_contacts.custom_fields.hoja`:

```
{ hoja, pestana, clave, fila, huella, vista, columnas, fuera? }
```

La `huella` cambia en cuanto cambia cualquier celda de su fila. Con ella, una
pasada sin cambios no escribe nada.

## Cómo se lee la hoja

Se lee con la cuenta de Google que el perfil ya tiene enlazada en HELM: la de
su agenda, en `user_integrations` con `service='google'`, que ya tiene permiso
`drive.readonly`. No hay claves nuevas ni código dentro de la hoja.

- **Lo único que hace falta:** que esa cuenta pueda ver la hoja. Se comparte con ella como **Lector**.
- **Qué pestaña se baja:** la del `gid`, por el enlace de exportación de `docs.google.com` con el mismo token. `files.export` de la API de Drive solo da la primera pestaña.
- **Cada cuánto:** el cron corre cada 2 minutos en la máquina que sirve HELM.
  - En cada pasada pregunta a Drive la fecha de modificación de la hoja, que es una sola petición pequeña.
  - Solo la baja cuando ha cambiado.
  - Un cambio en la hoja tarda en verse en HELM como mucho 2 minutos, más lo que tarde Google en actualizar esa fecha.

## Configuración

Vive en `clients.config.crm_hoja` del perfil:

```json
{
  "activo": true,
  "hoja": "1WrQqF87raVZAI_ZoahAeJnhaolX44BMMPVCqmUR1RPo",
  "pestana": "1275970549",
  "cabecera": 1,
  "origen": "Hoja de Google",
  "columnas": { "Nombre": "name", "Email": "email", "Teléfono": "phone", "Estado": "status", "Fecha": "created_at", "Notas": "notes" },
  "etapas": { "Llamado": "contacted", "Cliente": "won" }
}
```

- `hoja`: el trozo largo del enlace.
- `pestana`: el número `gid=` del enlace.
- `cabecera`: la fila donde están los títulos.
- `columnas`: título de la columna en la hoja → campo del CRM.
  - Se compara sin acentos ni mayúsculas.
  - Solo valen los campos de la lista `CAMPOS` de `api/_lib/crm-hoja.js`.
- `etapas`: texto de la hoja → clave de etapa del pipeline.
  - Si un texto coincide con el nombre o la clave de una etapa, no hace falta ponerlo.
  - Una etapa que no se reconoce no mueve al contacto y sale en los avisos.
- `origen`: el `source` de los contactos que se crean, si la hoja no trae origen.

Para cambiar la config basta un `update` de `clients.config` que fusione la
clave `crm_hoja`. La siguiente pasada nota el cambio y repasa la hoja entera.

## Comandos

En la máquina principal, desde `/home/s4sf/helm`:

```bash
node --env-file=.env.server scripts/crm-hoja-sync.mjs --perfil enformaconhugo --estructura   # títulos y tipos, sin datos
node --env-file=.env.server scripts/crm-hoja-sync.mjs --perfil enformaconhugo --prueba       # qué haría, sin escribir
node --env-file=.env.server scripts/crm-hoja-sync.mjs --perfil enformaconhugo --forzar       # pasada ya, aunque no haya cambios
```

- **Probar una config antes de guardarla:** `--prueba --conf '<json>'`.
- **Cron:** en las dos máquinas, con `si-principal`, así solo corre en la que sirve HELM:

```
*/2 * * * * /home/s4sf/helm-ops/conmutador/si-principal && cd /home/s4sf/helm && /usr/bin/flock -n /tmp/helm-crm-hoja.lock <node> --env-file=.env.server scripts/crm-hoja-sync.mjs >> /home/s4sf/helm-logs/crm-hoja.log 2>&1 # helm-crm-hoja
```

- **Log:** `~/helm-logs/crm-hoja.log`.
  - Solo escribe cuando hay cambios, avisos nuevos o un error. Un mismo error se repite como mucho una vez por hora.
  - Nunca lleva datos de los leads: solo recuentos y números de fila.
- **Estado entre pasadas:** `~/helm-data/crm-hoja/<perfil>.json`.
  - Guarda solo la última fecha de modificación vista.
  - Si se borra, la siguiente pasada repasa la hoja entera sin duplicar nada.

## Cómo se apaga

- **Para un perfil:** `crm_hoja.activo = false` en `clients.config`. El cron sigue corriendo, pero ya no lo lee.

  ```sql
  update clients set config = jsonb_set(config, '{crm_hoja,activo}', 'false') where slug = 'enformaconhugo';
  ```

- **Del todo:** quitar la línea `# helm-crm-hoja` del crontab en el minipc y en la VPS.
- **Al apagarlo:** los contactos que ya entraron se quedan en el CRM. Para quitarlos, se buscan por `custom_fields->hoja->>hoja`.
- **Si Google revoca el permiso:** sale `ERROR: Google ha revocado el acceso…` en el log. Se arregla volviendo a enlazar Google desde los Ajustes del perfil.
