import { describe, it, expect, beforeEach } from "vitest";
import { createTestMiniflare } from "../helpers/miniflareSetup";
import { Db } from "../../src/db/client";
import { ConversationsRepo } from "../../src/db/conversations";
import { MessagesRepo } from "../../src/db/messages";
import { LeadsRepo } from "../../src/db/leads";
import { captureLeadTool } from "../../src/tools/captureLead";

let env: any;
let db: Db;
let leads: LeadsRepo;
let convId: string;

beforeEach(async () => {
  const mf = await createTestMiniflare();
  const d1 = await mf.getD1Database("DB");
  db = new Db(d1 as any);
  leads = new LeadsRepo(db);
  const conv = await new ConversationsRepo(db).getOrCreate("telegram", "u1");
  convId = conv.id;
  env = { DB: d1, BOT_TIER: "pro" };
});

describe("captureLeadTool", () => {
  it("registra el lead cuando el cliente dio todos sus datos (en mensajes separados)", async () => {
    const msgs = new MessagesRepo(db);
    await msgs.append(convId, "user", "Me llamo María Gómez Pérez");
    await msgs.append(convId, "user", "mi número es 3105512345");
    await msgs.append(convId, "user", "cédula 1234567890");
    await msgs.append(convId, "user", "maria@correo.com");
    const tool = captureLeadTool(env, () => convId);
    const result = (await tool.execute!(
      {
        name: "María Gómez Pérez",
        phone: "+573105512345",
        cedula: "1234567890",
        email: "maria@correo.com",
        plan: "anual",
        intent: "Quiere la anual",
      },
      {} as any,
    )) as { leadId?: string };
    expect(result.leadId).toBeTruthy();
    expect(await leads.list(10)).toHaveLength(1);
  });

  it("rechaza datos inventados que el cliente nunca escribió", async () => {
    await new MessagesRepo(db).append(convId, "user", "Quiero comprar una membresía");
    const tool = captureLeadTool(env, () => convId);
    const result = (await tool.execute!(
      {
        name: "Juan Pérez",
        phone: "3001234567",
        cedula: "1098765432",
        email: "juan@correo.com",
        plan: "anual",
        intent: "Comprar",
      },
      {} as any,
    )) as { error?: string };
    expect(result.error).toBeTruthy();
    expect(await leads.list(10)).toHaveLength(0);
  });

  it("no registra si falta la cédula", async () => {
    const msgs = new MessagesRepo(db);
    await msgs.append(convId, "user", "Soy Juan Pérez, mi celular es 3001234567");
    await msgs.append(convId, "user", "mi correo es juan@correo.com");
    const tool = captureLeadTool(env, () => convId);
    const result = (await tool.execute!(
      {
        name: "Juan Pérez",
        phone: "3001234567",
        cedula: "1098765432",
        email: "juan@correo.com",
        plan: "mensual",
        intent: "Comprar",
      },
      {} as any,
    )) as { error?: string };
    expect(result.error).toContain("cédula");
    expect(await leads.list(10)).toHaveLength(0);
  });
});