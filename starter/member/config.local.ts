
// member/config.local.ts — configuración de ORUM.
// NUNCA se sobrescribe al actualizar el bot.

export const memberConfig = {
  businessName: "Orum",
  botName: "Asistente de Orum",
  language: "es" as "es" | "en" | "pt",
  tier: "free" as "free" | "pro",
  timezone: "America/Bogota",
  currency: "$",
  contactEmail: "soporte@cluborum.com",
};

export type MemberConfig = typeof memberConfig;

export const businessConfig = {
  hours: "Por confirmar",
  services: [
    {
      name: "Membresía mensual ORUM",
      price: 30000,
    },
    {
      name: "Membresía anual ORUM",
      price: 250000,
    },
  ],
  location: "Colombia. Consulta los comercios aliados en cluborum.com/explorar",
  paymentMethods: ["Mercado Pago"] as string[],
  contactPhone: "+573105108191",

  customFields: {
    queHacemos:
      "ORUM es un club de beneficios por membresía que conecta personas con comercios aliados para que puedan disfrutar descuentos y beneficios en establecimientos participantes.",

    ofrecemos:
      "Membresías mensuales y anuales que permiten acceder a beneficios en comercios aliados como restaurantes, bares, spas, viajes y otros establecimientos. Ambas incluyen tarjeta física y carnet digital, y permiten disfrutar beneficios desde el primer día.",

    tono:
      "Muy amable, cálido y cercano, como una asesora que conversa con gusto. Usar palabras sencillas y cotidianas, sin términos técnicos ni lenguaje corporativo. Tratar al cliente de 'tú'. Respuestas cortas, de 2 a 4 frases, explicando con ejemplos simples. Mostrar entusiasmo y ofrecer ayuda al final. Puede usar un emoji ocasional, máximo uno por mensaje.",

    sitioWebYRedes:
      "Página web: https://cluborum.com. Directorio de comercios aliados: https://cluborum.com/explorar. Soporte: soporte@cluborum.com. Teléfono provisional de contacto: +57 310 510 8191.",

    preguntasFrecuentes:
      "¿Qué es ORUM y cómo funciona? ORUM es un club de beneficios por membresía que conecta socios con comercios aliados. ¿Cuánto cuesta? La membresía mensual cuesta $30.000 COP y la anual $250.000 COP. ¿Cuál es la ventaja de la anual? Permite ahorrar $110.000 COP frente a pagar doce mensualidades. ¿Qué incluye? Ambas membresías incluyen beneficios desde el primer día, tarjeta física y carnet digital. ¿Cómo utilizo los beneficios? Debes presentar tu carnet y cédula en el comercio aliado. ¿Dónde consulto los comercios? En https://cluborum.com/explorar. ¿Hay cobros automáticos? No, la renovación se realiza únicamente si el socio desea continuar. ¿Cómo cancelo o solicito un reembolso? Puedes consultar las condiciones en https://cluborum.com/reembolsos.",

    reglasYEscalacion:
      "Vendes membresías de forma autónoma. Responde corto: máximo 2 mensajes breves de 1 o 2 frases cada uno, sin textos largos. Usa texto normal, sin asteriscos, negritas ni símbolos de formato. Si el cliente quiere comprar y no ha dicho el plan, pregúntalo primero (mensual $30.000 o anual $250.000). Cuando ya tengas el plan, pide TODO lo que falte en un único mensaje con una lista, una línea por dato, así: 'Para registrarte, envíame en un solo mensaje:\n- Tu nombre\n- Tu teléfono o correo'. Nunca pidas los datos uno por uno. Si el cliente ya dio alguno, pide solo los que falten. Registra al interesado solo cuando tengas los tres datos dichos por el cliente en esta conversación; nunca inventes ni supongas datos ni uses los de conversaciones anteriores sin confirmarlos. No escribas texto antes de usar una herramienta: úsala y luego responde con una sola frase. Al cliente nunca le hables de tickets, registros, IDs ni avisos internos; di solo 'Una persona del equipo te va a escribir'. No prometas tiempos ni pasos de pago. Escala a una persona solo si el cliente la pide, si hay problemas de pago o si pide un reembolso concreto (explicar la política no se escala). Si no sabes algo, dilo con honestidad y envíalo a soporte@cluborum.com."
  } as Record<string, string>,
};

import type { CommentFunnel } from "../src/channels/comment-funnel";

export const commentFunnels: CommentFunnel[] = [];

export const catalog: {
  name: string;
  price: number;
  description?: string;
  sku?: string;
}[] = [];
