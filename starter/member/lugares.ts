// member/lugares.ts — "¿dónde puedo desayunar / hacerme las uñas a tal hora?"
// Filtra por código sobre las fichas de lugares-datos.ts y arma la respuesta de ORUM.

import { directorioOrum, beneficioLegible, resolverDia, diasLegibles } from "./comercios";
import { LUGARES, type Lugar } from "./lugares-datos";

export type Momento = "desayuno" | "almuerzo" | "tarde" | "cena" | "noche";

export interface Busqueda {
  servicio?: string;
  momento?: Momento;
  hora?: string; // "15:00" (24 h) o "ahora"
  dia?: string; // lunes..domingo, hoy, mañana
  desde?: number; // para "muéstrame más"
}

const norm = (s: string): string =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

const DIAS = ["lunes", "martes", "miercoles", "jueves", "viernes", "sabado", "domingo"];
const CODIGOS = ["L", "Ma", "Mi", "J", "V", "S", "D"];
const TODOS = [0, 1, 2, 3, 4, 5, 6];

const MOMENTOS: Record<Momento, { rango: number[]; etiqueta?: string; texto: string }> = {
  desayuno: { rango: [420, 660], etiqueta: "des", texto: "para desayunar" },
  almuerzo: { rango: [720, 900], etiqueta: "alm", texto: "para almorzar" },
  tarde: { rango: [840, 1080], etiqueta: "tarde", texto: "en la tarde" },
  cena: { rango: [1080, 1320], etiqueta: "cena", texto: "para cenar" },
  noche: { rango: [1140, 1440], etiqueta: "bar,cena", texto: "en la noche" },
};

// Cómo lo pide la gente -> qué buscar en nombre, categoría y descripción.
const SERVICIOS: [RegExp, RegExp][] = [
  [/\bunas\b|manicur|pedicur|nails/, /\bunas\b|manicur|pedicur|nails/],
  [/ceja|pestana/, /ceja|pestana|lash/],
  [/cabello|pelo|capilar|peluquer/, /capilar/],
  [/masaje|\bspa\b|relaj/, /masaje|wellness|relajacion/],
  [/dentista|odonto|diente/, /odonto|dental/],
  [/hotel|hosped|glamping|dormir/, /hotel|hosped|glamping/],
  [/cabalgata|caballo/, /cabalgata/],
  [/nino|infantil/, /ninos|alana|aventura/],
  [/helado/, /helad/],
  [/cafe/, /cafe|coffee/],
  [/pizza/, /pizz/],
  [/hamburgues|burger/, /hamburgues|burger/],
  [/sushi/, /sushi/],
  [/mexican|taco/, /mexican|taco/],
  [/alitas/, /alitas|wings/],
  [/\bbar\b|bares|trago|cerveza/, /\bbar\b|bares|gastrobar/],
  [/comer|comida|restaurante/, /^gastronomia/],
  [/ropa|boutique/, /ropa|boutique/],
  [/foto/, /foto/],
  [/tecnolog|celular/, /tecnolog|apple|armor/],
  [/belleza/, /belleza/],
  [/maleta|morral|papeler/, /maleta/],
  [/carro|auto|vehiculo/, /autos|vehiculo/],
];

function coincideServicio(l: Lugar, pedido: string): boolean {
  const p = norm(pedido);
  const texto = norm(`${l.categoria} ${l.nombre} ${l.descripcion}`);
  const regla = SERVICIOS.find(([si]) => si.test(p));
  if (regla) return regla[1].test(texto);
  const palabras = p.split(/\s+/).filter((w) => w.length > 3);
  return palabras.length > 0 && palabras.every((w) => texto.includes(w.replace(/s$/, "")));
}

function ahoraBogota(ahora: Date): { minutos: number; mes: number } {
  const local = new Date(ahora.getTime() - 5 * 3_600_000); // Colombia: UTC-5 todo el año
  return { minutos: local.getUTCHours() * 60 + local.getUTCMinutes(), mes: local.getUTCMonth() + 1 };
}

function minutosDe(hora: string): number | null {
  const m = norm(hora).match(/^(\d{1,2})(?::(\d{2}))?$/);
  if (!m || Number(m[1]) > 23) return null;
  return Number(m[1]) * 60 + Number(m[2] ?? 0);
}

const cruza = (a: number[], b: number[]): number[] | null => {
  const r = [Math.max(a[0], b[0]), Math.min(a[1], b[1])];
  return r[1] - r[0] >= 30 ? r : null;
};

/** "si" = aplica en ese horario; "porConfirmar" = la página no publica el horario del local. */
function aplica(l: Lugar, dias: number[], rango: number[] | null): "si" | "porConfirmar" | "no" {
  const validos = dias.filter((d) => (l.dias ?? TODOS).includes(d));
  if (!validos.length) return "no";
  if (!rango) return "si";
  let sinHorario = false;
  for (const d of validos) {
    const beneficio = l.ventanas
      ? l.ventanas.filter((v) => v.d.includes(d)).flatMap((v) => v.r)
      : [l.horas ?? [0, 1800]];
    const posibles = beneficio.map((b) => cruza(b, rango)).filter((x): x is number[] => !!x);
    if (!posibles.length) continue;
    if (!l.abre.length) { sinHorario = true; continue; }
    const abierto = l.abre.filter((t) => t.d.includes(d)).flatMap((t) => t.r);
    if (posibles.some((p) => abierto.some((a) => cruza(a, p)))) return "si";
  }
  return sinHorario ? "porConfirmar" : "no";
}

