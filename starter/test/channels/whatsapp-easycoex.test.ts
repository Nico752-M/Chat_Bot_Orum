import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// Mocks de DB/settings para probar la coexistencia sin tocar D1.
const { setPausedUntil, getOrCreate, resolveTakeoverMs } = vi.hoisted(() => ({
  setPausedUntil: vi.fn(async () => {}),
  getOrCreate: vi.fn(async () => ({ id: "conv-1" })),
  resolveTakeoverMs: vi.fn(async () => 3_600_000),
}));
vi.mock("../../src/db/client", () => ({ Db: class {} }));
vi.mock("../../src/db/conversations", () => ({
  ConversationsRepo: class {
    getOrCreate = getOrCreate;
    setPausedUntil = setPausedUntil;
  },
}));
vi.mock("../../src/db/settings", () => ({ resolveTakeoverMs }));

import {
  parseWhatsAppEvents,
  whatsappOwnerTakeover,
  waDest,
  waClientId,
  verifyWhatsappPathSecret,
  whatsappAdapter,
} from "../../src/channels/whatsapp";

const ORIGIN = "https://bot.example.workers.dev";
const PATH_SECRET = "a".repeat(40);
const env = { WHATSAPP_PATH_SECRET: PATH_SECRET, WHATSAPP_PHONE_NUMBER_ID: "PHONE_ID", WHATSAPP_ACCESS_TOKEN: "tok", DB: {} } as any;
const BSUID = "CO.13491208655302741918";

function messages(msgs: any[], contacts: any[]) {
  return {
    object: "whatsapp_business_account",
    entry: [{ id: "WABA", changes: [{ field: "messages", value: { messaging_product: "whatsapp", metadata: { phone_number_id: "PHONE_ID" }, contacts, messages: msgs } }] }],
  };
}

function echoes(echoList: any[], contacts: any[] = []) {
  return {
    object: "whatsapp_business_account",
    entry: [{ id: "WABA", changes: [{ field: "smb_message_echoes", value: { messaging_product: "whatsapp", metadata: { phone_number_id: "PHONE_ID" }, contacts, message_echoes: echoList } }] }],
  };
}

beforeEach(() => {
  setPausedUntil.mockClear();
  getOrCreate.mockClear();
});
afterEach(() => vi.restoreAllMocks());

describe("BSUID en mensajes entrantes", () => {
  it("usuario con número oculto: usa from_user_id como channelUserId y toma su nombre", async () => {
    const out = await parseWhatsAppEvents(
      messages(
        [{ from_user_id: BSUID, id: "wamid.1", type: "text", text: { body: "hola" } }],
        [{ profile: { name: "Sheena", username: "sheena" }, user_id: BSUID }],
      ) as any,
      env,
      ORIGIN,
    );
    expect(out).toHaveLength(1);
    expect(out[0].channelUserId).toBe(BSUID);
    expect(out[0].displayName).toBe("Sheena");
    expect(out[0].text).toBe("hola");
  });

  it("usuario normal: sigue usando el número aunque llegue también el BSUID", async () => {
    const out = await parseWhatsAppEvents(
      messages(
        [{ from: "573001112233", from_user_id: BSUID, id: "wamid.2", type: "text", text: { body: "hola" } }],
        [{ profile: { name: "Ana" }, wa_id: "573001112233", user_id: BSUID }],
      ) as any,
      env,
      ORIGIN,
    );
    expect(out[0].channelUserId).toBe("573001112233");
    expect(out[0].displayName).toBe("Ana");
  });

  it("mensaje sin teléfono ni BSUID válido se descarta", async () => {
    const out = await parseWhatsAppEvents(
      messages([{ from_user_id: "basura", id: "wamid.3", type: "text", text: { body: "x" } }], []) as any,
      env,
      ORIGIN,
    );
    expect(out).toHaveLength(0);
  });
});

