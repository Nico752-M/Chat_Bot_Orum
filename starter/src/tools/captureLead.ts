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
      "Registra a una persona interesada en una membresía. Úsala SOLO cuando el cliente ya te dijo, con sus propias palabras, su nombre completo, teléfono, cédula, correo electrónico y el plan (mensual o anual). Los datos pueden haber llegado en mensajes separados. Si falta cualquiera, NO la llames: pídele solo el que falta. NUNCA inventes ni supongas ningún dato. No confirma compras ni pagos.",

    inputSchema: z.object({
      name: z.string().describe("Nombre completo que el cliente escribió. Nunca inventado."),
      phone: z.string().describe("Teléfono que el cliente escribió. Nunca inventado."),
      cedula: z.string().describe("Número de cédula que el cliente escribió. Nunca inventado."),
      email: z.string().describe("Correo electrónico que el cliente escribió. Nunca inventado."),
      plan: z.enum(["mensual", "anual"]).describe("Plan que el cliente eligió expresamente"),
      intent: z.string().describe("Qué dijo el cliente que quiere, en pocas palabras"),
      notes: z.string().optional(),
    }),

    execute: async ({ name, phone, cedula, email, plan, intent, notes }) => {
      const convId = getConversationId();
      const db = new Db(env.DB);

      // Anti-invento: el nombre y el contacto deben aparecer en lo que escribió
      // el CLIENTE en esta conversación. Es una consulta a D1: no gasta tokens.
      const history = convId ? await new MessagesRepo(db).lastN(convId, 60) : [];
      const clientText = history
        .filter((m) => m.role === "user")
        .map((m) => m.content)
        .join("\n");
      const textoNorm = norm(clientText);
      const digitos = clientText.replace(/\D/g, "");
      const telDigitos = phone.replace(/\D/g, "");
      const cedDigitos = cedula.replace(/\D/g, "");

      const nombreOk = norm(name)
        .split(/\s+/)
        .filter((p) => p.length >= 3)
        .some((p) => textoNorm.includes(p));
      // Se compara con los últimos 10 dígitos para tolerar el prefijo +57.
      const telefonoOk =
        telDigitos.length >= 7 && digitos.includes(telDigitos.slice(-10));
      const cedulaOk = cedDigitos.length >= 5 && digitos.includes(cedDigitos);
      const correoOk = email.includes("@") && textoNorm.includes(norm(email));

      const faltan = [
        !nombreOk ? "su nombre" : "",
        !telefonoOk ? "su teléfono" : "",
        !cedulaOk ? "su cédula" : "",
        !correoOk ? "su correo" : "",
      ].filter(Boolean);

      if (faltan.length > 0) {
        return {
          error:
            "No registrado: el cliente todavía no ha dado " +
            faltan.join(", ") +
            ". Pídele solo lo que falta, de forma amable. No inventes datos.",
        };
      }

      const leads = new LeadsRepo(db, env);
      const leadId = await leads.create({
        conversationId: convId,
        name,
        contact: phone,
        channelUserId: null,
        intent,
        notes,
        metadata: { plan, cedula, email, telefono: phone },
      });

      // Aviso interno al responsable (nunca llega al cliente).
      if (env.TELEGRAM_BOT_TOKEN && env.OWNER_TELEGRAM_CHAT_ID) {
        await messageOwner(env, {
          heading: `👋 ${name} quiere la membresía ${plan} de ORUM`,
          body: [
            `Ya dejó sus datos para afiliarse:`,
            `📞 ${phone}`,
            `🪪 Cédula ${cedula}`,
            `✉️ ${email}`,
            ``,
            `Está pendiente de que confirmes su pago. Cuando lo veas en el banco, actívale la membresía.`,
          ].join("\n"),
        });
      }

      return {
        leadId,
        message:
          "Registrado. Dile al cliente, en una sola frase corta, que registraste sus datos y que una persona de Orum revisará el pago y continuará con la activación. No digas que el pago fue recibido ni que la membresía está activa. No menciones 'lead', 'ticket' ni IDs, y no prometas tiempos.",
      };
    },
  });
}