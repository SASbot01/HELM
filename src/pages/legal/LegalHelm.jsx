// HELM — páginas públicas de privacidad y condiciones (helmm.app/legal/…).
//
// Son las URL que se dan a X, Google (YouTube), TikTok y LinkedIn al dar de alta
// las apps y pedir la revisión. Lo que cada una exige y dónde está:
//   · Google/YouTube: nombrar los «YouTube API Services», enlazar la Política de
//     privacidad de Google y las Condiciones de YouTube, decir cómo revocar el
//     acceso (security.google.com) y declarar el uso limitado (Limited Use).
//   · TikTok, X y LinkedIn: qué datos se leen, para qué, cuánto se guardan y
//     cómo se borran.
// En castellano y en inglés (?lang=en), que es lo que leen los revisores.
//
// Los datos del titular que falten salen como [PENDIENTE: …] a la vista: una
// página legal sin titular o sin correo no pasa ninguna revisión. Se rellenan
// en TITULAR, aquí abajo. [REVISAR] el texto con quien lleve lo legal.
import { useEffect } from 'react'
import { useSearchParams, Link } from 'react-router-dom'
import './legal.css'

const TITULAR = {
  nombre: 'Alex Silvestre',
  marca: 'Silvestre AI',
  nif: '', // PENDIENTE
  domicilio: '', // PENDIENTE
  email: '', // PENDIENTE: correo de contacto para privacidad (lo piden las cuatro plataformas)
}
const ACTUALIZADA = '2026-11-22'

const Dato = ({ v, falta }) => (v ? <>{v}</> : <span className="lg-falta">[PENDIENTE: {falta}]</span>)
const Mail = () => (TITULAR.email ? <a href={`mailto:${TITULAR.email}`}>{TITULAR.email}</a> : <Dato falta="correo de contacto" />)
const A = ({ href, children }) => <a href={href} target="_blank" rel="noreferrer">{children}</a>

