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
        "Consulta el directorio de comercios aliados de ORUM y trae el total actual. Úsala SIEMPRE que pregunten por " +
        "comercios (o establecimientos, locales, negocios, tiendas, restaurantes, aliados o sitios), descuentos, beneficios, 2x1, obsequios, categorías, días, o cuántos hay. " +
        "Comercio concreto: pasa su nombre en `nombre`. " +
        "Categoría, tipo o día: pásalos y devuelve los de mayor descuento. " +
        "Si piden 'algunos' o 'unos cuantos', llámala sin filtros y devuelve 5. " +
        "Si piden un número (ej. 10), pásalo en `cantidad` (máx. 15). " +
        "Si piden VER TODOS los comercios, usa verTodos=true y devuelve solo el enlace. " +
        "Responde copiando el resultado TAL CUAL, sin asteriscos ni Markdown. Si dice SIN RESULTADOS, díselo al cliente.",
      inputSchema: z.object({
        tipo: z
          .enum(["descuentos", "2x1", "obsequios", "precios_especiales", "todos"])
          .default("todos")
          .describe("descuentos = solo porcentaje; todos = cualquier beneficio"),
        categoria: z.string().optional().describe("ej. restaurantes, belleza, bares, spa, viajes"),
        nombre: z.string().optional().describe("nombre (o parte) de un comercio concreto"),
        dia: z.string().optional().describe("lunes..domingo, o 'hoy'"),
        verTodos: z.boolean().optional().describe("true SOLO si pide ver todos los comercios / el catálogo completo"),
        cantidad: z.number().optional().describe("cuántos mostrar (5 por defecto, máx. 15)"),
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
