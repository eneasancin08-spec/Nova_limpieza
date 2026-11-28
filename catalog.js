// Catálogo público en JSON, con escritura autenticada mediante Cloudflare Worker.
(() => {
  const CATALOG_URL = "data/productos.json";
  const API_URL = window.NOVA_API_URL || "";
  const money = value => new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS", maximumFractionDigits: 0 }).format(value);

  async function load() {
    if (API_URL && !API_URL.includes("TU-CUENTA")) {
      try {
        const response = await fetch(`${API_URL.replace(/\/$/, "")}/catalog?v=${Date.now()}`, { cache: "no-store" });
        if (response.ok) {
          const data = await response.json();
          if (Array.isArray(data.products)) return data.products;
        }
      } catch { /* El JSON estático permite cargar el catálogo mientras el Worker se recupera. */ }
    }
    const response = await fetch(`${CATALOG_URL}?v=${Date.now()}`, { cache: "no-store" });
    if (!response.ok) throw new Error("No se pudo cargar el catálogo.");
    const data = await response.json();
    if (!Array.isArray(data.products)) throw new Error("El catálogo tiene un formato inválido.");
    return data.products;
  }

  async function api(path, options = {}) {
    if (!API_URL) throw new Error("Falta configurar la dirección del servicio de administración.");
    const token = sessionStorage.getItem("novaAdminToken");
    const response = await fetch(`${API_URL.replace(/\/$/, "")}${path}`, {
      ...options,
      credentials: "include",
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(options.headers || {}) }
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.error || "No se pudo completar la operación.");
    return body;
  }

  window.NovaCatalog = { load, api, money };
})();