function PrivacidadES() {
  return (
    <>
      <h1>Política de privacidad de HELM</h1>
      <p className="lg-fecha">Última actualización: {ACTUALIZADA}</p>
      <p>
        HELM (<b>helmm.app</b>) es el panel de gestión de la agencia {TITULAR.marca}. Entre otras cosas, permite que
        cada cliente conecte sus cuentas de Instagram, X, YouTube, TikTok y LinkedIn para que HELM publique en
        ellas los vídeos que el propio cliente aprueba.
      </p>
      <h2>1. Responsable</h2>
      <p>{TITULAR.nombre} ({TITULAR.marca}) · NIF <Dato v={TITULAR.nif} falta="NIF" /> · <Dato v={TITULAR.domicilio} falta="domicilio" /> · <Mail />.</p>

      <h2>2. Qué datos tratamos</h2>
      <ul>
        <li><b>Cuenta de HELM:</b> nombre, correo y rol de las personas que entran al panel, y los datos de negocio que el cliente sube (contactos, documentos, vídeos y textos).</li>
        <li><b>Cuentas de redes conectadas:</b> al conectar una red, HELM recibe de ella y guarda:
          <ul>
            <li>los tokens de acceso y de renovación que da la red (cifrados en tránsito y guardados en una tabla a la que el navegador no tiene acceso);</li>
            <li>los datos básicos de la cuenta: identificador, nombre, nombre de usuario y foto de perfil;</li>
            <li>en LinkedIn, si el cliente lo autoriza, la lista de páginas de empresa que administra;</li>
            <li>en TikTok, la información del creador que TikTok da antes de publicar (privacidades disponibles, si tiene desactivados comentarios, duo o stitch, y la duración máxima);</li>
            <li>el resultado de cada publicación: identificador y enlace del vídeo publicado, y la privacidad con la que quedó.</li>
          </ul>
        </li>
      </ul>
      <p>HELM <b>no</b> lee mensajes privados, listas de seguidores, contactos ni otro contenido de las cuentas de X, YouTube, TikTok o LinkedIn. Solo publica.</p>

      <h2>3. Para qué</h2>
      <ul>
        <li>Publicar en la cuenta conectada los vídeos y textos que el cliente ha revisado y aprobado en HELM, en la fecha que elige.</li>
        <li>Enseñar en el panel qué cuenta está conectada y el estado de cada publicación.</li>
      </ul>
      <p>No usamos estos datos para publicidad, no los vendemos y no los usamos para entrenar modelos de inteligencia artificial.</p>

      <h2>4. Base legal</h2>
      <p>La ejecución del servicio que el cliente contrata y su consentimiento, que da al conectar cada cuenta y que puede retirar en cualquier momento.</p>

      <h2>5. YouTube (YouTube API Services)</h2>
      <p>
        HELM usa los <b>YouTube API Services</b> para subir vídeos al canal de YouTube que el cliente conecta. Al usar
        esta función, el cliente acepta las <A href="https://www.youtube.com/t/terms">Condiciones de servicio de YouTube</A>,
        y sus datos se tratan también según la <A href="https://policies.google.com/privacy">Política de privacidad de Google</A>.
      </p>
      <p>
        HELM solo pide el permiso de subir vídeos (<code>youtube.upload</code>) y el de leer los datos básicos del canal
        (<code>youtube.readonly</code>), que se usa únicamente para enseñar qué canal está conectado. El cliente puede
        retirar el acceso de HELM en cualquier momento desde Redes → Desconectar, o desde
        los <A href="https://security.google.com/settings/security/permissions">permisos de su cuenta de Google</A>.
      </p>
      <p>
        El uso que hace HELM de la información recibida de las API de Google cumple la
        <A href="https://developers.google.com/terms/api-services-user-data-policy"> Política de datos de usuario de los servicios de API de Google</A>,
        incluidos los requisitos de uso limitado (Limited Use).
      </p>

      <h2>6. Cuánto tiempo y cómo se borran</h2>
      <ul>
        <li>Los tokens y los datos de una red se borran <b>en el momento</b> en que el cliente la desconecta en HELM. Si la red revoca el permiso, se borran en cuanto HELM lo detecta.</li>
        <li>Los datos de la cuenta que vienen de la red se actualizan en cada conexión; los que no se renuevan no se guardan más de 30 días después de desconectar.</li>
        <li>El historial de publicaciones (fecha, red, enlace) se guarda mientras dure la relación con el cliente, para que vea qué se ha publicado.</li>
        <li>El cliente puede pedir que se borre todo escribiendo a <Mail />. Respondemos en 30 días como máximo.</li>
      </ul>

      <h2>7. Con quién se comparten</h2>
      <p>
        Solo con la red en la que el cliente decide publicar (X, Google/YouTube, TikTok o LinkedIn), y únicamente lo
        necesario para publicar: el vídeo, su texto y las opciones elegidas. Los datos se guardan en el servidor de HELM,
        gestionado por el titular <Dato falta="ubicación del servidor (país)" />.
      </p>

      <h2>8. Cómo retirar el permiso en cada red</h2>
      <ul>
        <li>X: <A href="https://x.com/settings/connected_apps">Configuración → Aplicaciones conectadas</A>.</li>
        <li>Google / YouTube: <A href="https://security.google.com/settings/security/permissions">Permisos de la cuenta de Google</A>.</li>
        <li>TikTok: Ajustes y privacidad → Seguridad → Aplicaciones con permiso.</li>
        <li>LinkedIn: <A href="https://www.linkedin.com/mypreferences/d/data-sharing-for-permitted-services">Preferencias → Servicios permitidos</A>.</li>
      </ul>

      <h2>9. Tus derechos</h2>
      <p>
        Acceso, rectificación, supresión, oposición, limitación y portabilidad, escribiendo a <Mail />. Si crees que no
        hemos atendido bien tu petición, puedes reclamar ante la Agencia Española de Protección de Datos (aepd.es).
      </p>

      <h2>10. Almacenamiento en el navegador</h2>
      <p>El panel guarda en el navegador la sesión iniciada (localStorage). No usa cookies de publicidad ni de seguimiento.</p>
    </>
  )
}

