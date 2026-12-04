// Responde al dueño por WhatsApp con los clientes pendientes y los tickets abiertos.
import type { Env } from "../src/env";
import type { IncomingMessage } from "../src/channels/shared";
import { Db } from "../src/db/client";
import { pickAdapter } from "../src/replies/sender";

type TicketRow = {
  category: string | null;
  summary: string;
  created_at: number;
  display_name: string | null;
  channel: string | null;
  channel_user_id: string | null;
};
type LeadRow = {
  name: string | null;
  contact: string | null;
  intent: string;
  status: string | null;
  notes: string | null;
  created_at: number;
};

function hace(ms: number): string {
  const h = Math.max(0, Math.round((Date.now() - ms) / 3600000));
  return h < 1 ? "hace menos de 1 h" : h < 48 ? `hace ${h} h` : `hace ${Math.round(h / 24)} días`;
}

export async function responderAlDueno(env: Env, msg: IncomingMessage): Promise<void> {
  const texto = (msg.text ?? "").trim();
  if (!texto) return;

  // El comando "confirmado <número>" ya lo procesa index.ts; solo confirmamos.
  if (/^\s*(?:confirmado|confirmar)\s+/i.test(texto)) {
    await enviar(env, msg, "Listo, lo marqué como vendido.");
    return;
  }

  const db = new Db(env.DB);
  const tickets = await db.all<TicketRow>(
    `SELECT t.category, t.summary, t.created_at, c.display_name, c.channel, c.channel_user_id
       FROM tickets t LEFT JOIN conversations c ON c.id = t.conversation_id
      WHERE t.status != 'resolved' ORDER BY t.created_at DESC LIMIT 20`,
  );
  const leads = await db.all<LeadRow>(
    `SELECT name, contact, intent, status, notes, created_at FROM leads
      WHERE status IN ('new','contacted') ORDER BY created_at DESC LIMIT 20`,
  );

  const datosTickets = tickets.length
    ? tickets
        .map(
          (t) =>
            `- ${t.display_name ?? "Sin nombre"} (${t.channel ?? "?"} ${t.channel_user_id ?? ""}) | ${t.category ?? "ayuda"}: ${t.summary} | ${hace(t.created_at)}`,
        )
        .join("\n")
    : "(ninguno)";
  const datosLeads = leads.length
    ? leads
        .map(
          (l) =>
            `- ${l.name ?? "Sin nombre"} ${l.contact ?? ""} | ${l.intent} | estado: ${l.status} | ${l.notes ?? ""} | ${hace(l.created_at)}`,
        )
        .join("\n")
    : "(ninguno)";

  let respuesta: string;
  try {
    const { workModel } = await import("../src/llm/work-model");
    const llm = await workModel(env, "fast", "trabajo");
    const r = await llm.generate({
      system:
        "Eres el asistente del dueño del negocio. Respondes por WhatsApp, en español, corto y en texto plano (sin asteriscos ni markdown). " +
        "Con los datos de abajo, responde lo que el dueño pida: clientes pendientes, quién necesita ayuda, pagos por verificar, o una actualización general. " +
        "Para cada cliente da: nombre, contacto, qué necesita y hace cuánto. Si no hay datos, dilo. No inventes nada.\n\n" +
        `TICKETS ABIERTOS (necesitan ayuda o pago por verificar):\n${datosTickets}\n\n` +
        `CLIENTES NUEVOS / SIN CERRAR:\n${datosLeads}`,
      prompt: texto.slice(0, 500),
      maxOutputTokens: 700,
    });
    respuesta = r.text.replace(/\*+/g, "").trim() || "No pude armar la lista, intenta de nuevo.";
  } catch (e) {
    console.warn("panel-dueno: la IA falló, envío lista simple:", e);
    respuesta = `Tickets abiertos:\n${datosTickets}\n\nClientes sin cerrar:\n${datosLeads}`;
  }
  await enviar(env, msg, respuesta);
}

async function enviar(env: Env, msg: IncomingMessage, text: string): Promise<void> {
  await pickAdapter(msg.channel).sendReply(
    { channel: msg.channel, channelUserId: msg.channelUserId, chunks: [text] },
    env,
  );
}