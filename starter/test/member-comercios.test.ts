import { describe, it, expect } from "vitest";
import { directorioOrum, consultarComercios } from "../member/comercios";
import { chunkReply, stripAsteriscos } from "../src/replies/chunker";

describe("directorio ORUM", () => {
  it("lee los 72 registros", () => {
    expect(directorioOrum()).toHaveLength(72);
  });

  it("descuentos: texto plano, un comercio por línea, sin asteriscos ni obsequios/2x1 solos", () => {
    const t = consultarComercios({ tipo: "descuentos" });
    expect(t).not.toContain("*");
    expect(t).toContain("RESTAURANTES Y COMIDA\n\nBendito Brunch: 10% de descuento o bebida gratis");
    expect(t).toContain("La Barra: 20% de descuento");
    expect(t).not.toContain("Hawaii");
    expect(t).not.toContain("Dulces Momentos");
    expect(t).not.toMatch(/,.*,.*,.*,/); // nada de párrafos separados por comas
  });

  it("filtra por categoría y por día", () => {
    const belleza = consultarComercios({ tipo: "descuentos", categoria: "belleza" });
    expect(belleza).toContain("Luxury Nails: 20% de descuento");
    expect(belleza).not.toContain("Bendito");
    const viernes = consultarComercios({ tipo: "descuentos", dia: "viernes" });
    expect(viernes).toContain("Coquette Store");
    expect(viernes).not.toContain("La Barra");
  });

  it("sin coincidencias avisa", () => {
    expect(consultarComercios({ nombre: "zzzz" })).toContain("SIN RESULTADOS");
  });
});

describe("chunker/asteriscos", () => {
  it("quita asteriscos", () => {
    expect(stripAsteriscos("**Restaurantes y comida:**\n* Coraje")).toBe("Restaurantes y comida:\nCoraje");
  });
  it("no aplasta categorías al pasar el tope de mensajes", () => {
    const txt = ["A\n\nx: 1", "B\n\ny: 2", "C\n\nz: 3", "D\n\nw: 4", "E\n\nv: 5"].join("\n\n");
    const out = chunkReply(txt, 3);
    expect(out.join("\n")).toContain("D\n\nw: 4");
    expect(out[out.length - 1]).toContain("\n\n");
  });
});