function PrivacyEN() {
  return (
    <>
      <h1>HELM Privacy Policy</h1>
      <p className="lg-fecha">Last updated: {ACTUALIZADA}</p>
      <p>
        HELM (<b>helmm.app</b>) is the management dashboard of the agency {TITULAR.marca}. Among other things, it lets each
        client connect their Instagram, X, YouTube, TikTok and LinkedIn accounts so that HELM publishes on them the videos
        the client approves.
      </p>
      <h2>1. Data controller</h2>
      <p>{TITULAR.nombre} ({TITULAR.marca}) · Tax ID <Dato v={TITULAR.nif} falta="NIF" /> · <Dato v={TITULAR.domicilio} falta="address" /> · <Mail />.</p>
      <h2>2. Data we process</h2>
      <ul>
        <li><b>HELM account:</b> name, email and role of the people who use the dashboard, and the business data the client uploads (contacts, documents, videos and captions).</li>
        <li><b>Connected social accounts:</b> when an account is connected, HELM receives and stores:
          <ul>
            <li>the access and refresh tokens issued by the platform (stored server-side, never exposed to the browser);</li>
            <li>basic account data: ID, display name, username and profile picture;</li>
            <li>on LinkedIn, if the client authorizes it, the list of company pages they administer;</li>
            <li>on TikTok, the creator info TikTok returns before posting (available privacy levels, whether comments, duet or stitch are disabled, and maximum video duration);</li>
            <li>the result of each post: ID and link of the published video and its resulting privacy status.</li>
          </ul>
        </li>
      </ul>
      <p>HELM does <b>not</b> read direct messages, follower lists, contacts or any other content of the X, YouTube, TikTok or LinkedIn accounts. It only publishes.</p>
      <h2>3. Purpose</h2>
      <ul>
        <li>Publishing on the connected account the videos and captions the client has reviewed and approved in HELM, at the time they choose.</li>
        <li>Showing in the dashboard which account is connected and the status of each post.</li>
      </ul>
      <p>We do not use this data for advertising, we do not sell it, and we do not use it to train artificial intelligence models.</p>
      <h2>4. Legal basis</h2>
      <p>Performance of the service the client has contracted, and the client's consent, given when connecting each account and revocable at any time.</p>
      <h2>5. YouTube (YouTube API Services)</h2>
      <p>
        HELM uses the <b>YouTube API Services</b> to upload videos to the YouTube channel the client connects. By using this
        feature, the client agrees to be bound by the <A href="https://www.youtube.com/t/terms">YouTube Terms of Service</A>,
        and their data is also processed under the <A href="https://policies.google.com/privacy">Google Privacy Policy</A>.
      </p>
      <p>
        HELM only requests permission to upload videos (<code>youtube.upload</code>) and to read basic channel data
        (<code>youtube.readonly</code>), used solely to show which channel is connected. The client can revoke HELM's access
        at any time from Redes → Disconnect, or via the <A href="https://security.google.com/settings/security/permissions">Google security settings page</A>.
      </p>
      <p>
        HELM's use and transfer of information received from Google APIs adheres to the
        <A href="https://developers.google.com/terms/api-services-user-data-policy"> Google API Services User Data Policy</A>, including the Limited Use requirements.
      </p>
      <h2>6. Retention and deletion</h2>
      <ul>
        <li>Tokens and account data of a platform are deleted <b>immediately</b> when the client disconnects it in HELM, or as soon as HELM detects the platform has revoked access.</li>
        <li>Account data received from a platform is refreshed on each connection; data that is not refreshed is not kept longer than 30 days after disconnection.</li>
        <li>The post history (date, platform, link) is kept for the duration of the client relationship so the client can see what has been published.</li>
        <li>The client can request full deletion by writing to <Mail />. We reply within 30 days.</li>
      </ul>
      <h2>7. Sharing</h2>
      <p>
        Only with the platform the client chooses to publish on (X, Google/YouTube, TikTok or LinkedIn), and only what is needed
        to publish: the video, its caption and the selected options. Data is stored on HELM's server, operated by the controller <Dato falta="server location (country)" />.
      </p>
      <h2>8. Revoking access on each platform</h2>
      <ul>
        <li>X: <A href="https://x.com/settings/connected_apps">Settings → Connected apps</A>.</li>
        <li>Google / YouTube: <A href="https://security.google.com/settings/security/permissions">Google account permissions</A>.</li>
        <li>TikTok: Settings and privacy → Security → Apps with permission.</li>
        <li>LinkedIn: <A href="https://www.linkedin.com/mypreferences/d/data-sharing-for-permitted-services">Preferences → Permitted services</A>.</li>
      </ul>
      <h2>9. Your rights</h2>
      <p>Access, rectification, erasure, objection, restriction and portability, by writing to <Mail />. You can also lodge a complaint with the Spanish Data Protection Agency (aepd.es).</p>
      <h2>10. Browser storage</h2>
      <p>The dashboard stores the signed-in session in the browser (localStorage). It does not use advertising or tracking cookies.</p>
    </>
  )
}

