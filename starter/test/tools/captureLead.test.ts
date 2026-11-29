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
  it("registra el lead cuando el cliente dio nombre y contacto", async () => {
    await new MessagesRepo(db).append(convId, "user", "Me llamo María, mi número es +5215512345");
    const tool = captureLeadTool(env, () => convId);
    const result = (await tool.execute!(
      { name: "María", contact: "+5215512345", plan: "anual", intent: "Quiere la anual" },
      {} as any,
    )) as { leadId?: string };
    expect(result.leadId).toBeTruthy();
    expect(await leads.list(10)).toHaveLength(1);
  });

  it("rechaza datos inventados que el cliente nunca escribió", async () => {
    await new MessagesRepo(db).append(convId, "user", "Quiero comprar una membresía");
    const tool = captureLeadTool(env, () => convId);
    const result = (await tool.execute!(
      { name: "Juan Pérez", contact: "3001234567", plan: "anual", intent: "Comprar" },
      {} as any,
    )) as { error?: string };
    expect(result.error).toBeTruthy();
    expect(await leads.list(10)).toHaveLength(0);
  });
});