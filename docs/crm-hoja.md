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
- **Mismo nombre, sin correo ni teléfono que case.** Por nombre no se engancha nada: sería adivinar.
  - Pasa con los clientes que entraron por Stripe solo con el correo, cuando la hoja solo tiene su teléfono.
  - Sale un aviso con los números de fila.
  - Para engancharlos a mano, se pone en HELM el teléfono de la hoja a ese contacto y, si el duplicado ya entró, se borra. En la siguiente pasada la fila se engancha sola por el teléfono.
- **La hoja manda en lo que trae.** Cuando una fila cambia, sus campos pisan lo que hubiera en HELM.
  - Si en HELM se editó a mano un campo que también está en la hoja, ese cambio dura hasta que se toque esa fila en la hoja.
  - Lo que la hoja no trae, como las subetapas, el responsable o las actividades, no se toca nunca.
- **Hay cinco excepciones:**
  - **Ganado.** Si el contacto está en «Ganado» en HELM y no lo puso la hoja, la hoja no lo baja. Ese «Ganado» viene de una compra por Stripe o de un cambio a mano, y la hoja suele ir por detrás del pago.
    - Sale un aviso con las filas.
    - Si fue la propia hoja la que dijo «ganado» y ahora dice otra cosa, sí manda: se entiende que lo ha corregido.
    - Para saberlo, cada contacto guarda en `custom_fields.hoja.etapa` la última etapa que dijo la hoja.
    - Se apaga con `crm_hoja.protegerGanados = false`, y entonces manda siempre la hoja.
  - **Origen.** El `source` es por dónde entró la primera vez. Si HELM ya tiene uno propio (Stripe, la landing…), la hoja no lo cambia. Solo lo rellena si está vacío o es el de la hoja.
  - **Etiquetas.** Las de la hoja se suman a las que ya tenía el contacto.
  - **Nombre recortado.** Si el nombre de la hoja es solo una parte del que tiene HELM (por ejemplo, la hoja dice «Ana» y Stripe trajo «Ana Ruiz López»), se queda el de HELM y sale un aviso con las filas. Si la hoja trae otro nombre, uno más largo o solo cambia mayúsculas o acentos, manda la hoja.
  - **Mismo teléfono, escrito de otra forma.** Si el número de la hoja es el que ya tiene HELM (los mismos 9 últimos dígitos) y no trae más cifras, no se cambia. Así «612345678» en la hoja no le quita el +34 a «+34 612 345 678» de la landing. Si la hoja trae el país y HELM no, manda la hoja.
- **Teléfonos con país.** Con `crm_hoja.prefijo` (Hugo: `"+34"`), un número de 9 cifras sin país, o con el país pegado sin «+», entra como «+34 612 345 678». Es como lo guarda la landing y lo que necesita el botón de WhatsApp de la ficha, que abre `wa.me` con las cifras tal cual. Los que ya traen «+» o «00», o tienen otra longitud, entran como están.
  - Hay que ponerlo antes de la primera carga. Si se pone después, solo se aplica a las filas que cambien.
- **Fecha de entrada.** Si una columna va a `created_at` y la fecha es de otro día, el contacto entra con esa fecha. Si es de hoy o no hay fecha, entra con la hora real, como cualquier lead nuevo.
  - Por eso el aviso de leads por WhatsApp de la agencia (`~/helm-ops/whatsapp-avisos`) solo salta con los de hoy y no con el histórico.
  - Si varias columnas van a `created_at`, vale la primera que tenga una fecha.
  - **En la primera carga,** una fila sin ninguna fecha ya estaba en la hoja antes de que HELM la leyera, así que no es un lead de hoy. Entra con la fecha de creación de la hoja en Drive y marcada `custom_fields.hoja.sinFecha`, y no avisa.
