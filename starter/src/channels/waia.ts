// Canal WhatsApp por WAIA Connect — con COEXISTENCIA (el negocio sigue usando su app).
//
// Réplica del diseño de ycloud.ts, adaptada al contrato de WAIA:
//  • Enviar:  POST api.waiaconnect.com/v1/messages con Bearer (`wc_live_…`),
//             `Idempotency-Key` (UUID) y `connectionId` en el cuerpo. `to` va solo
//             con dígitos (sin "+"). Imágenes/PDF/audio/video salientes SOLO por
//             `link` público — WAIA no tiene endpoint de subida (ver media/outbound.ts).
//  • Recibir: sobre `{ id, type, connection, data }`. `type` = `message.received`
//             (mensaje del cliente, formato Meta en `data.message`) o `message.echo`.
//             El media entrante exige el Bearer para bajarse
//             (GET /v1/media/{id}) → lo servimos por un proxy FIRMADO, y Forja
//             transcribe el audio (WAIA no transcribe).
//  • Firma:   X-Connect-Signature-256 = "sha256=" + HMAC-SHA256(secret,
//             "<X-Connect-Timestamp>.<cuerpo crudo>") en hex, con tolerancia de ±5 min
//             (anti-replay).
//  • Dedup:   por el `id` del sobre (`evt_…`), no por el id del mensaje.
//
// COEXISTENCIA: cuando el dueño responde a un cliente DESDE SU APP, WAIA emite
// `message.echo` y `data.message.to` es el cliente. El adapter pausa esa conversación
// (takeover), igual que ycloudOwnerTakeover.
import type { ChannelAdapter, IncomingMessage, OutgoingReply, SendOptions } from "./shared";
import { reportSendFailure } from "./shared";
import type { Env } from "../env";
import { Db } from "../db/client";
import { ConversationsRepo } from "../db/conversations";
import { resolveTakeoverMs } from "../db/settings";

const WAIA_BASE = "https://api.waiaconnect.com/v1";
const MEDIA_TTL_MS = 10 * 60 * 1000; // la URL firmada del proxy vive 10 min
/** Prefijo del channelUserId de clientes sin número: NUNCA se les envía por la API. */
const SIN_NUMERO = "sinnumero:";
const SIG_TOLERANCE_S = 5 * 60; // ±5 min de tolerancia para el timestamp de la firma

interface WaiaMedia {
  id?: string;
  caption?: string;
  mime_type?: string;
  filename?: string;
}

interface WaiaMessage {
  id?: string;
  from?: string; // cliente (en message.received)
  to?: string; // cliente (en message.echo)
  type?: string;
  text?: { body?: string };
  image?: WaiaMedia;
  audio?: WaiaMedia;
  document?: WaiaMedia;
}

interface WaiaContact {
  wa_id?: string;
  profile?: { name?: string };
}

export interface WaiaEnvelope {
  id?: string; // evt_… — clave de dedup
  type?: string; // message.received | message.echo | …
  connection?: unknown;
  data?: {
    message?: WaiaMessage;
    contacts?: WaiaContact[];
  };
}

/** Forma de un objeto para logs: conserva claves, enmascara strings (5 primeros + largo) y omite textos. */
function maskShape(v: unknown, key = "", depth = 0): unknown {
  if (v == null || typeof v !== "object") {
    if (typeof v === "string") {
      if (key === "body" || key === "caption") return `<texto ${v.length}>`;
      return `${v.slice(0, 5)}…(${v.length})`;
    }
    return v;
  }
  if (depth > 4) return "<…>";
  if (Array.isArray(v)) return v.slice(0, 3).map((x) => maskShape(x, key, depth + 1));
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, maskShape(x, k, depth + 1)]));
}

/** Número → solo dígitos, para un channelUserId estable entre recibir y enviar. */
function normPhone(p: string | undefined | null): string {
  return (p ?? "").replace(/[^\d]/g, "");
}

