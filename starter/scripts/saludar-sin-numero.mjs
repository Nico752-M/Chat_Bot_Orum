// SOLO LEE (no envía nada): busca en WAIA los identificadores tipo CO.xxxx de clientes sin número.
// Uso (PowerShell): $env:WAIA_API_KEY="wc_live_..."; $env:WAIA_CONNECTION_ID="conn_..."; node scripts/buscar-sin-numero.mjs
const { WAIA_API_KEY: key, WAIA_CONNECTION_ID: conn } = process.env;
if (!key || !conn) { console.error("Faltan WAIA_API_KEY o WAIA_CONNECTION_ID."); process.exit(1); }
const BSUID = /\b[A-Z]{2}\.(?:ENT\.)?[A-Za-z0-9]{8,128}\b/g;
const hallados = new Map();
const campos = new Set();

async function leer(ruta) {
  const res = await fetch("https://api.waiaconnect.com/v1" + ruta, { headers: { Authorization: `Bearer ${key}` } });
  const texto = await res.text();
  console.log("GET", ruta, "->", res.status, res.ok ? "" : texto.slice(0, 200));
  if (!res.ok) return null;
  try { return JSON.parse(texto); } catch { return null; }
}

// Recorre la respuesta; recuerda el nombre del contacto más cercano a cada identificador.
function recorrer(v, nombre = "", ruta = "") {
  if (typeof v === "string") {
    if (/^\s*[\[{]/.test(v)) { try { return recorrer(JSON.parse(v), nombre, ruta); } catch {} }
    for (const id of v.match(BSUID) ?? []) if (!hallados.get(id)) hallados.set(id, nombre);
    return;
  }
  if (!v || typeof v !== "object") return;
  const n = v.contacts?.[0]?.profile?.name || v.profile?.name || nombre;
  for (const [k, x] of Object.entries(v)) {
    if (/user_?id|username/i.test(k)) campos.add(`${ruta}.${k}`);
    recorrer(x, n, Array.isArray(v) ? ruta : `${ruta}.${k}`);
  }
}

recorrer(await leer(`/connections/${encodeURIComponent(conn)}/history`));
const hooks = await leer("/webhooks");
const lista = Array.isArray(hooks) ? hooks : (hooks?.data ?? hooks?.webhooks ?? []);
for (const h of lista) if (h?.id) recorrer(await leer(`/webhooks/${encodeURIComponent(h.id)}/deliveries`));

console.log("\nIdentificadores encontrados:", hallados.size);
for (const [id, nombre] of hallados) console.log(" ", id, nombre ? `(${nombre})` : "");
if (campos.size) console.log("Campos de usuario vistos:", [...campos].join(", "));