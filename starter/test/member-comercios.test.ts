import { describe, it, expect } from "vitest";
import { directorioOrum, consultarComercios } from "../member/comercios";
import { chunkReply, stripAsteriscos } from "../src/replies/chunker";

describe("directorio ORUM", () => {
  it("lee los 72 registros", () => {
    expect(directorioOrum()).toHaveLength(72);
  });

  it("pregunta general o por categoría: solo el enlace, sin listar", () => {
    for (const f of [{ tipo: "descuentos" as const }, { categoria: "restaurantes" }, { dia: "hoy" }, {}]) {
      const t = consultarComercios(f);
      expect(t).toContain("https://cluborum.com/explorar");
      expect(t).not.toContain("Bendito");
      expect(t).not.toContain("|");
    }
  });

  it("comercio concreto: da su beneficio y días", () => {
    const t = consultarComercios({ nombre: "la fritangueria" });
    expect(t).toContain("La Fritangueria: 15% de descuento (lunes a jueves)");
    expect(t).not.toContain("SIN RESULTADOS");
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
