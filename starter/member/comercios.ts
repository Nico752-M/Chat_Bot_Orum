// member/comercios.ts — consulta determinista del directorio de comercios ORUM.
//
// La fuente de verdad sigue siendo `businessConfig.customFields.comercios`
// (member/config.local.ts). Aquí solo se LEE ese texto, se filtra por código y se
// arma la lista en texto plano. Así el modelo ya no tiene que filtrar 72
// registros ni formatearlos: copia el resultado.

import { businessConfig } from "./config.local";

export interface Comercio {
  nombre: string; // tal como está en el directorio (MAYÚSCULAS)
  categoria: string; // tal como está en el directorio
  beneficio: string; // tal como está en el directorio
  dias: string; // texto original de la columna Días ("?" = la página no lo trae)
  id?: string; // id en cluborum.com (solo en datos que vienen de la página)
  franja?: string; // des, alm, cena, tarde, bar (viene de config.local.ts)
}

export type TipoBeneficio = "descuentos" | "2x1" | "obsequios" | "precios_especiales" | "todos";

const DIAS = ["lunes", "martes", "miercoles", "jueves", "viernes", "sabado", "domingo"] as const;

const norm = (s: string): string =>
  s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

/**
 * Lee el directorio compacto de config.local.ts:
 *   [Categoría]
 *   nombre|beneficio|días|franja
 * La categoría viene del encabezado [..] que precede a cada bloque.
 */
export function parseDirectorio(texto: string): Comercio[] {
  const out: Comercio[] = [];
  let categoria = "";
  for (const crudo of texto.split("\n")) {
    const linea = crudo.trim();
    if (!linea) continue;
    const enc = linea.match(/^\[(.+)\]$/);
    if (enc) {
      categoria = enc[1].trim().toUpperCase();
      continue;
    }
    if (!categoria || !linea.includes("|")) continue; // salta la línea de formato inicial
    const partes = linea.split("|").map((p) => p.trim());
    if (partes.length < 2 || !partes[0]) continue;
    out.push({
      nombre: partes[0],
      categoria,
      beneficio: partes[1] ?? "",
      dias: partes[2] ?? "T", // sin columna de días = todos los días
      franja: partes[3] ?? "",
    });
  }
  return out;
}

// Copia en vivo de cluborum.com/explorar (se renueva cada 10 min).
let vivo: { lista: Comercio[]; en: number } | null = null;
let ultimoIntento = 0;
const CACHE_MS = 10 * 60 * 1000;

/**
 * La página trae nombre, categoría y beneficio, pero no días ni franjas. Se
 * completan desde config.local.ts cuando el nombre coincide (igual o contenido).
 */
function enriquecer(lista: Comercio[]): Comercio[] {
  const base = parseDirectorio(businessConfig.customFields.comercios ?? "");
  return lista.map((c) => {
    const n = norm(c.nombre);
    const m =
      base.find((b) => norm(b.nombre) === n) ??
      base.find((b) => {
        const bn = norm(b.nombre);
        return bn.length >= 5 && (n.includes(bn) || bn.includes(n));
      });
    return m ? { ...c, dias: c.dias === "?" ? m.dias : c.dias, franja: m.franja } : c;
  });
}

export function directorioOrum(): Comercio[] {
  return vivo ? enriquecer(vivo.lista) : parseDirectorio(businessConfig.customFields.comercios ?? "");
}