function horaBonita(min: number): string {
  const h = Math.floor(min / 60) % 24;
  return `${h % 12 || 12}:${String(min % 60).padStart(2, "0")} ${h < 12 ? "a. m." : "p. m."}`;
}
const rangoBonito = (r: number[]) => `${horaBonita(r[0])} a ${horaBonita(r[1])}`;
const diasTexto = (d: number[]) => diasLegibles(d.length === 7 ? "T" : d.map((i) => CODIGOS[i]).join(","));

function ficha(l: Lugar, beneficio: string, dia: number | null, confirmado: boolean): string {
  const lineas = [`📍 ${l.nombre}: ${beneficioLegible(beneficio).replace(/^regalo$/, "regalo")}`];
  let cuando = l.dias ? `Beneficio: ${diasTexto(l.dias)}` : "";
  if (l.horas) cuando += `, de ${rangoBonito(l.horas)}`;
  if (l.ventanas) {
    const v = l.ventanas.filter((t) => dia === null || t.d.includes(dia));
    cuando = v.map((t) => `Beneficio ${diasTexto(t.d)}: ${t.r.map(rangoBonito).join(" y ")}`).join(" · ");
  }
  if (cuando) lineas.push(cuando);
  const abierto = dia === null ? [] : l.abre.filter((t) => t.d.includes(dia)).flatMap((t) => t.r);
  if (abierto.length) lineas.push(`Abre ese día: ${[...new Set(abierto.map(rangoBonito))].join(" / ")}`);
  if (!confirmado) lineas.push("Horario del local por confirmar");
  if (l.direccion) lineas.push(l.direccion.split(" / ")[0]);
  lineas.push(`https://cluborum.com/explorar/${l.id}`);
  return lineas.join("\n");
}

export function buscarLugares(b: Busqueda, ahora: Date = new Date()): string {
  const { minutos, mes } = ahoraBogota(ahora);
  const esAhora = !!b.hora && norm(b.hora) === "ahora";
  const pideDia = b.dia ?? (esAhora ? "hoy" : "");
  let dias = TODOS;
  let dia: number | null = null;
  if (pideDia) {
    if (["finde", "fin de semana"].includes(norm(pideDia))) dias = [5, 6];
    else {
      const r = resolverDia(pideDia, ahora);
      if (!r) return "SIN RESULTADOS: no entendí el día. Pregunta qué día quiere ir.";
      dia = DIAS.indexOf(r);
      dias = [dia];
    }
  }
  const momento = b.momento ? MOMENTOS[b.momento] : null;
  const min = esAhora ? minutos : b.hora ? minutosDe(b.hora) : null;
  const rango = min !== null ? [min, min + 60] : momento?.rango ?? null;

  const enVivo = new Map(directorioOrum().filter((c) => c.id).map((c) => [c.id, c.beneficio]));
  const hallados = LUGARES.flatMap((l) => {
    if (l.sinMeses?.includes(mes)) return [];
    if (b.servicio && !coincideServicio(l, b.servicio)) return [];
    // Desayuno/almuerzo/cena: solo sitios marcados para ese momento. Tarde/noche sin servicio: igual.
    if (momento?.etiqueta && (!b.servicio || ["desayuno", "almuerzo", "cena"].includes(b.momento!))) {
      const tags = l.franjas.split(",");
      if (!momento.etiqueta.split(",").some((t) => tags.includes(t))) return [];
    }
    const estado = aplica(l, dias, rango);
    return estado === "no" ? [] : [{ l, beneficio: enVivo.get(l.id) ?? l.beneficio, ok: estado === "si" }];
  });

  if (!hallados.length) {
    return "SIN RESULTADOS: con tu membresía ORUM no encuentro un aliado para eso en ese horario. Dilo así, ofrece buscar otro día u hora y comparte https://cluborum.com/explorar";
  }

  const pct = (s: string) => Math.max(0, ...[...s.matchAll(/(\d+)\s*%/g)].map((m) => Number(m[1])));
  hallados.sort((x, y) => Number(y.ok) - Number(x.ok) || pct(y.beneficio) - pct(x.beneficio));
  const desde = Math.max(0, Math.floor(b.desde ?? 0));
  const pagina = hallados.slice(desde, desde + 4);
  if (!pagina.length) return "SIN RESULTADOS: ya te mostré todos los aliados ORUM de esa búsqueda.";
  const resto = hallados.length - desde - pagina.length;

  const partes = [
    b.servicio ? `de ${b.servicio.toLowerCase()}` : "",
    momento?.texto ?? "",
    min !== null ? (esAhora ? "en este momento" : `a las ${horaBonita(min)}`) : "",
    pideDia ? (dia !== null ? `el ${diasLegibles(CODIGOS[dia])}` : "el fin de semana") : "",
  ].filter(Boolean).join(" ");

  return (
    `✨ Con tu membresía ORUM tienes estas opciones ${partes}:`.replace(" :", ":") +
    "\n\n" +
    pagina.map((h) => ficha(h.l, h.beneficio, dia, h.ok)).join("\n\n") +
    "\n\n" +
    (resto > 0 ? `Tengo ${resto} opciones ORUM más, ¿te las muestro? ` : "") +
    "Recuerda presentar tu carnet ORUM y tu cédula."
  );
}