async function hmacHex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Timestamp del header → milisegundos. Acepta segundos o ms (unix) e ISO 8601. */
function timestampToMs(ts: string): number | null {
  const t = ts.trim();
  if (/^\d+$/.test(t)) {
    const n = Number(t);
    return n > 1e12 ? n : n * 1000; // >1e12 ya viene en ms
  }
  const parsed = Date.parse(t);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Verifica la firma del webhook de WAIA. Headers:
 *   X-Connect-Signature-256: sha256=<hex>
 *   X-Connect-Timestamp: <ts>
 * con hex = HMAC-SHA256(secret, "<ts>.<rawBody>"). El timestamp se firma TAL CUAL llegó
 * en el header (no el normalizado). Fail-closed: sin secret/headers, firma mal formada
 * o timestamp fuera de ±5 min → false. Verifica SIEMPRE contra los bytes crudos,
 * antes de parsear el JSON.
 */
export async function verifyWaiaSignature(
  rawBody: string,
  signatureHeader: string | null | undefined,
  timestampHeader: string | null | undefined,
  secret: string | undefined,
  nowMs: number = Date.now(),
): Promise<boolean> {
  if (!secret || !signatureHeader || !timestampHeader) return false;
  const sig = signatureHeader.trim().replace(/^sha256=/i, "").toLowerCase();
  if (!sig) return false;
  const tsMs = timestampToMs(timestampHeader);
  if (tsMs === null || Math.abs(nowMs - tsMs) > SIG_TOLERANCE_S * 1000) return false; // replay
  const expected = await hmacHex(secret, `${timestampHeader.trim()}.${rawBody}`);
  return timingSafeEqual(expected, sig);
}

/** Construye la URL firmada del proxy para un media id (o null si no hay secret/base). */
async function signedMediaUrl(mediaId: string, env: Env, origin: string): Promise<string | null> {
  const secret = env.WAIA_WEBHOOK_SECRET || env.WAIA_API_KEY || "";
  const base = (origin || env.DASHBOARD_BASE_URL || "").replace(/\/$/, "");
  if (!secret || !base) return null;
  const exp = Date.now() + MEDIA_TTL_MS;
  const sig = await hmacHex(secret, `${mediaId}.${exp}`);
  return `${base}/webhooks/waia/media/${encodeURIComponent(mediaId)}?exp=${exp}&sig=${sig}`;
}

/**
 * Sirve el media entrante de WAIA: valida la firma HMAC + expiración, descarga el
 * archivo (`GET /v1/media/<id>` con Bearer) y devuelve los bytes. Público pero firmado —
 * la API key nunca sale del server. Lo usa la ruta GET /webhooks/waia/media/:id.
 */
export async function serveWaiaMedia(
  mediaId: string,
  exp: string | null,
  sig: string | null,
  env: Env,
): Promise<Response> {
  const secret = env.WAIA_WEBHOOK_SECRET || env.WAIA_API_KEY || "";
  const apiKey = env.WAIA_API_KEY;
  if (!secret || !apiKey) return new Response("not configured", { status: 404 });
  const expNum = Number(exp);
  if (!exp || !sig || !Number.isFinite(expNum)) return new Response("bad request", { status: 400 });
  if (Date.now() > expNum) return new Response("expired", { status: 410 });
  const expected = await hmacHex(secret, `${mediaId}.${exp}`);
  if (!timingSafeEqual(expected, sig)) return new Response("bad signature", { status: 403 });

  const res = await fetch(`${WAIA_BASE}/media/${encodeURIComponent(mediaId)}`, {
    headers: { Authorization: `Bearer ${apiKey}` },
  });
  if (!res.ok) return new Response("media download failed", { status: 502 });
  const contentType = res.headers.get("content-type") || "application/octet-stream";
  return new Response(res.body, { status: 200, headers: { "Content-Type": contentType } });
}

/**
 * Convierte un sobre `message.received` en 0..1 mensajes entrantes (texto, imagen,
 * audio, documento). Otros tipos (echo, status, …) devuelven []. `origin` es la base
 * pública del worker, para firmar las URLs de media entrante.
 */
export async function parseWaiaEvent(
  body: WaiaEnvelope,
  env: Env,
  origin: string,
): Promise<IncomingMessage[]> {
  if (body.type && body.type !== "message.received") return [];
  const m = body.data?.message;
  if (!m) return [];
  // Solo un número real. Un identificador tipo "CO.1349…" (BSUID) NO se convierte a dígitos:
  // inventaría un teléfono y la respuesta iría a un destino equivocado.
  const from = /^[+\d\s()-]+$/.test(m.from ?? "") ? normPhone(m.from) : "";
  if (!from) {
    // Sin 'from' numérico (p. ej. cliente con nombre de usuario). Se registra la FORMA del
    // evento para ver dónde viene el identificador: nombres de campo + valor enmascarado
    // (primeros 5 caracteres y largo). Nunca el texto del cliente ni números completos.
    console.warn(
      "waia drop: mensaje sin 'from' utilizable",
      JSON.stringify({
        evType: body.type,
        msgType: m.type,
        message: maskShape(m),
        contacts: maskShape(body.data?.contacts),
        dataKeys: Object.keys(body.data ?? {}),
      }),
    );
    return [];
  }

  let text: string | undefined;
  let audioUrl: string | undefined;
  let imageUrl: string | undefined;
  let fileUrl: string | undefined;

  if (m.type === "text") {
    text = m.text?.body || undefined;
  } else if (m.type === "image" && m.image?.id) {
    imageUrl = (await signedMediaUrl(m.image.id, env, origin)) ?? undefined;
    text = m.image.caption || undefined;
  } else if (m.type === "audio" && m.audio?.id) {
    audioUrl = (await signedMediaUrl(m.audio.id, env, origin)) ?? undefined;
  } else if (m.type === "document" && m.document?.id) {
    // Documento/PDF: el bot no lo lee, pero se archiva y escala a una persona.
    fileUrl = (await signedMediaUrl(m.document.id, env, origin)) ?? undefined;
    text = m.document.caption || undefined;
  } else {
        console.warn("waia drop: tipo no soportado", JSON.stringify({ msgType: m.type }));
    return [];
  }

  if (!text && !audioUrl && !imageUrl && !fileUrl) return [];

  console.log(
    "waia in:",
    JSON.stringify({ from, type: m.type, hasText: !!text, hasAudio: !!audioUrl, hasImage: !!imageUrl, hasFile: !!fileUrl }),
  );

  return [
    {
      channel: "waia",
      channelUserId: from,
      displayName: body.data?.contacts?.[0]?.profile?.name || undefined,
      text,
      audioUrl,
      imageUrl,
      fileUrl,
      fileName: m.document?.filename,
      fileMime: m.document?.mime_type,
      isOwnerMessage: false,
      receivedAt: Date.now(),
      rawPayload: body,
      // WAIA deduplica por el id del sobre (evt_…); el del mensaje es el respaldo.
      providerMessageId: body.id || m.id,
    },
  ];
}

/**
 * Cliente SIN número (nombre de usuario): solo se intenta mandarle la bienvenida. Se guarda el mensaje en una conversación PAUSADA (se ve en el panel) y se
 * avisa al dueño para que responda desde la app de WhatsApp Business. Devuelve true si guardó.
 */
export async function waiaGuardarSinNumero(body: WaiaEnvelope, env: Env): Promise<boolean> {
  if (body.type && body.type !== "message.received") return false;
  const m = body.data?.message as (WaiaMessage & Record<string, unknown>) | undefined;
  if (!m) return false;
  if (/^[+\d\s()-]+$/.test(m.from ?? "") && normPhone(m.from)) return false; // sí trae número
  const db = new Db(env.DB);
  if (body.id) {
    const { seenBefore } = await import("../db/dedup");
    if (await seenBefore(db, body.id)) return true; // reenvío duplicado
  }
  const c = body.data?.contacts?.[0] as Record<string, unknown> | undefined;
  const cand = [m.from, m.from_user_id, m.user_id, c?.user_id, c?.wa_id, c?.username].find(
    (v) => typeof v === "string" && v.trim(),
  ) as string | undefined;
  const userId = `${SIN_NUMERO}${cand ? cand.trim() : (body.id ?? crypto.randomUUID())}`;
  const nombre = (c?.profile as { name?: string } | undefined)?.name;
  const convs = new ConversationsRepo(db);
  const conv = await convs.getOrCreate("waia", userId, nombre);
  await convs.setPausedUntil(conv.id, Date.now() + 365 * 24 * 3600_000);
  const texto = m.text?.body?.trim() || `[${m.type ?? "mensaje"}]`;
  const { MessagesRepo } = await import("../db/messages");
  await new MessagesRepo(db).append(conv.id, "user", texto);
  const { messageOwner } = await import("../tools/handoffHuman");
  await messageOwner(env, {
    heading: "💬 Escribió un cliente sin número",
    body:
      `${nombre ? nombre + ": " : ""}${texto.slice(0, 200)}\n\n` +
      "Usa nombre de usuario. Revisa el chat en la app de WhatsApp Business y sigue la conversación desde ahí.",
  }).catch((e) => console.warn("waia sin número: aviso falló:", e));
  await saludarSinNumero(env, cand, conv.id);
  console.warn("waia sin número: guardado y avisado", JSON.stringify({ conv: conv.id }));
  return true;
}

// Misma bienvenida de member/config.local.ts.
const BIENVENIDA = [
  "Hola! ✨ Con ORUM puedes ahorrar cuando sales a comer, te haces las uñas o haces tus actividades normales del día a día en comercios aliados de Tuluá. La membresía cuesta $30.000 al mes. Para usarla, presentas tu tarjeta ORUM en el comercio aliado y recibes el beneficio que ofrece:\n• Descuentos del 10% al 50%\n• 2x1 en algunos productos\n• Regalos y cortesías\n• Precios especiales por tener la membresía de ORUM\nRecuerda verificar el beneficio de cada comercio en https://cluborum.com/explorar",
  "¿Con qué te ayudamos hoy?\n• Ver beneficios\n• Comprar membresía\n• Tengo una duda\n• Renovar membresía",
];

/** BSUID de Meta (p. ej. "CO.1349…"): país, punto y alfanuméricos. Se usa completo. */
const BSUID_RE = /^[A-Z]{2}\.(ENT\.)?[A-Za-z0-9]{1,128}$/;

/**
 * Manda la bienvenida a un cliente sin número. En la API de Meta se le escribe con
 * `recipient` = BSUID y SIN `to`. WAIA no lo documenta: si lo rechaza, no se envía nada y
 * el log "waia bienvenida sin número" deja el código y el motivo.
 */
async function saludarSinNumero(env: Env, bsuid: string | undefined, convId: string): Promise<void> {
  if (!bsuid || !BSUID_RE.test(bsuid) || !env.WAIA_API_KEY || !env.WAIA_CONNECTION_ID) return;
  const { MessagesRepo } = await import("../db/messages");
  const msgs = new MessagesRepo(new Db(env.DB));
  if ((await msgs.lastN(convId, 20)).some((x) => x.role === "assistant")) return; // ya se saludó
  for (const body of BIENVENIDA) {
    try {
      const res = await fetch(`${WAIA_BASE}/messages`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${env.WAIA_API_KEY}`,
          "Idempotency-Key": crypto.randomUUID(),
        },
        body: JSON.stringify({ connectionId: env.WAIA_CONNECTION_ID, recipient: bsuid, type: "text", text: { body } }),
      });
      const detalle = (await res.text().catch(() => "")).slice(0, 300);
      console.warn("waia bienvenida sin número:", JSON.stringify({ status: res.status, ok: res.ok, detalle }));
      if (!res.ok) return;
      await msgs.append(convId, "assistant", body);
    } catch (e) {
      console.warn("waia bienvenida sin número: error de red", e);
      return;
    }
  }
}

/**
 * COEXISTENCIA. Evento `message.echo`: el dueño respondió a un cliente DESDE SU APP de
 * WhatsApp Business. Pausa esa conversación (takeover), igual que el panel — para que el
 * bot no responda encima. El cliente es `data.message.to`. Devuelve true si pausó.
 */
export async function waiaOwnerTakeover(body: WaiaEnvelope, env: Env): Promise<boolean> {
  if (body.type !== "message.echo") return false;
  const phone = normPhone(body.data?.message?.to);
    if (!phone) {
    console.warn("waia echo drop: sin 'to'", JSON.stringify({ msgKeys: Object.keys(body.data?.message ?? {}) }));
    return false;
  }
  const convs = new ConversationsRepo(new Db(env.DB));
  const conv = await convs.getOrCreate("waia", phone, body.data?.contacts?.[0]?.profile?.name);
  await convs.setPausedUntil(conv.id, Date.now() + (await resolveTakeoverMs(env)));
  await registrarEcoDelDueno(body, env, conv.id).catch((e) => console.warn("waia echo:", e));
  console.log("waia coexistence: owner replied from app → paused", JSON.stringify({ phone }));
  return true;
}

// Frases con las que el dueño le confirma el pago al cliente (se comparan sin tildes ni mayúsculas).
const CONFIRMA_RE =
  /pago\s+(confirmado|recibido|verificado|aprobado)|(recibimos|confirmamos|verificamos)\s+(tu|su|el)\s+pago|membresia\s+(ya\s+)?(esta\s+)?activ|ya\s+(quedo|esta)\s+(activ|confirmad)/;
// Si el mensaje trae alguna negación, NO se confirma (evita "aún no vemos tu pago").
const NIEGA_RE = /\b(no|aun no|todavia no|falta|pendiente|sin)\b/;

/** Decide con IA si el mensaje del dueño confirma un pago o activa/renueva una membresía, sin importar las palabras. Si la IA falla, usa las frases fijas. */
async function duenoConfirmaPago(text: string, env: Env): Promise<boolean> {
  try {
    const { workModel } = await import("../llm/work-model");
    const llm = await workModel(env, "fast", "trabajo");
    const r = await llm.generate({
      system:
        "Eres un clasificador. Recibes un mensaje que el dueño de ORUM le escribió a un cliente por WhatsApp. " +
        "Responde SOLO una palabra: SI si el mensaje confirma que el pago ya fue recibido o verificado, " +
        "o que la membresía quedó activada o renovada, o que se activará o renovará porque el pago ya se confirmó. " +
        "Responde NO en cualquier otro caso: pide el comprobante, dice que aún no ve el pago, pide datos, saluda o es otra cosa.",
      prompt: text.slice(0, 600),
      maxOutputTokens: 5,
    });
    const r1 = r.text.trim().toUpperCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    return r1.startsWith("SI");
  } catch (e) {
    console.warn("waia: clasificador de confirmación falló, uso frases fijas:", e);
    const t = text.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    return CONFIRMA_RE.test(t) && !NIEGA_RE.test(t);
  }
}

/** Guarda lo que el dueño escribió desde su app y, si confirma el pago, marca el lead como 'sold'. */
async function registrarEcoDelDueno(body: WaiaEnvelope, env: Env, convId: string): Promise<void> {
  const text = (body.data?.message?.text?.body ?? "").trim();
  if (!text) return;
  const db = new Db(env.DB);
  const { MessagesRepo } = await import("../db/messages");
  const msgs = new MessagesRepo(db);
  // Si WAIA devuelve como eco lo que mandó el propio bot, no se guarda como del dueño.
  const recientes = await msgs.lastN(convId, 8);
  if (text.length >= 10 && recientes.some((m) => m.role === "assistant" && m.content.includes(text))) return;
  await msgs.append(convId, "owner", text);
  if (await duenoConfirmaPago(text, env)) {
    const { LeadsRepo } = await import("../db/leads");
    await new LeadsRepo(db).markSoldByConversation(convId);
  }
}

/** POST /v1/messages con auth, Idempotency-Key y connectionId. `to` ya va en dígitos. */
function postMessage(env: Env, to: string, payload: Record<string, unknown>): Promise<Response> {
  if (to.startsWith(SIN_NUMERO)) throw new Error("WAIA: cliente sin número, no se puede responder por la API.");
  return fetch(`${WAIA_BASE}/messages`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${env.WAIA_API_KEY}`,
      "Idempotency-Key": crypto.randomUUID(),
    },
    body: JSON.stringify({ connectionId: env.WAIA_CONNECTION_ID, to: normPhone(to), ...payload }),
  });
}

export const waiaAdapter: ChannelAdapter = {
  // Existe por la interfaz ChannelAdapter; la ruta /webhooks/waia usa
  // parseWaiaEvent directamente (y desvía los echoes a waiaOwnerTakeover).
  async parseIncoming(request: Request, env: Env): Promise<IncomingMessage> {
    const body = (await request.json()) as WaiaEnvelope;
    const origin = new URL(request.url).origin;
    const [first] = await parseWaiaEvent(body, env, origin);
    if (!first) throw new Error("waia webhook sin mensaje procesable");
    return first;
  },

  async sendReply(reply: OutgoingReply, env: Env, opts?: SendOptions): Promise<void> {
    if (!env.WAIA_API_KEY || !env.WAIA_CONNECTION_ID) {
      throw new Error("WAIA: falta WAIA_API_KEY o WAIA_CONNECTION_ID.");
    }
    for (let i = 0; i < reply.chunks.length; i++) {
      const delay = i === 0 ? 0 : reply.interChunkDelayMs ?? 1000;
      if (delay > 0) await new Promise((r) => setTimeout(r, delay));
      const res = await postMessage(env, reply.channelUserId, {
        type: "text",
        text: { body: reply.chunks[i] },
      });
      // Fuera de la ventana de 24h Meta rechaza texto libre (pide plantilla HSM):
      // logéalo con el cuerpo para ver el motivo exacto, no lo tragues en
      // silencio. En strict además lanza para que la app pinte el motivo.
      if (!res.ok) await reportSendFailure("waia sendReply", res, opts);
    }
    // Galería: cada archivo va como mensaje propio DESPUÉS del texto. WAIA solo
    // acepta media saliente por `link` público (no hay subida de archivos).
    for (const m of reply.media ?? []) {
      const caption = m.caption ? { caption: m.caption } : {};
      const payload =
        m.kind === "image"
          ? { type: "image", image: { link: m.url, ...caption } }
          : m.kind === "video"
            ? { type: "video", video: { link: m.url, ...caption } }
            : m.kind === "file"
              ? { type: "document", document: { link: m.url, ...(m.filename ? { filename: m.filename } : {}), ...caption } }
              : { type: "audio", audio: { link: m.url } };
      const res = await postMessage(env, reply.channelUserId, payload);
      if (!res.ok) await reportSendFailure("waia media send", res, opts);
    }
  },
};

// Envío de PLANTILLA HSM por WAIA (para reenganchar fuera de la ventana de 24h).
// Referencia por nombre + idioma (igual que la Cloud API). `bodyParams` llena
// {{1}}, {{2}}… en orden; la convención de Forja es {{1}} = nombre del cliente.
// OJO: en WAIA `language` es un string ("es"), no `{ code }` como en YCloud.
export async function sendWaiaTemplate(
  env: Env,
  to: string,
  name: string,
  lang: string,
  bodyParams: string[] = [],
): Promise<void> {
  if (!env.WAIA_API_KEY || !env.WAIA_CONNECTION_ID) {
    throw new Error("WAIA: falta WAIA_API_KEY o WAIA_CONNECTION_ID.");
  }
  const components = bodyParams.length
    ? [{ type: "body", parameters: bodyParams.map((t) => ({ type: "text", text: t })) }]
    : [];
  const res = await postMessage(env, to, {
    type: "template",
    template: {
      name,
      language: lang || "es",
      ...(components.length ? { components } : {}),
    },
  });
  if (!res.ok) {
    const errBody = await res.text().catch(() => "");
    throw new Error(`waia template ${res.status}: ${errBody}`);
  }
}