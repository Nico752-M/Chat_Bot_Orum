// member/tools.local.ts — TUS funciones extra del bot ("tools").
//
// Esta carpeta (member/) es TUYA: las actualizaciones (`forjabot update`) NUNCA
// la tocan. Todo lo que definas aquí SOBREVIVE cada actualización, ya conectado
// (a diferencia de editar src/, que el update reemplaza).
//
// Devuelve un objeto { nombreDeLaTool: tool(...) }. Déjalo vacío ({}) para no
// agregar ninguna. Para escribir una sin programar, usa el skill /agregar-tool.
//
// Para agregar una tool, importa los helpers y regrésala:
//   import { tool } from "ai";
//   import { z } from "zod";
//
// `ctx.env` = variables/bindings del bot; `ctx.getConversationId()` = la
// conversación en curso.
import { tool } from "ai";
import { z } from "zod";
import type { MemberToolCtx } from "../src/tools/member";
import { consultarComercios, refrescarDirectorio } from "./comercios";

export function memberTools(ctx: MemberToolCtx): Record<string, unknown> {
  void ctx; // quítalo cuando uses ctx dentro de tus tools
  return {
    consultarComercios: tool({
      description:
        "Consulta el directorio de comercios aliados de ORUM. Úsala SIEMPRE que pregunten por comercios, descuentos, " +
        "2x1, obsequios, categorías o días. Si preguntan por un comercio concreto, pasa su nombre en `nombre` y " +
        "devuelve su beneficio y días. Si NO hay un nombre concreto, devuelve el enlace de la página para que el " +
        "cliente vea todos los comercios. Responde copiando el resultado TAL CUAL, sin agregar asteriscos ni " +
        "Markdown. Si dice SIN RESULTADOS, díselo al cliente.",
      inputSchema: z.object({
        tipo: z
          .enum(["descuentos", "2x1", "obsequios", "precios_especiales", "todos"])
          .default("todos")
          .describe("descuentos = solo porcentaje; todos = cualquier beneficio"),
        categoria: z.string().optional().describe("ej. restaurantes, belleza, bares, spa, viajes"),
        nombre: z.string().optional().describe("nombre (o parte) de un comercio concreto"),
        dia: z.string().optional().describe("lunes..domingo, o 'hoy'"),
      }),
      execute: async (args) => {
        await refrescarDirectorio();
        return consultarComercios(args);
      },
    }),
    // Ejemplo — descomenta, agrega los imports de arriba y adáptalo:
    //
    // estatusPedido: tool({
    //   description: "Consulta el estatus de un pedido por su número de orden.",
    //   inputSchema: z.object({ orden: z.string().describe("número de orden") }),
    //   execute: async ({ orden }) => {
    //     // Tu lógica. Puedes usar ctx.env y ctx.getConversationId().
    //     return `El pedido ${orden} está en preparación.`;
    //   },
    // }),
  };
}