/** Lee una tarjeta: "Nombre\nCategoría (sub) · Ciudad\nBeneficio:\n20%". */
export function parseTarjeta(id: string, texto: string): Comercio | null {
  const lineas = texto
    .replace(/[\u2060\u200B-\u200D\uFEFF]/g, "")
    .replace(/\s*\n\s*·\s*\n\s*/g, " · ")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  const iCat = lineas.findIndex((l) => l.includes(" · "));
  const iBen = lineas.findIndex((l) => /^beneficio:?$/i.test(l));
  if (iCat < 1 || iBen < 0 || !lineas[iBen + 1]) return null;
  const categoria = lineas[iCat].split(" · ")[0].split(/[(,]/)[0].trim().toUpperCase();
  return { id, nombre: lineas[iCat - 1], categoria, beneficio: lineas[iBen + 1], dias: "?" };
}

/** Saca los comercios del HTML de /explorar (cada uno es un enlace a /explorar/{id}). */
export function parseHtmlExplorar(html: string): Comercio[] {
  const out: Comercio[] = [];
  const vistos = new Set<string>();
  const re = /<a\b[^>]*href="[^"]*\/explorar\/(\d+)[^"]*"[^>]*>([\s\S]*?)<\/a>/gi;
  for (const m of html.matchAll(re)) {
    if (vistos.has(m[1])) continue;
    const texto = m[2]
      .replace(/<(script|style)[\s\S]*?<\/\1>/gi, "")
      .replace(/<[^>]+>/g, "\n")
      .replace(/&nbsp;/g, " ")
      .replace(/&amp;/g, "&")
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'");
    const c = parseTarjeta(m[1], texto);
    if (c) {
      vistos.add(m[1]);
      out.push(c);
    }
  }
  return out;
}

/** Actualiza la copia en vivo. Si la página falla o no se entiende, no cambia nada. */
export async function refrescarDirectorio(
  ahora: number = Date.now(),
  pedir: typeof fetch = fetch,
): Promise<void> {
  if (ahora - ultimoIntento < (vivo ? CACHE_MS : 60_000)) return;
  ultimoIntento = ahora;
  try {
    const r = await pedir(LINK_EXPLORAR, { signal: AbortSignal.timeout(4000) });
    if (!r.ok) return;
    const lista = parseHtmlExplorar(await r.text());
    if (lista.length >= 20) vivo = { lista, en: ahora };
  } catch {
    // se queda con la última copia o con config.local.ts
  }
}

// ── Formato de salida ───────────────────────────────────────────────────────

const ETIQUETA_CATEGORIA: Record<string, string> = {
  "GASTRONOMÍA": "RESTAURANTES Y COMIDA",
  "HELADERÍA": "HELADERÍAS",
  "GALLETERÍA": "GALLETERÍAS",
  BAR: "BARES",
  BOUTIQUE: "BOUTIQUES",
};

const MAYUSCULAS = new Set(["JDR"]);
const MINUSCULAS = new Set(["by", "de", "y"]);

export function nombreLegible(nombre: string): string {
  return nombre
    .split(/\s+/)
    .map((w) => {
      if (MAYUSCULAS.has(w)) return w;
      const l = w.toLowerCase();
      if (MINUSCULAS.has(l)) return l;
      return l.charAt(0).toUpperCase() + l.slice(1);
    })
    .join(" ");
}

export function beneficioLegible(beneficio: string): string {
  // "10%" -> "10% de descuento"; "15%-20%-50%" -> "15%-20%-50% de descuento".
  return beneficio
    .toLowerCase()
    .replace(/(\d+\s*%(?:\s*-\s*\d+\s*%)*)/g, "$1 de descuento");
}

export function etiquetaCategoria(categoria: string): string {
  return ETIQUETA_CATEGORIA[categoria] ?? categoria;
}

// ── Filtros ─────────────────────────────────────────────────────────────────

export function coincideTipo(c: Comercio, tipo: TipoBeneficio): boolean {
  const b = c.beneficio.toUpperCase();
  switch (tipo) {
    case "descuentos":
      return /\d+\s*%/.test(b);
    case "2x1":
      return b.includes("2X1");
    case "obsequios":
      return b.includes("OBSEQUIO") || b.includes("GRATIS");
    case "precios_especiales":
      return b.includes("PRECIO");
    default:
      return true;
  }
}

const CODIGO_DIA: Record<string, number> = { l: 0, ma: 1, mi: 2, j: 3, v: 4, s: 5, d: 6 };

/** Convierte códigos ("T", "LJ", "L-Mi,S,D", "Ma,Mi") en días sin tildes. */
export function diasDelRegistro(codigo: string): string[] {
  const t = codigo.trim().toLowerCase();
  if (!t || t === "t") return [...DIAS];
  const set = new Set<number>();
  for (const tok of t.split(/[,\s]+/).filter(Boolean)) {
    if (tok === "t") return [...DIAS];
    if (tok === "lj") { for (let i = 0; i <= 3; i++) set.add(i); continue; }
    const r = tok.split("-");
    if (r.length === 2 && r[0] in CODIGO_DIA && r[1] in CODIGO_DIA) {
      for (let i = CODIGO_DIA[r[0]]; i <= CODIGO_DIA[r[1]]; i++) set.add(i);
    } else if (tok in CODIGO_DIA) {
      set.add(CODIGO_DIA[tok]);
    }
  }
  return DIAS.filter((_, i) => set.has(i));
}

const DIA_BONITO = ["lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"];

/** Días en texto legible para el cliente ("lunes a jueves", "todos los días"). */
export function diasLegibles(codigo: string): string {
  const idx = diasDelRegistro(codigo).map((d) => DIAS.indexOf(d as (typeof DIAS)[number]));
  if (idx.length === 7) return "todos los días";
  if (!idx.length) return codigo;
  const tramos: string[] = [];
  for (let i = 0; i < idx.length; ) {
    let j = i;
    while (j + 1 < idx.length && idx[j + 1] === idx[j] + 1) j++;
    tramos.push(j - i >= 2 ? `${DIA_BONITO[idx[i]]} a ${DIA_BONITO[idx[j]]}` : idx.slice(i, j + 1).map((k) => DIA_BONITO[k]).join(", "));
    i = j + 1;
  }
  return tramos.join(", ");
}

/** "hoy" se resuelve en la zona horaria del negocio (America/Bogota). */
export function resolverDia(dia: string, ahora: Date = new Date()): string | null {
  const d = norm(dia);
  if (d === "hoy" || d === "manana") {
    const base = d === "manana" ? new Date(ahora.getTime() + 86_400_000) : ahora;
    const nombre = new Intl.DateTimeFormat("es-CO", { weekday: "long", timeZone: "America/Bogota" }).format(base);
    return norm(nombre);
  }
  return (DIAS as readonly string[]).includes(d) ? d : null;
}

export interface FiltroComercios {
  tipo?: TipoBeneficio;
  categoria?: string;
  nombre?: string;
  dia?: string;
  franja?: string; // desayuno | almuerzo | cena | tarde | bar
  incluirDias?: boolean;
}

/** "desayunar" / "desayuno" -> des, "almorzar" -> alm, etc. */
export function codigoFranja(franja: string): string {
  const f = norm(franja);
  if (f.startsWith("desay")) return "des";
  if (f.startsWith("almu") || f.startsWith("almo")) return "alm";
  if (f.startsWith("cen")) return "cena";
  if (/^(tard|cafe|postre|merienda|onces)/.test(f)) return "tarde";
  if (/^(bar|noche|trago|rumba)/.test(f)) return "bar";
  return "";
}

const ALIAS_CATEGORIA: Record<string, string> = {
  restaurantes: "GASTRONOMIA",
  restaurante: "GASTRONOMIA",
  comida: "GASTRONOMIA",
  gastronomia: "GASTRONOMIA",
  bares: "BAR",
  heladerias: "HELADERIA",
  viajes: "VIAJES",
  spa: "SPA",
  unas: "BELLEZA",
  pestanas: "BELLEZA",
  peluqueria: "BELLEZA",
  salon: "BELLEZA",
  dentista: "ODONTOLOGIA",
  hotel: "VIAJES",
  turismo: "VIAJES",
};

export function filtrarComercios(lista: Comercio[], f: FiltroComercios, ahora: Date = new Date()): Comercio[] {
  const tipo = f.tipo ?? "todos";
  const finde = f.dia ? ["fin de semana", "finde"].includes(norm(f.dia)) : false;
  const dia = f.dia && !finde ? resolverDia(f.dia, ahora) : null;
  const cat = f.categoria ? norm(f.categoria) : "";
  const catKey = ALIAS_CATEGORIA[cat] ?? cat.toUpperCase();
  const nombre = f.nombre ? norm(f.nombre) : "";
  const fr = f.franja ? codigoFranja(f.franja) : "";
  return lista.filter((c) => {
    if (fr && !(c.franja ?? "").split(",").map((s) => s.trim()).includes(fr)) return false;
    if (!coincideTipo(c, tipo)) return false;
    if (cat && !norm(c.categoria).includes(norm(catKey)) && !norm(etiquetaCategoria(c.categoria)).includes(cat)) return false;
    if (nombre && !norm(c.nombre).includes(nombre)) return false;
    if (finde && c.dias !== "?" && !["sabado", "domingo"].some((d) => diasDelRegistro(c.dias).includes(d))) return false;
    if (f.dia && !finde && !dia) return false;
    if (dia && c.dias !== "?" && !diasDelRegistro(c.dias).includes(dia)) return false;
    return true;
  });
}

/** Lista en texto plano: categoría en una línea, un comercio por línea, sin Markdown. */
export function formatearLista(lista: Comercio[], incluirDias = false): string {
  const grupos = new Map<string, Comercio[]>();
  for (const c of lista) {
    const g = grupos.get(c.categoria) ?? [];
    g.push(c);
    grupos.set(c.categoria, g);
  }
  const bloques: string[] = [];
  for (const [cat, items] of grupos) {
    const lineas = items.map((c) => {
      const base = `${nombreLegible(c.nombre)}: ${beneficioLegible(c.beneficio)}`;
      if (!incluirDias) return base;
      if (c.dias === "?") return c.id ? `${base} (días y condiciones: ${LINK_EXPLORAR}/${c.id})` : base;
      return `${base} (${diasLegibles(c.dias)})`;
    });
    bloques.push(`${etiquetaCategoria(cat)}\n${lineas.join("\n")}`);
  }
  return bloques.join("\n\n");
}

/** Mayor porcentaje que aparece en el beneficio ("15% - 20% - 50%" -> 50). */
export function maxPorcentaje(beneficio: string): number {
  const n = [...beneficio.matchAll(/(\d+)\s*%/g)].map((m) => Number(m[1]));
  return n.length ? Math.max(...n) : 0;
}

const LINK_EXPLORAR = "https://cluborum.com/explorar";

/**
 * Punto de entrada de la tool.
 * - Sin nombre de comercio (pregunta general, por categoría, tipo o día): NO se lista
 *   nada; se envía el enlace de la página para que el cliente los vea ahí.
 * - Con nombre de comercio: se busca en el directorio completo y se da su detalle.
 */
export interface ConsultaComercios extends FiltroComercios {
  /** true solo si el cliente pide ver TODOS los comercios / el catálogo completo. */
  verTodos?: boolean;
  /** Cuántos mostrar (por defecto 5, máximo 15). */
  cantidad?: number;
}

/** Total actual de comercios (se actualiza solo con la página). */
export function totalComercios(): number {
  return directorioOrum().length;
}

/**
 * Punto de entrada de la tool.
 * - verTodos: solo el enlace, con el total actual.
 * - Nombre de comercio: su detalle (beneficio y días).
 * - Categoría / tipo / día / "algunos": los N con mayor descuento (5 por defecto) + enlace.
 */
export function consultarComercios(f: ConsultaComercios, ahora: Date = new Date()): string {
  const lista = directorioOrum();
  const total = lista.length;
  const nombre = f.nombre?.trim();
  const sinFiltro = !nombre && !f.categoria?.trim() && !f.dia?.trim() && !f.franja?.trim() && (!f.tipo || f.tipo === "todos");

  if (f.verTodos && sinFiltro) {
    return (
      "Con ORUM tienes estos beneficios:\n" +
      "• Descuentos del 10% al 50%\n" +
      "• 2x1 en algunos productos\n" +
      "• Regalos y cortesías\n" +
      "• Precios especiales por tener la membresía de ORUM\n" +
      `Hoy tenemos ${total} comercios aliados. Verifica el beneficio de cada uno en ${LINK_EXPLORAR}`
    );
  }

  const hallados = filtrarComercios(lista, f, ahora);
  if (!hallados.length) {
    return `SIN RESULTADOS: no encuentro eso en el directorio. Dilo con claridad y ofrece ${LINK_EXPLORAR}.`;
  }

  // Comercio concreto: detalle completo.
  if (nombre) {
    return (
      "Claro, esto fue lo que encontré:\n\n" +
      formatearLista(hallados.slice(0, 10), true) +
      `\n\nSi quieres ver más comercios, los encuentras en ${LINK_EXPLORAR}`
    );
  }

  // General o por categoría/tipo/día: los de mayor descuento primero.
  const n = Math.min(Math.max(Math.floor(f.cantidad ?? 5), 1), 15);
  const top = [...hallados].sort((a, b) => maxPorcentaje(b.beneficio) - maxPorcentaje(a.beneficio)).slice(0, n);
  const hayMas = hallados.length > top.length;
  return (
    `Estos son ${top.length === hallados.length ? "los comercios" : `${top.length} de los ${hallados.length} comercios`} que encontré:\n\n` +
    formatearLista(top, false) +
    (hayMas ? `\n\nHay ${hallados.length - top.length} más en esa búsqueda; si quieres te muestro más.` : "") +
    `\n\nActualmente tenemos ${total} comercios aliados; los ves todos en ${LINK_EXPLORAR}`
  );
}