describe("waDest / waClientId", () => {
  it("BSUID va en `recipient` y sin `to`; número va en `to`", () => {
    expect(waDest(BSUID)).toEqual({ recipient: BSUID });
    expect(waDest("573001112233")).toEqual({ to: "573001112233" });
  });
  it("clientId prefiere número; cae al BSUID; rechaza basura", () => {
    expect(waClientId("+57 300 111 2233", BSUID)).toBe("573001112233");
    expect(waClientId(undefined, BSUID)).toBe(BSUID);
    expect(waClientId(undefined, "nada")).toBe("");
  });
});

describe("whatsappOwnerTakeover (smb_message_echoes)", () => {
  it("pausa la conversación del cliente por número", async () => {
    const n = await whatsappOwnerTakeover(echoes([{ from: "573100000000", to: "573001112233", id: "wamid.e", type: "text" }]) as any, env);
    expect(n).toBe(1);
    expect(getOrCreate).toHaveBeenCalledWith("whatsapp", "573001112233", undefined);
    expect(setPausedUntil).toHaveBeenCalledTimes(1);
  });

  it("si falta `to`, usa to_user_id (BSUID)", async () => {
    const n = await whatsappOwnerTakeover(echoes([{ from: "573100000000", to_user_id: BSUID, id: "wamid.e2", type: "text" }]) as any, env);
    expect(n).toBe(1);
    expect(getOrCreate).toHaveBeenCalledWith("whatsapp", BSUID, undefined);
  });

  it("un webhook de mensajes normal no pausa nada", async () => {
    const n = await whatsappOwnerTakeover(messages([{ from: "573001112233", id: "w", type: "text", text: { body: "hi" } }], []) as any, env);
    expect(n).toBe(0);
    expect(setPausedUntil).not.toHaveBeenCalled();
  });
});

describe("verifyWhatsappPathSecret", () => {
  it("acepta el secreto exacto y rechaza otro", () => {
    expect(verifyWhatsappPathSecret(PATH_SECRET, env)).toBe(true);
    expect(verifyWhatsappPathSecret("b".repeat(40), env)).toBe(false);
    expect(verifyWhatsappPathSecret("", env)).toBe(false);
  });
  it("fail-closed: sin secreto configurado o demasiado corto", () => {
    expect(verifyWhatsappPathSecret("abc", {} as any)).toBe(false);
    expect(verifyWhatsappPathSecret("corto", { WHATSAPP_PATH_SECRET: "corto" } as any)).toBe(false);
  });
});

describe("sendReply a un BSUID", () => {
  it("manda `recipient` y NO `to`", async () => {
    const fetchMock = vi.fn(async () => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    await whatsappAdapter.sendReply({ channelUserId: BSUID, chunks: ["hola"] } as any, env);
    const [url, init] = fetchMock.mock.calls[0] as any;
    expect(url).toContain("/PHONE_ID/messages");
    const sent = JSON.parse(init.body);
    expect(sent.recipient).toBe(BSUID);
    expect(sent.to).toBeUndefined();
    vi.unstubAllGlobals();
  });

  it("respeta WHATSAPP_API_BASE si el proveedor da otro endpoint", async () => {
    const fetchMock = vi.fn(async () => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    await whatsappAdapter.sendReply({ channelUserId: "573001112233", chunks: ["hola"] } as any, { ...env, WHATSAPP_API_BASE: "https://api.proveedor.test/v1/" });
    expect((fetchMock.mock.calls[0] as any)[0]).toBe("https://api.proveedor.test/v1/PHONE_ID/messages");
    vi.unstubAllGlobals();
  });
});

describe("media firmada sin App Secret", () => {
  it("firma la URL de media con WHATSAPP_PATH_SECRET", async () => {
    const out = await parseWhatsAppEvents(
      messages([{ from: "573001112233", id: "wamid.i", type: "image", image: { id: "MEDIA_1", caption: "foto" } }], []) as any,
      env,
      ORIGIN,
    );
    expect(out[0].imageUrl).toContain("/webhooks/whatsapp/media/MEDIA_1?exp=");
  });
});