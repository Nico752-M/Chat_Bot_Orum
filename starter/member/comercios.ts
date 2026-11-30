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

/** Lee los registros "NOMBRE | Categoría: X | Beneficio: Y | Días: Z | ..." */
export function parseDirectorio(texto: string): Comercio[] {
  const out: Comercio[] = [];
  for (const linea of texto.split("\n")) {
    if (!linea.includes("| Categoría:") || !linea.includes("| Beneficio:")) continue;
    const partes = linea.split("|").map((p) => p.trim());
    const get = (label: string): string =>
      partes.find((p) => p.startsWith(`${label}:`))?.slice(label.length + 1).trim() ?? "";
    out.push({
      nombre: partes[0],
      categoria: get("Categoría"),
      beneficio: get("Beneficio"),
      dias: get("Días"),
    });
  }
  return out;
}

export function directorioOrum(): Comercio[] {
  return parseDirectorio(businessConfig.customFields.comercios ?? "");
}

// ── Formato de salida ───────────────────────────────────────────────────────

const ETIQUETA_CATEGORIA: Record<string, string> = {
  GASTRONOMIA: "RESTAURANTES Y COMIDA",
  HELADERIA: "HELADERÍAS",
  GALLETERIA: "GALLETERÍAS",
  BAR: "BARES",
  ALIMENTOS: "ALIMENTOS",
  "ALQUILER AUTOS": "ALQUILER DE AUTOS",
  "ASESORIA IMAGEN": "ASESORÍA DE IMAGEN",
  BELLEZA: "BELLEZA",
  BOUTIQUE: "BOUTIQUES",
  "CUIDADO CAPILAR": "CUIDADO CAPILAR",
  DEPORTE: "DEPORTE",
  FOTOGRAFIA: "FOTOGRAFÍA",
  "JUEGO PARA NIÑOS": "JUEGOS PARA NIÑOS",
  ODONTOLOGIA: "ODONTOLOGÍA",
  OTROS: "OTROS",
  SALUD: "SALUD",
  "SPA - BIENESTAR": "SPA Y BIENESTAR",
  TECNOLOGIA: "TECNOLOGÍA",
  "AGENCIA DE VIAJES": "AGENCIA DE VIAJES",
  "ESCAPADAS-VIAJES": "ESCAPADAS Y VIAJES",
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
  // Se deja en minúscula: va después de "Nombre:" (ej. "10% de descuento o upgrade gratis").
  return beneficio.toLowerCase().replace(/%\s+descuento/g, "% de descuento");
}

export function etiquetaCategoria(categoria: string): string {
  return ETIQUETA_CATEGORIA[categoria] ?? categoria;
}

// ── Filtros ─────────────────────────────────────────────────────────────────

export function coincideTipo(c: Comercio, tipo: TipoBeneficio): boolean {
  const b = c.beneficio.toUpperCase();
  switch (tipo) {
    case "descuentos":
      return b.includes("DESCUENTO");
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

/** Días de la semana (sin tildes) en los que aplica el registro. */
export function diasDelRegistro(texto: string): string[] {
  const t = norm(texto);
  if (t.includes("todos los dias")) return [...DIAS];
  const rango = t.match(/(lunes|martes|miercoles|jueves|viernes|sabado|domingo) a (lunes|martes|miercoles|jueves|viernes|sabado|domingo)/);
  if (rango) {
    const i = DIAS.indexOf(rango[1] as (typeof DIAS)[number]);
    const j = DIAS.indexOf(rango[2] as (typeof DIAS)[number]);
    return DIAS.slice(i, j + 1);
  }
  return DIAS.filter((d) => t.includes(d));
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
      return incluirDias ? `${base} (${c.dias})` : base;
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
