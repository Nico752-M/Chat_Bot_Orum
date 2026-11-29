import { tool } from "ai";
import { z } from "zod";
import type { Env } from "../env";
import { Db } from "../db/client";
import { LeadsRepo } from "../db/leads";
import { MessagesRepo } from "../db/messages";
import { messageOwner } from "./handoffHuman";

// Minúsculas y sin tildes, para comparar lo que escribió el cliente.
const norm = (s: string) =>
  s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();

export function captureLeadTool(
  env: Env,
  getConversationId: () => string | null,
) {
  return tool({
    description:
      "Registra a una persona interesada en una membresía. Úsala SOLO cuando el cliente ya te dijo, con sus propias palabras, su nombre, un teléfono o correo y el plan (mensual o anual). Si falta cualquiera, NO la llames: pregúntaselo. NUNCA inventes ni supongas ningún dato. No confirma compras ni pagos.",

    inputSchema: z.object({
      name: z.string().describe("Nombre que el cliente escribió. Nunca inventado."),
      contact: z.string().describe("Teléfono o correo que el cliente escribió. Nunca inventado."),
      plan: z.enum(["mensual", "anual"]).describe("Plan que el cliente eligió expresamente"),
      intent: z.string().describe("Qué dijo el cliente que quiere, en pocas palabras"),
      notes: z.string().optional(),
    }),

    execute: async ({ name, contact, plan, intent, notes }) => {
      const convId = getConversationId();
      const db = new Db(env.DB);

      // Anti-invento: el nombre y el contacto deben aparecer en lo que escribió
      // el CLIENTE en esta conversación. Es una consulta a D1: no gasta tokens.
      const history = convId ? await new MessagesRepo(db).lastN(convId, 30) : [];
      const clientText = history
        .filter((m) => m.role === "user")
        .map((m) => m.content)
        .join("\n");
      const textoNorm = norm(clientText);
      const digitos = clientText.replace(/\D/g, "");
      const contactDigitos = contact.replace(/\D/g, "");

      const contactoOk = contact.includes("@")
        ? textoNorm.includes(norm(contact))
        : contactDigitos.length >= 7 && digitos.includes(contactDigitos);
      const nombreOk = norm(name)
        .split(/\s+/)
        .filter((p) => p.length >= 3)
        .some((p) => textoNorm.includes(p));

      if (!nombreOk || !contactoOk) {
        return {
          error:
            "No registrado: el cliente todavía no ha dado " +
            [!nombreOk ? "su nombre" : "", !contactoOk ? "un teléfono o correo" : ""]
              .filter(Boolean)
              .join(" ni ") +
            ". Pídeselo amablemente (un dato por mensaje). No inventes datos.",
        };
      }

      const leads = new LeadsRepo(db, env);
      const leadId = await leads.create({
        conversationId: convId,
        name,
        contact,
        channelUserId: null,
        intent,
        notes,
        metadata: { plan },
      });

      // Aviso interno al responsable (nunca llega al cliente).
      if (env.TELEGRAM_BOT_TOKEN && env.OWNER_TELEGRAM_CHAT_ID) {
        await messageOwner(env, {
          heading: "Nuevo interesado en ORUM",
          body: [
            `Nombre: ${name}`,
            `Contacto: ${contact}`,
            `Plan: ${plan}`,
            `Interés: ${intent}`,
            `Lead ID: ${leadId}`,
          ].join("\n"),
        });
      }

      return {
        leadId,
        message:
          "Registrado. Dile al cliente, en una sola frase corta, que una persona del equipo lo contactará. No menciones 'lead', 'ticket' ni IDs, y no prometas tiempos ni pasos que no estén confirmados.",
      };
    },
  });
}