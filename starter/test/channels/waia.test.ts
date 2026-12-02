import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// Mocks de DB/settings para probar la coexistencia sin tocar D1.
const { setPausedUntil, getOrCreate, resolveTakeoverMs } = vi.hoisted(() => ({
  setPausedUntil: vi.fn(async () => {}),
  getOrCreate: vi.fn(async () => ({ id: "waia:5218145803756" })),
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
  parseWaiaEvent,
  verifyWaiaSignature,
  waiaOwnerTakeover,
  waiaAdapter,
  sendWaiaTemplate,
  serveWaiaMedia,
} from "../../src/channels/waia";

const ORIGIN = "https://bot.example.workers.dev";
const env = {
  WAIA_WEBHOOK_SECRET: "whsec",
  WAIA_API_KEY: "wc_live_k",
  WAIA_CONNECTION_ID: "conn_1",
  DASHBOARD_BASE_URL: ORIGIN,
} as any;

async function hmacHex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function received(message: any, contactName: string | null = "Joe") {
  return {
    id: "evt_1",
    type: "message.received",
    connection: { id: "conn_1" },
    data: { message, contacts: contactName ? [{ profile: { name: contactName } }] : [] },
  };
}

function echo(to = "+52 81 4580 3756") {
  return {
    id: "evt_e",
    type: "message.echo",
    connection: { id: "conn_1" },
    data: { message: { id: "wamid.x", from: "528100000000", to, type: "text", text: { body: "hola" } }, contacts: [{ profile: { name: "Joe" } }] },
  };
}

describe("parseWaiaEvent", () => {
  it("parsea texto entrante, normaliza el número y deduplica por el id del sobre", async () => {
    const out = await parseWaiaEvent(
      received({ id: "wamid.1", from: "+52 1 55 1234 5678", type: "text", text: { body: "hola" } }) as any,
      env,
      ORIGIN,
    );
    expect(out).toHaveLength(1);
    expect(out[0].channel).toBe("waia");
    expect(out[0].channelUserId).toBe("5215512345678");
    expect(out[0].text).toBe("hola");
    expect(out[0].displayName).toBe("Joe");
    expect(out[0].providerMessageId).toBe("evt_1");
  });

  it("sin contacts → displayName undefined (no revienta)", async () => {
    const out = await parseWaiaEvent(
      received({ from: "5215512345678", type: "text", text: { body: "x" } }, null) as any,
      env,
      ORIGIN,
    );
    expect(out[0].displayName).toBeUndefined();
  });

  it("imagen → imageUrl firmada por el proxy + caption como texto", async () => {
    const out = await parseWaiaEvent(
      received({ from: "5215512345678", type: "image", image: { id: "IMG1", caption: "mira" } }) as any,
      env,
      ORIGIN,
    );
    expect(out[0].text).toBe("mira");
    expect(out[0].imageUrl).toContain(`${ORIGIN}/webhooks/waia/media/IMG1`);
    expect(out[0].imageUrl).toMatch(/[?&]sig=/);
    expect(out[0].imageUrl).toMatch(/[?&]exp=/);
  });

  it("audio → audioUrl firmada (Forja transcribe; WAIA no transcribe)", async () => {
    const out = await parseWaiaEvent(
      received({ from: "5215512345678", type: "audio", audio: { id: "AUD1" } }) as any,
      env,
      ORIGIN,
    );
    expect(out[0].text).toBeUndefined();
    expect(out[0].audioUrl).toContain(`${ORIGIN}/webhooks/waia/media/AUD1`);
  });

  it("documento/PDF → fileUrl firmada + nombre y mime", async () => {
    const out = await parseWaiaEvent(
      received({
        from: "5215512345678",
        type: "document",
        document: { id: "DOC1", filename: "cotizacion.pdf", mime_type: "application/pdf", caption: "te mando esto" },
      }) as any,
      env,
      ORIGIN,
    );
    expect(out[0].fileUrl).toContain(`${ORIGIN}/webhooks/waia/media/DOC1`);
    expect(out[0].fileName).toBe("cotizacion.pdf");
    expect(out[0].fileMime).toBe("application/pdf");
    expect(out[0].text).toBe("te mando esto");
  });

  it("ignora echoes, tipos no soportados y sobres sin mensaje", async () => {
    expect(await parseWaiaEvent(echo() as any, env, ORIGIN)).toHaveLength(0);
    expect(await parseWaiaEvent(received({ from: "1", type: "location" }) as any, env, ORIGIN)).toHaveLength(0);
    expect(await parseWaiaEvent({ id: "evt_z", type: "message.received", data: {} } as any, env, ORIGIN)).toHaveLength(0);
  });
});

describe("verifyWaiaSignature (anti-replay)", () => {
  const T = "1762224357";
  const raw = JSON.stringify({ a: 1 });
  const now = Number(T) * 1000 + 1000;

  it("acepta firma válida con prefijo sha256= y timestamp reciente", async () => {
    const s = await hmacHex("whsec", `${T}.${raw}`);
    expect(await verifyWaiaSignature(raw, `sha256=${s}`, T, "whsec", now)).toBe(true);
  });

  it("acepta timestamp en milisegundos", async () => {
    const tms = String(Number(T) * 1000);
    const s = await hmacHex("whsec", `${tms}.${raw}`);
    expect(await verifyWaiaSignature(raw, `sha256=${s}`, tms, "whsec", now)).toBe(true);
  });

  it("rechaza si pasaron más de 5 min (replay), en ambos sentidos", async () => {
    const s = await hmacHex("whsec", `${T}.${raw}`);
    expect(await verifyWaiaSignature(raw, `sha256=${s}`, T, "whsec", now + 6 * 60_000)).toBe(false);
    expect(await verifyWaiaSignature(raw, `sha256=${s}`, T, "whsec", now - 6 * 60_000 - 1000)).toBe(false);
  });

  it("rechaza cuerpo alterado y firma incorrecta", async () => {
    const s = await hmacHex("whsec", `${T}.${raw}`);
    expect(await verifyWaiaSignature(raw + " ", `sha256=${s}`, T, "whsec", now)).toBe(false);
    expect(await verifyWaiaSignature(raw, "sha256=deadbeef", T, "whsec", now)).toBe(false);
  });

  it("fail-closed sin secret, firma, timestamp o con timestamp basura", async () => {
    const s = await hmacHex("whsec", `${T}.${raw}`);
    expect(await verifyWaiaSignature(raw, `sha256=${s}`, T, undefined, now)).toBe(false);
    expect(await verifyWaiaSignature(raw, null, T, "whsec", now)).toBe(false);
    expect(await verifyWaiaSignature(raw, `sha256=${s}`, null, "whsec", now)).toBe(false);
    expect(await verifyWaiaSignature(raw, `sha256=${s}`, "no-es-fecha", "whsec", now)).toBe(false);
  });
});

describe("waiaOwnerTakeover (coexistencia)", () => {
  beforeEach(() => {
    setPausedUntil.mockClear();
    getOrCreate.mockClear();
  });

  it("message.echo → pausa la conversación del cliente (data.message.to)", async () => {
    const paused = await waiaOwnerTakeover(echo("+52 81 4580 3756") as any, env);
    expect(paused).toBe(true);
    expect(getOrCreate).toHaveBeenCalledWith("waia", "528145803756", "Joe");
    expect(setPausedUntil).toHaveBeenCalledWith("waia:5218145803756", expect.any(Number));
  });

  it("un evento que no es echo → NO pausa", async () => {
    const paused = await waiaOwnerTakeover(received({ from: "1", type: "text", text: { body: "x" } }) as any, env);
    expect(paused).toBe(false);
    expect(setPausedUntil).not.toHaveBeenCalled();
  });
});

describe("envío", () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    fetchMock = vi.fn(async () => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  const call = (i = 0) => {
    const [url, init] = fetchMock.mock.calls[i] as [string, RequestInit];
    return { url, headers: init.headers as Record<string, string>, body: JSON.parse(init.body as string) };
  };

  it("texto: Bearer + Idempotency-Key UUID + connectionId + to solo dígitos", async () => {
    await waiaAdapter.sendReply(
      { channel: "waia", channelUserId: "+52 1 55 1234 5678", chunks: ["hola"] },
      env,
    );
    const { url, headers, body } = call();
    expect(url).toBe("https://api.waiaconnect.com/v1/messages");
    expect(headers.Authorization).toBe("Bearer wc_live_k");
    expect(headers["Idempotency-Key"]).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    expect(body).toEqual({ connectionId: "conn_1", to: "5215512345678", type: "text", text: { body: "hola" } });
  });

  it("cada mensaje lleva su propio Idempotency-Key", async () => {
    await waiaAdapter.sendReply(
      { channel: "waia", channelUserId: "5215512345678", chunks: ["a", "b"], interChunkDelayMs: 0 },
      env,
    );
    expect(call(0).headers["Idempotency-Key"]).not.toBe(call(1).headers["Idempotency-Key"]);
  });

  it("media: imagen y PDF salen por link público, después del texto", async () => {
    await waiaAdapter.sendReply(
      {
        channel: "waia",
        channelUserId: "5215512345678",
        chunks: ["mira"],
        media: [
          { kind: "image", url: "https://bot.example.com/media/x.jpg", caption: "foto" },
          { kind: "file", url: "https://bot.example.com/media/c.pdf", filename: "cotizacion.pdf" },
        ],
      },
      env,
    );
    expect(call(0).body.type).toBe("text");
    expect(call(1).body).toMatchObject({ type: "image", image: { link: "https://bot.example.com/media/x.jpg", caption: "foto" } });
    expect(call(2).body).toMatchObject({
      type: "document",
      document: { link: "https://bot.example.com/media/c.pdf", filename: "cotizacion.pdf" },
    });
  });

  it("sin WAIA_API_KEY o WAIA_CONNECTION_ID lanza", async () => {
    const r = { channel: "waia" as const, channelUserId: "1", chunks: ["x"] };
    await expect(waiaAdapter.sendReply(r, { WAIA_API_KEY: "k" } as any)).rejects.toThrow(/WAIA_CONNECTION_ID/);
    await expect(waiaAdapter.sendReply(r, { WAIA_CONNECTION_ID: "c" } as any)).rejects.toThrow(/WAIA_API_KEY/);
  });

  it("plantilla: language es string + components con {{1}}", async () => {
    await sendWaiaTemplate(env, "+5215512345678", "reenganche", "es", ["Joe"]);
    expect(call().body).toEqual({
      connectionId: "conn_1",
      to: "5215512345678",
      type: "template",
      template: {
        name: "reenganche",
        language: "es",
        components: [{ type: "body", parameters: [{ type: "text", text: "Joe" }] }],
      },
    });
  });

  it("plantilla sin parámetros omite components; idioma vacío cae a es", async () => {
    await sendWaiaTemplate(env, "5215512345678", "hola", "", []);
    expect(call().body.template).toEqual({ name: "hola", language: "es" });
  });

  it("plantilla rechazada lanza con status y cuerpo", async () => {
    fetchMock.mockResolvedValueOnce(new Response("template not approved", { status: 400 }));
    await expect(sendWaiaTemplate(env, "1", "x", "es")).rejects.toThrow(/waia template 400: template not approved/);
  });
});

describe("serveWaiaMedia (proxy firmado)", () => {
  afterEach(() => vi.unstubAllGlobals());

  async function signed(id: string, exp: number) {
    return hmacHex("whsec", `${id}.${exp}`);
  }

  it("firma válida → baja de /v1/media/{id} con Bearer y devuelve los bytes", async () => {
    const fetchMock = vi.fn(async () => new Response("PDFBYTES", { status: 200, headers: { "content-type": "application/pdf" } }));
    vi.stubGlobal("fetch", fetchMock);
    const exp = Date.now() + 60_000;
    const res = await serveWaiaMedia("DOC1", String(exp), await signed("DOC1", exp), env);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/pdf");
    expect(await res.text()).toBe("PDFBYTES");
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.waiaconnect.com/v1/media/DOC1");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer wc_live_k");
  });

  it("firma mala → 403, vencida → 410, sin params → 400, sin config → 404; nunca llama a WAIA", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const exp = Date.now() + 60_000;
    expect((await serveWaiaMedia("DOC1", String(exp), "00", env)).status).toBe(403);
    const old = Date.now() - 1000;
    expect((await serveWaiaMedia("DOC1", String(old), await signed("DOC1", old), env)).status).toBe(410);
    expect((await serveWaiaMedia("DOC1", null, null, env)).status).toBe(400);
    expect((await serveWaiaMedia("DOC1", String(exp), "x", {} as any)).status).toBe(404);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("la firma de un id no sirve para otro id", async () => {
    vi.stubGlobal("fetch", vi.fn());
    const exp = Date.now() + 60_000;
    const res = await serveWaiaMedia("OTRO", String(exp), await signed("DOC1", exp), env);
    expect(res.status).toBe(403);
  });
});