- **Notas.** Si varias columnas van a `notes`, cada una entra en una línea como «Título: valor».
- **Columnas sin campo.** Las que no tienen campo asignado se guardan con su título en `custom_fields.datos_de_la_hoja`. La pestaña «Info» de la ficha las enseña como el bloque «Datos de la hoja».
- **Reporte del día.** El disparador `helm_report_crm_event` (migración 130) apunta en el reporte de hoy a quien entra o se mueve a contactado, interesado o venta.
  - En la primera carga, el guion quita del reporte de hoy los eventos que haya generado la propia carga, porque esos leads ya estaban así.
  - Después, un cambio de etapa en la hoja sí cuenta como movimiento del día.
- **Historial de movimientos.** El disparador `helm_crm_movimiento` (migración 133) apunta en `crm_movimientos` cada alta y cada cambio de etapa con la hora de ahora. Lo lee Administración comercial.
  - En la primera carga, el guion borra los movimientos que haya dejado la propia carga. Si no, saldrían hoy todas las altas y ventas de la hoja.
  - Si la carga se corta, la siguiente vuelta borra también los de la vuelta anterior: el estado guarda `cargandoDesde`.
  - Después, igual que en el reporte, los cambios de la hoja sí cuentan.

Cada contacto que viene de la hoja lleva en `crm_contacts.custom_fields.hoja`:

```
{ hoja, pestana, clave, fila, huella, vista, etapa?, sinFecha?, fuera? }
```

La `huella` cambia en cuanto cambia cualquier celda de su fila, salvo las
columnas de `ignorar`. Con ella, una pasada sin cambios no escribe nada.

En la pestaña «Info» de la ficha este bloque sale también, como «Hoja», con
estos datos técnicos.

## Cómo se lee la hoja

Se lee con la cuenta de Google que el perfil ya tiene enlazada en HELM: la de
su agenda, en `user_integrations` con `service='google'`, que ya tiene permiso
`drive.readonly`. No hay claves nuevas ni código dentro de la hoja.

- **Lo único que hace falta:** que esa cuenta pueda ver la hoja. Se comparte con ella como **Lector**.
- **Con la cuenta de otro perfil:** también se puede leer con el Google de otro perfil, por ejemplo el de la agencia, si esa cuenta ya ve la hoja. Así se hizo con Hugo: la hoja la ve la cuenta del perfil `silvestre`.
  - Hacen falta dos cosas: `crm_hoja.cuentaGoogle` con el slug de ese perfil y, en `.env.server`, la línea `HELM_CRM_HOJA_PRESTADAS=perfil:cuenta:hoja`. Si hay varias, van separadas por comas.
  - El permiso va en el servidor y atado a esa hoja exacta. La config de un perfil la cambia el administrador de su agencia. Si bastara con ella, cualquier agencia podría apuntar su perfil al Google de otra y bajarse ficheros de su Drive.
  - Pega: si esa cuenta se desenlaza de HELM o Google revoca el permiso, la copia se para (sale el error en el log).
- **Qué pestaña se baja:** la del `gid`, por el enlace de exportación de `docs.google.com` con el mismo token. `files.export` de la API de Drive solo da la primera pestaña.
- **Cada cuánto:** el cron corre cada 2 minutos en la máquina que sirve HELM.
  - En cada pasada pregunta a Drive la fecha de modificación de la hoja, que es una sola petición pequeña.
  - Solo la baja cuando ha cambiado, cuando ha cambiado la config y, además, una vez al día aunque no haya cambiado nada.
  - El repaso diario existe porque hay columnas que la hoja calcula con la fecha, como «Le toca a» en la de Hugo. Cambian solas cada día sin que Drive marque la hoja como modificada. Con el repaso, HELM las tiene al día desde la primera pasada de cada día, poco después de las 00:00.
  - Un cambio en la hoja tarda en verse en HELM como mucho 2 minutos, más lo que tarde Google en actualizar esa fecha.

## Configuración

Vive en `clients.config.crm_hoja` del perfil. La de Hugo:

```json
{
  "activo": true,
  "hoja": "1WrQqF87raVZAI_ZoahAeJnhaolX44BMMPVCqmUR1RPo",
  "pestana": "2096439805",
  "cabecera": 1,
  "cuentaGoogle": "silvestre",
  "origen": "WhatsApp",
  "prefijo": "+34",
  "columnas": {
    "Nombre": "name", "Teléfono": ["phone", "whatsapp"], "Estado": "status", "Fuente": "source",
    "📝 Notas de Hugo": "notes", "Primer contacto": "created_at", "Último mensaje": "created_at"
  },
  "etapas": {
    "Prospectar": "lead", "Posible": "interesado", "Pendiente de pago": "proposal",
    "Asesoría (cliente)": "won", "ExAsesoría": "won"
  },
  "excluir": { "Estado": ["Colaborador"] },
  "vacios": ["Desconocida", "—"],
  "ignorar": ["WhatsApp", "Días sin contacto", "Prioridad", "· Asesorias", "· ExAsesorias", "· Posible", "· Prospectar", "· Pendiente de pago", "· Colaborador@"]
}
```

- `hoja`: el trozo largo del enlace.
- `pestana`: el número `gid=` del enlace. La de Hugo es «📋 Leads». Las demás pestañas de su hoja salen de esa o son otra cosa.
- `cabecera`: la fila donde están los títulos.
- `columnas`: título de la columna en la hoja → campo del CRM.
  - Se compara sin acentos ni mayúsculas.
  - Una columna puede ir a varios campos con una lista, como el teléfono de Hugo a `phone` y `whatsapp`.
  - Solo valen los campos de la lista `CAMPOS` de `api/_lib/crm-hoja.js`.
  - Las columnas que no están aquí ni en `ignorar` van a «Datos de la hoja».
- `etapas`: texto de la hoja → clave de etapa del pipeline.
  - Si un texto coincide con el nombre o la clave de una etapa, no hace falta ponerlo.
  - Una etapa que no se reconoce no mueve al contacto y sale en los avisos.
- `excluir`: filas que no se pasan, por el valor de una columna. Con Hugo, los colaboradores, que no son leads.
- `vacios`: valores que cuentan como celda vacía, como «Desconocida» en la fuente.
- `ignorar`: columnas que ni se guardan ni cuentan para la huella.
  - Por ejemplo «Días sin contacto», que cambia cada día sin que cambie nada de verdad.
  - También el enlace de WhatsApp y las columnas de casillas que la hoja calcula sola.
- `origen`: el `source` de los contactos que se crean, si la hoja no trae origen.
- `cuentaGoogle` (opcional): slug del perfil cuyo Google se usa para leer. Si no se pone, el del propio perfil. Si es otro, tiene que estar permitido en `HELM_CRM_HOJA_PRESTADAS` (ver arriba).
- `protegerGanados` (opcional, `true` si no se pone): que la hoja no baje de «Ganado» a quien no puso ella ahí.
- `prefijo` (opcional): el país de los teléfonos de 9 cifras sin país, como `"+34"`. Sin él, los teléfonos entran como están escritos.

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
  - Guarda la última fecha de modificación vista y, mientras dura la primera carga, `cargando` y `cargandoDesde`. Si la primera carga se corta a medias, la siguiente pasada la sigue tratando como primera carga.
  - Si se borra, la siguiente pasada repasa la hoja entera sin duplicar nada.

## Cómo se apaga

- **Para un perfil:** `crm_hoja.activo = false` en `clients.config`. El cron sigue corriendo, pero ya no lo lee.

  ```sql
  update clients set config = jsonb_set(config, '{crm_hoja,activo}', 'false') where slug = 'enformaconhugo';
  ```

- **Del todo:** quitar la línea `# helm-crm-hoja` del crontab en el minipc y en la VPS.
- **Al apagarlo:** los contactos que ya entraron se quedan en el CRM. Para quitarlos, se buscan por `custom_fields->hoja->>hoja`.
- **Si Google revoca el permiso:** sale `ERROR: Google ha revocado el acceso…` en el log. Se arregla volviendo a enlazar Google desde los Ajustes del perfil que lee la hoja (con Hugo, `silvestre`).