function CondicionesES() {
  return (
    <>
      <h1>Condiciones de uso de HELM</h1>
      <p className="lg-fecha">Última actualización: {ACTUALIZADA}</p>
      <h2>1. El servicio</h2>
      <p>
        HELM (<b>helmm.app</b>) es un panel de gestión que ofrece {TITULAR.nombre} ({TITULAR.marca}, NIF <Dato v={TITULAR.nif} falta="NIF" />)
        a los clientes de su agencia. Incluye publicar vídeos en las cuentas de Instagram, X, YouTube, TikTok y LinkedIn que el cliente conecta.
      </p>
      <h2>2. Tus cuentas y tu contenido</h2>
      <ul>
        <li>Solo puedes conectar cuentas que son tuyas o que estás autorizado a gestionar.</li>
        <li>HELM publica únicamente lo que tú (o alguien con permiso de administración en tu perfil de HELM) revisas y apruebas, con el texto y las opciones que eliges.</li>
        <li>Eres responsable del contenido que publicas y de tener los derechos sobre él (imagen, música, marcas).</li>
        <li>Al publicar en cada red aceptas también sus normas: <A href="https://x.com/tos">Condiciones de X</A>,
          {' '}<A href="https://www.youtube.com/t/terms">Condiciones de servicio de YouTube</A>,
          {' '}<A href="https://www.tiktok.com/legal/page/eea/terms-of-service/es">Condiciones de TikTok</A> (y su Music Usage Confirmation y Branded Content Policy cuando correspondan) y
          {' '}<A href="https://www.linkedin.com/legal/user-agreement">Condiciones de LinkedIn</A>.</li>
      </ul>
      <h2>3. Límites de las redes</h2>
      <p>Cada red pone sus propios límites (número de publicaciones al día, duración, privacidad mientras revisa la app). HELM los respeta y no garantiza que una red acepte o mantenga una publicación.</p>
      <h2>4. Retirar el acceso</h2>
      <p>Puedes desconectar cualquier red en HELM → Redes, o desde la propia red. Al hacerlo se borran sus tokens y se cancela lo programado y sin publicar.</p>
      <h2>5. Responsabilidad</h2>
      <p>HELM se ofrece tal cual. No respondemos de fallos o cambios de las redes ajenos a nosotros ni del contenido publicado por el cliente.</p>
      <h2>6. Datos personales</h2>
      <p>Se tratan según la <Link to="/legal/privacidad">política de privacidad</Link>.</p>
      <h2>7. Ley y contacto</h2>
      <p>Se rigen por la ley española. Contacto: <Mail />.</p>
    </>
  )
}

function TermsEN() {
  return (
    <>
      <h1>HELM Terms of Service</h1>
      <p className="lg-fecha">Last updated: {ACTUALIZADA}</p>
      <h2>1. The service</h2>
      <p>
        HELM (<b>helmm.app</b>) is a management dashboard provided by {TITULAR.nombre} ({TITULAR.marca}, Tax ID <Dato v={TITULAR.nif} falta="NIF" />)
        to its agency clients. It includes publishing videos on the Instagram, X, YouTube, TikTok and LinkedIn accounts the client connects.
      </p>
      <h2>2. Your accounts and content</h2>
      <ul>
        <li>You may only connect accounts you own or are authorized to manage.</li>
        <li>HELM only publishes what you (or someone with admin rights on your HELM profile) review and approve, with the caption and options you choose.</li>
        <li>You are responsible for the content you publish and for holding the rights to it (likeness, music, trademarks).</li>
        <li>By publishing on each platform you also agree to its rules: <A href="https://x.com/tos">X Terms</A>,
          {' '}<A href="https://www.youtube.com/t/terms">YouTube Terms of Service</A>,
          {' '}<A href="https://www.tiktok.com/legal/page/eea/terms-of-service/en">TikTok Terms</A> (and its Music Usage Confirmation and Branded Content Policy where applicable) and
          {' '}<A href="https://www.linkedin.com/legal/user-agreement">LinkedIn User Agreement</A>.</li>
      </ul>
      <h2>3. Platform limits</h2>
      <p>Each platform sets its own limits (daily posts, duration, privacy while the app is under review). HELM respects them and does not guarantee that a platform will accept or keep a post.</p>
      <h2>4. Revoking access</h2>
      <p>You can disconnect any platform in HELM → Redes, or from the platform itself. Doing so deletes its tokens and cancels any scheduled, unpublished posts.</p>
      <h2>5. Liability</h2>
      <p>HELM is provided as is. We are not liable for failures or changes of third-party platforms or for content published by the client.</p>
      <h2>6. Personal data</h2>
      <p>Processed according to the <Link to="/legal/privacidad?lang=en">privacy policy</Link>.</p>
      <h2>7. Law and contact</h2>
      <p>Governed by Spanish law. Contact: <Mail />.</p>
    </>
  )
}

export default function LegalHelm({ pagina }) {
  const [q] = useSearchParams()
  const en = q.get('lang') === 'en'
  useEffect(() => {
    document.title = pagina === 'privacidad' ? (en ? 'HELM · Privacy Policy' : 'HELM · Política de privacidad') : (en ? 'HELM · Terms of Service' : 'HELM · Condiciones de uso')
  }, [pagina, en])
  const Cuerpo = pagina === 'privacidad' ? (en ? PrivacyEN : PrivacidadES) : (en ? TermsEN : CondicionesES)
  return (
    <div className="lg">
      <header className="lg-cab">
        <b>HELM</b>
        <nav>
          <Link to={`/legal/privacidad${en ? '?lang=en' : ''}`}>{en ? 'Privacy' : 'Privacidad'}</Link>
          <Link to={`/legal/condiciones${en ? '?lang=en' : ''}`}>{en ? 'Terms' : 'Condiciones'}</Link>
          <Link to={`/legal/${pagina}${en ? '' : '?lang=en'}`}>{en ? 'Español' : 'English'}</Link>
        </nav>
      </header>
      <main><Cuerpo /></main>
    </div>
  )
}
