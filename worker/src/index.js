const JSON_PATH = "data/productos.json";
const IMAGE_PREFIX = "assets/productos/";
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const CATEGORIES = new Set(["hogar", "superficies", "accesorios"]);

function json(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...headers } });
}

function corsHeaders(request, env) {
  const origin = request.headers.get("Origin");
  const headers = { "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type, Authorization", "Access-Control-Max-Age": "86400", "Vary": "Origin" };
  if (origin && origin === env.PUBLIC_ORIGIN) headers["Access-Control-Allow-Origin"] = origin;
  return headers;
}

function b64url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function fromB64url(value) {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, "=")), char => char.charCodeAt(0));
}

async function hmacKey(secret) {
  return crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}

async function createSession(env) {
  const payload = b64url(new TextEncoder().encode(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 8 * 60 * 60 })));
  const signature = new Uint8Array(await crypto.subtle.sign("HMAC", await hmacKey(env.SESSION_SECRET), new TextEncoder().encode(payload)));
  return `${payload}.${b64url(signature)}`;
}

async function validSession(request, env) {
  const token = (request.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  const [payload, signature, extra] = token.split(".");
  if (!payload || !signature || extra) return false;
  try {
    const claims = JSON.parse(new TextDecoder().decode(fromB64url(payload)));
    return claims.exp > Math.floor(Date.now() / 1000) && await crypto.subtle.verify("HMAC", await hmacKey(env.SESSION_SECRET), fromB64url(signature), new TextEncoder().encode(payload));
  } catch { return false; }
}

function githubHeaders(env) {
  return { Authorization: `Bearer ${env.GITHUB_TOKEN}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "nova-limpieza-catalog-worker" };
}

function githubUrl(path, env) {
  return `https://api.github.com/repos/${encodeURIComponent(env.GITHUB_OWNER)}/${encodeURIComponent(env.GITHUB_REPO)}/contents/${path.split("/").map(encodeURIComponent).join("/")}?ref=${encodeURIComponent(env.GITHUB_BRANCH)}`;
}

async function readFile(path, env) {
  const response = await fetch(githubUrl(path, env), { headers: githubHeaders(env) });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`GitHub no pudo leer ${path} (${response.status}).`);
  const file = await response.json();
  const bytes = Uint8Array.from(atob(file.content.replace(/\s/g, "")), char => char.charCodeAt(0));
  return { sha: file.sha, content: new TextDecoder().decode(bytes) };
}

async function writeFile(path, content, message, env, sha) {
  const bytes = content instanceof Uint8Array ? content : new TextEncoder().encode(content);
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 0x8000) binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  const response = await fetch(`https://api.github.com/repos/${encodeURIComponent(env.GITHUB_OWNER)}/${encodeURIComponent(env.GITHUB_REPO)}/contents/${path.split("/").map(encodeURIComponent).join("/")}`, {
    method: "PUT",
    headers: githubHeaders(env),
    body: JSON.stringify({ message, content: btoa(binary), branch: env.GITHUB_BRANCH, ...(sha ? { sha } : {}) })
  });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(`GitHub no pudo guardar ${path}: ${body.message || response.status}.`);
  }
  return (await response.json()).content.sha;
}

async function deleteFile(path, message, env) {
  const metadataResponse = await fetch(githubUrl(path, env), { headers: githubHeaders(env) });
  if (metadataResponse.status === 404) return;
  if (!metadataResponse.ok) throw new Error(`GitHub no pudo consultar ${path} (${metadataResponse.status}).`);
  const file = await metadataResponse.json();
  const response = await fetch(`https://api.github.com/repos/${encodeURIComponent(env.GITHUB_OWNER)}/${encodeURIComponent(env.GITHUB_REPO)}/contents/${path.split("/").map(encodeURIComponent).join("/")}`, {
    method: "DELETE", headers: githubHeaders(env), body: JSON.stringify({ message, sha: file.sha, branch: env.GITHUB_BRANCH })
  });
  if (!response.ok && response.status !== 404) throw new Error(`GitHub no pudo eliminar ${path} (${response.status}).`);
}

