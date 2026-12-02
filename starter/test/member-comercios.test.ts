import { describe, it, expect } from "vitest";
import { directorioOrum, consultarComercios } from "../member/comercios";
import { chunkReply, stripAsteriscos } from "../src/replies/chunker";

describe("directorio ORUM", () => {
  it("lee el directorio completo", () => {
    expect(directorioOrum().length).toBeGreaterThan(60);
  });

  it("verTodos: solo enlace y total", () => {
    const t = consultarComercios({ verTodos: true });
    expect(t).toContain(`${directorioOrum().length} comercios aliados`);
    expect(t).toContain("cluborum.com/explorar");
  });

  it("sin filtros: 5 de mayor descuento, texto plano", () => {
    const t = consultarComercios({});
    expect(t).not.toContain("*");
    expect(t).toContain("Matysam: 50% de descuento");
    expect(t.split("\n").filter((l) => l.includes(": ")).length).toBe(5);
  });

  it("categoría y cantidad", () => {
    const belleza = consultarComercios({ categoria: "belleza" });
    expect(belleza).toContain("Luxury Nails: 20% de descuento");
    expect(belleza).not.toContain("Bendito");
    const diez = consultarComercios({ categoria: "restaurantes", cantidad: 10 });
    expect(diez.split("\n").filter((l) => l.includes(": ")).length).toBe(10);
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
