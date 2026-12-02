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
  dias: string; // texto original de la columna Días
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
    });
  }
  return out;
}

export function directorioOrum(): Comercio[] {
  return parseDirectorio(businessConfig.customFields.comercios ?? "");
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
  incluirDias?: boolean;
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
};

export function filtrarComercios(lista: Comercio[], f: FiltroComercios, ahora: Date = new Date()): Comercio[] {
  const tipo = f.tipo ?? "todos";
  const finde = f.dia ? ["fin de semana", "finde"].includes(norm(f.dia)) : false;
  const dia = f.dia && !finde ? resolverDia(f.dia, ahora) : null;
  const cat = f.categoria ? norm(f.categoria) : "";
  const catKey = ALIAS_CATEGORIA[cat] ?? cat.toUpperCase();
  const nombre = f.nombre ? norm(f.nombre) : "";
  return lista.filter((c) => {
    if (!coincideTipo(c, tipo)) return false;
    if (cat && !norm(c.categoria).includes(norm(catKey)) && !norm(etiquetaCategoria(c.categoria)).includes(cat)) return false;
    if (nombre && !norm(c.nombre).includes(nombre)) return false;
    if (finde && !["sabado", "domingo"].some((d) => diasDelRegistro(c.dias).includes(d))) return false;
    if (f.dia && !finde && !dia) return false;
    if (dia && !diasDelRegistro(c.dias).includes(dia)) return false;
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
      return incluirDias ? `${base} (${diasLegibles(c.dias)})` : base;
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

const LIMITE_DESTACADOS = 12;

/** Punto de entrada de la tool: devuelve el texto final o un aviso de "sin resultados". */
export function consultarComercios(f: FiltroComercios, ahora: Date = new Date()): string {
  const todos = directorioOrum();
  const hallados = filtrarComercios(todos, f, ahora);
  if (!hallados.length) {
    return "SIN RESULTADOS: ningún comercio del directorio coincide con esa consulta. Dilo con claridad y ofrece https://cluborum.com/explorar.";
  }
  // Pregunta general (sin categoría, nombre ni día) y muchos resultados: solo los
  // beneficios más altos. El enlace va aquí y SOLO aquí, porque es cuando falta lista.
  const general = !f.categoria && !f.nombre && !f.dia;
  if (general && hallados.length > LIMITE_DESTACADOS) {
    const top = [...hallados]
      .sort((a, b) => maxPorcentaje(b.beneficio) - maxPorcentaje(a.beneficio))
      .slice(0, LIMITE_DESTACADOS);
    return (
      "Estos son algunos de los beneficios más altos:\n\n" +
      formatearLista(top) +
      "\n\nSi quieres ver más, dime una categoría (restaurantes, belleza, bares, salud, viajes...) y te muestro los de esa."
    );
  }
  const intro = f.dia ? `Estos son los comercios con beneficio para ${f.dia}:` : "Claro, esto fue lo que encontré:";
  return (
    intro + "\n\n" +
    formatearLista(hallados, f.incluirDias ?? Boolean(f.nombre)) +
    "\n\nSi quieres ver una categoría en particular, dime y te cuento más."
  );
}