function validateProduct(product) {
  if (!product || typeof product !== "object" || typeof product.id !== "string" || !/^[\w-]{1,80}$/.test(product.id)) throw new Error("ID de producto inválido.");
  if (typeof product.name !== "string" || !product.name.trim() || product.name.length > 70) throw new Error("El nombre debe tener entre 1 y 70 caracteres.");
  if (typeof product.description !== "string" || !product.description.trim() || product.description.length > 220) throw new Error("La descripción debe tener entre 1 y 220 caracteres.");
  if (!Number.isFinite(product.price) || product.price < 0 || product.price > 1000000000) throw new Error("El precio no es válido.");
  if (!CATEGORIES.has(product.category)) throw new Error("La categoría no es válida.");
  if (typeof product.available !== "boolean") throw new Error("El estado de disponibilidad no es válido.");
}

async function saveCatalog(products, env, expectedSha) {
  const existing = expectedSha ? null : await readFile(JSON_PATH, env);
  const catalog = { version: 1, updatedAt: new Date().toISOString(), products };
  return writeFile(JSON_PATH, JSON.stringify(catalog, null, 2) + "\n", "Actualizar catálogo Nova Limpieza", env, expectedSha || existing?.sha);
}

async function handle(request, env) {
  const url = new URL(request.url);
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders(request, env) });
  const requestSize = Number(request.headers.get("Content-Length") || 0);
  const maxBody = url.pathname === "/auth/login" ? 4096 : 8 * 1024 * 1024;
  if (request.method === "POST" && requestSize > maxBody) return json({ error: "La solicitud supera el tamaño permitido." }, 413, corsHeaders(request, env));
  if (request.headers.get("Origin") && request.headers.get("Origin") !== env.PUBLIC_ORIGIN) return json({ error: "Origen no autorizado." }, 403, corsHeaders(request, env));

  if (request.method === "GET" && url.pathname === "/catalog") {
    try {
      const file = await readFile(JSON_PATH, env);
      if (!file) return json({ error: "No existe data/productos.json en el repositorio." }, 404, corsHeaders(request, env));
      return new Response(file.content, { headers: { ...corsHeaders(request, env), "Content-Type": "application/json; charset=utf-8", "Cache-Control": "public, max-age=30, s-maxage=30" } });
    } catch (error) { return json({ error: error.message }, 502, corsHeaders(request, env)); }
  }
  if (request.method === "POST" && url.pathname === "/auth/login") {
    const clientIp = request.headers.get("CF-Connecting-IP") || "unknown";
    const limit = await env.LOGIN_RATE_LIMIT.limit({ key: clientIp });
    if (!limit.success) return json({ error: "Demasiados intentos. Esperá un minuto y volvé a probar." }, 429, corsHeaders(request, env));
    const body = await request.json().catch(() => ({}));
    const submitted = new TextEncoder().encode(typeof body.password === "string" ? body.password : "");
    const expected = new TextEncoder().encode(env.ADMIN_PASSWORD || "");
    const digest = value => crypto.subtle.digest("SHA-256", value);
    const [a, b] = await Promise.all([digest(submitted), digest(expected)]);
    // Compare fixed-size digests without early exit.
    const digestA = new Uint8Array(a);
    const digestB = new Uint8Array(b);
    let diff = 0;
    for (let i = 0; i < digestA.length; i++) diff |= digestA[i] ^ digestB[i];
    if (expected.length < 16 || submitted.length !== expected.length || diff !== 0) return json({ error: "Contraseña incorrecta." }, 401, corsHeaders(request, env));
    return json({ token: await createSession(env) }, 200, corsHeaders(request, env));
  }
  if (url.pathname.startsWith("/auth/") && request.method === "GET" && url.pathname === "/auth/session") {
    const authenticated = await validSession(request, env);
    return json({ authenticated }, authenticated ? 200 : 401, corsHeaders(request, env));
  }
  if (url.pathname === "/auth/logout" && request.method === "POST") return json({ ok: true }, 200, corsHeaders(request, env));

  if (!url.pathname.startsWith("/products/") || request.method !== "POST") return json({ error: "No encontrado." }, 404, corsHeaders(request, env));
  if (!(await validSession(request, env))) return json({ error: "Iniciá sesión para continuar." }, 401, corsHeaders(request, env));

  try {
    const body = await request.json();
    const existingFile = await readFile(JSON_PATH, env);
    if (!existingFile) throw new Error("No existe el catálogo JSON en GitHub.");
    const catalog = JSON.parse(existingFile.content);
    if (!Array.isArray(catalog.products)) throw new Error("El catálogo en GitHub tiene un formato inválido.");

    if (url.pathname === "/products/upsert") {
      const product = body.product;
      validateProduct(product);
      const index = catalog.products.findIndex(item => item.id === product.id);
      const prior = index >= 0 ? catalog.products[index] : null;
      let uploadedPath = null;
      if (body.imageData) {
        if (typeof body.imageData !== "string" || !body.imageData.startsWith("data:image/")) throw new Error("El archivo recibido no es una imagen.");
        const match = body.imageData.match(/^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/);
        if (!match) throw new Error("Usá una imagen JPG, PNG o WEBP.");
        const bytes = Uint8Array.from(atob(match[2]), char => char.charCodeAt(0));
        if (bytes.length > MAX_IMAGE_BYTES) throw new Error("La imagen optimizada supera los 5 MB.");
        uploadedPath = `${IMAGE_PREFIX}${crypto.randomUUID()}.jpg`;
        await writeFile(uploadedPath, bytes, "Agregar imagen de producto Nova Limpieza", env);
        product.imagePath = uploadedPath;
        product.image = uploadedPath;
      } else if (prior) {
        product.image = prior.image;
        product.imagePath = prior.imagePath ?? null;
      } else if (typeof product.image !== "string" || !product.image.startsWith("https://")) {
        throw new Error("El producto nuevo necesita una imagen.");
      }
      const next = [...catalog.products];
      if (index >= 0) next[index] = product;
      else next.push(product);
      try { await saveCatalog(next, env, existingFile.sha); }
      catch (error) {
        if (uploadedPath) await deleteFile(uploadedPath, "Revertir imagen de producto fallida", env).catch(() => {});
        throw error;
      }
      if (uploadedPath && prior?.imagePath?.startsWith(IMAGE_PREFIX)) await deleteFile(prior.imagePath, "Eliminar imagen reemplazada de Nova Limpieza", env).catch(() => {});
      return json({ ok: true, product }, 200, corsHeaders(request, env));
    }

    if (url.pathname === "/products/delete") {
      if (typeof body.id !== "string") throw new Error("ID de producto inválido.");
      const product = catalog.products.find(item => item.id === body.id);
      if (!product) return json({ error: "El producto ya no existe." }, 404, corsHeaders(request, env));
      await saveCatalog(catalog.products.filter(item => item.id !== body.id), env, existingFile.sha);
      let imageRemoved = true;
      if (product.imagePath?.startsWith(IMAGE_PREFIX)) {
        try { await deleteFile(product.imagePath, "Eliminar imagen de producto Nova Limpieza", env); }
        catch { imageRemoved = false; }
      }
      return json({ ok: true, imageRemoved }, 200, corsHeaders(request, env));
    }
    return json({ error: "Operación no encontrada." }, 404, corsHeaders(request, env));
  } catch (error) { return json({ error: error.message || "Error al guardar los cambios." }, 400, corsHeaders(request, env)); }
}

export default {
  async fetch(request, env) {
    try { return await handle(request, env); }
    catch (error) { return json({ error: error.message || "Error interno." }, 500, corsHeaders(request, env)); }
  }
};
