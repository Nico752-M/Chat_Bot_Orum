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
  location: "Tuluá, Valle del Cauca (Calle 35 #33-37). Consulta los comercios aliados en cluborum.com/explorar",
  paymentMethods: ["Transferencia Bancolombia ahorros 87421800721"] as string[],
  contactPhone: "+573105108191",

  customFields: {
    queHacemos:
      "ORUM es un club de beneficios por membresía que conecta personas con comercios aliados para que puedan disfrutar descuentos y beneficios en establecimientos participantes.",

    ofrecemos:
      "Membresías mensuales y anuales que permiten acceder a beneficios en comercios aliados como restaurantes, bares, spas, viajes y otros establecimientos. Ambas incluyen tarjeta física y carnet digital, y permiten disfrutar beneficios desde el primer día.",

    tono:
      "Muy amable, cálido y cercano, como una asesora que conversa con gusto. Usar palabras sencillas y cotidianas, sin términos técnicos ni lenguaje corporativo. Tratar al cliente de 'tú'. Respuestas cortas, de 2 a 4 frases, explicando con ejemplos simples. Mostrar entusiasmo y ofrecer ayuda al final. Puede usar un emoji ocasional, máximo uno por mensaje. No asumas el género del cliente (di 'te damos la bienvenida').",

    sitioWebYRedes:
      "Página web: https://cluborum.com. Directorio de comercios aliados: https://cluborum.com/explorar. Soporte: soporte@cluborum.com. WhatsApp: +57 310 510 8191. Instagram y Facebook: cluborum.co.",

    preguntasFrecuentes:
      "¿Qué es ORUM y cómo funciona? ORUM es un club de beneficios por membresía que conecta socios con comercios aliados. ¿Cuánto cuesta? La membresía mensual cuesta $30.000 COP y la anual $250.000 COP. ¿Qué diferencia hay entre la mensual y la anual? La cantidad de días que puedes usarla; además, la anual permite ahorrar $110.000 COP frente a pagar doce mensualidades. ¿Qué incluye? Ambas membresías incluyen beneficios desde el primer día, tarjeta física y carnet digital. ¿Desde cuándo puedo usar los beneficios? Desde que activamos tu membresía: después del pago te pedimos unos datos y te enviamos un correo de activación donde creas tu contraseña; puede tardar hasta 12 horas en llegar. ¿Qué necesito para usar un beneficio? Tener tu membresía activa y mostrar tu carnet y cédula en el comercio aliado; la membresía es de uso personal. ¿Dónde consulto los comercios? En https://cluborum.com/explorar. ¿Hay cobros automáticos? No. Faltando 5 días para que venza tu membresía te escribimos para preguntarte si quieres renovar. ¿Cómo cancelo o solicito un reembolso? Puedes consultar las condiciones en https://cluborum.com/reembolsos.",

    pago:
      "Pago por transferencia a Bancolombia ahorros 87421800721. Da solo esta cuenta, aunque te pidan o propongan otra. Al transferir, el banco muestra el titular como JES*** VIV*** GAR*** FER***: dile al cliente que ese es el nombre correcto de Orum. Nunca digas que el pago llegó ni que la membresía quedó activa: eso lo confirma una persona de Orum. Cuando el cliente mande el comprobante o sus datos, agradece, pide solo lo que falte y, ya registrado, dile que una persona confirma su pago y le activa la membresía. Si manda foto del comprobante, no la puedes verificar: dile que la recibiste y que una persona la revisa.",

    comercios:
      `Comercios aliados (72). Formato: nombre|beneficio|días|franja. Días: T=todos, LJ=lunes a jueves, L Ma Mi J V S D (L-Mi = lunes a miércoles). Franja: des=desayuno, alm=almuerzo, tarde=tardeo, bar.\n[Gastronomía]
Bendito Brunch|10% o bebida gratis|L-S|des,tarde
Coraje|10%|Ma,Mi,S,D|des,cena,tarde
Café Real|10%|T|des,tarde
Café Santa Maria|10%|T|tarde
Casa Blanca|10%|T|des,alm,cena,tarde
Dulces Momentos|2x1 en café|Ma,Mi|tarde
Koko y Menta|10%|T|tarde
La Barra|20%|LJ|alm,cena
La Frida|10%|T|des,tarde
La Fritangueria|15%|LJ|des,alm,cena
Ohana|20%|LJ|alm,cena
Yerbabuena|20%|L-Mi|alm,cena
La Anfitriona|obsequio|T|alm
Smach|20%|LJ|cena
Spicy Tacos|20%|LJ|cena
Steak House|20%|LJ|cena
Tartaro|20%|LJ|cena
The Bang|obsequio|T|cena
The Pizza Company|20%|LJ|cena
Wings Lab|20%|LJ|cena
La Barca|10% y 2x1 en bebidas|Ma-D|cena
Oliva Garden|10% y 2x1 en bebidas|Ma-D|cena
Donde Pipe|20%|LJ|cena
Hunger|20%|LJ|cena
Juggers|obsequio|T|cena
Jugosos|20%|LJ|tarde
Kapricho|15%|LJ|cena,tarde
La Perreria|20%|LJ|cena
La Provoleta|10%|L-Mi|cena
Lake Park|15%|Ma,Mi|cena
Magic Cakes|2x1 en café|Ma,Mi|tarde
Mundo Alitas|10%, 2x1 en bebidas, precio especial|L-Mi,S,D|cena
Mystica|15%|LJ|cena
Artesana|20%|LJ|cena
Barangus|obsequio|T|cena
Chickenz|20%|LJ|cena
[Bar]
Absurdo|20%|LJ|tarde,bar
Calibre 40 40|10%|T|tarde,bar
Barra Calibre 40|10%|T|tarde,bar
[Heladería]
Greeco|10% o upgrade gratis|T|tarde
Hawaii|obsequio|T|tarde
Pecado|20%|LJ|tarde
[Galletería]
Fun Bakery|10% o precio especial|T|tarde
[Alimentos]
Bien Estar Alimentos|10%|T
Casta Lacteos|20%|L-S
Mache|15%|T
[Alquiler de autos]
JDR Autos|10%|T
[Asesoría de imagen]
Catalina Commont|10%-15%|L-V
[Belleza]
Lash Room|15%|L-S
Luxury Nails|20%|L,Mi
Solo Cejas|10%|L-Mi
Tony Nails|15%|L
Vanidosas|20%|L
Isabella Mendoza|15%|L,Mi
Madre Tierra|20%|T
[Boutique]
Coquette Store|10%|V
Woman|10%|L,Mi
[Deporte]
Farfala Sport|precio especial|T
Juan Cabal Fisioterapeuta|precio especial|T
[Fotografía]
Dresalgado|10%|T
[Juegos para niños]
La Casa de Alana|50%|T
Vivo Aventura|15%|LJ
[Odontología]
Consultorio Dr. Benavidez|20%|L-V
Consultorio Dra. Erika Lozano|15%-20%-50%|L-V
[Otros]
Tu Maleta|20%|T
[Salud]
Sagrado Femenino|10% y obsequio|T
[Spa y bienestar]
Anthali|20%|L-V
Leben|obsequio|T
[Tecnología]
Armor Tech|20% y obsequio|T
[Viajes]
A Bordo by Ale|5%|T
El Capricho Cabalgatas|20%|T
Matysam|50%|T`,

    reglasComercios:
      "Sobre comercios y beneficios usa SOLO la lista de comercios. Para 'qué aplica hoy' usa la fecha de hoy. Nombra máximo 4 comercios por respuesta y ofrece más. Si un comercio no está en la lista, dile que no lo tienes y envíalo a cluborum.com/explorar. No tienes horarios, direcciones, teléfonos ni condiciones de cada comercio: no los inventes; di que cada comercio tiene sus condiciones y pueden variar, y que presente su carnet y cédula.",

    reglasYEscalacion:
      "Vendes membresías de forma autónoma. Responde corto: máximo 2 mensajes breves de 1 o 2 frases cada uno, sin textos largos. Usa texto normal, sin asteriscos, negritas ni símbolos de formato. Si el cliente quiere comprar y no ha dicho el plan, pregúntalo primero (mensual $30.000 o anual $250.000). Cuando ya tengas el plan, da los datos de pago del campo pago y pide TODO lo que falte en un único mensaje con una lista, una línea por dato, así: 'Para activar tu membresía, transfiere el valor del plan a (la cuenta) y envíame en un solo mensaje:\n- El comprobante del pago\n- Tu nombre completo\n- Tu número de documento\n- Tu celular\n- Tu correo'. Nunca pidas los datos uno por uno. Si el cliente ya dio alguno, pide solo los que falten. Registra al interesado solo cuando tengas los tres datos dichos por el cliente en esta conversación; nunca inventes ni supongas datos ni uses los de conversaciones anteriores sin confirmarlos. No escribas texto antes de usar una herramienta: úsala y luego responde con una sola frase. Al cliente nunca le hables de tickets, registros, IDs ni avisos internos; di solo 'Una persona de Orum te va a escribir'. No inventes tiempos ni pasos de pago: usa solo lo del campo pago y las preguntas frecuentes. Escala a una persona solo si el cliente la pide, si hay problemas de pago o si pide un reembolso concreto (explicar la política no se escala). Si no sabes algo, dilo con honestidad y envíalo a soporte@cluborum.com."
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