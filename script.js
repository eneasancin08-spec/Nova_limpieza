// Interacciones de la tienda Nova Limpieza.
const cart = [];
const WHATSAPP_NUMBER = "543816165509"; // Número de WhatsApp del negocio en formato internacional, solo dígitos.

const DEFAULT_WHATSAPP_MESSAGE = "¡Hola! Quería hacer una consulta sobre los productos o promociones de Nova Limpieza. ¿Me podrían brindar más información? ¡Gracias!";
const { load: loadCatalog, money, subscribe: subscribeCatalog } = window.NovaCatalog;
let products = [];
let activeFilter = "all";

function showToast(message) {
  const toast = document.getElementById("toast");
  toast.textContent = message;
  toast.classList.add("show");
  window.clearTimeout(showToast.timer);
  showToast.timer = window.setTimeout(() => toast.classList.remove("show"), 2600);
}

function makeTextElement(tagName, className, text) {
  const element = document.createElement(tagName);
  if (className) element.className = className;
  element.textContent = text;
  return element;
}

function renderProducts() {
  const grid = document.getElementById("productGrid");
  const shownProducts = products.filter(product => product.available !== false && (activeFilter === "all" || product.category === activeFilter));
  grid.replaceChildren();
  if (!shownProducts.length) {
    const message = activeFilter === "all" ? "Todavía no hay productos publicados." : "No hay productos en esta categoría todavía.";
    grid.append(makeTextElement("p", "products-empty", message));
    return;
  }

  shownProducts.forEach(product => {
    const card = document.createElement("article");
    card.className = "product-card";
    card.dataset.category = product.category;
    const photoWrap = document.createElement("div");
    photoWrap.className = "product-image";
    const photo = document.createElement("img");
    photo.src = product.image;
    photo.alt = product.name;
    photo.loading = "lazy";
    photoWrap.append(photo);

    const info = document.createElement("div");
    info.className = "product-info";
    const descriptionWrap = document.createElement("div");
    descriptionWrap.append(makeTextElement("h3", "", product.name), makeTextElement("p", "", product.description));
    const bottom = document.createElement("div");
    bottom.className = "product-bottom";
    bottom.append(makeTextElement("strong", "", money(Number(product.price))));
    const addButton = makeTextElement("button", "add-btn", "+");
    addButton.type = "button";
    addButton.dataset.addProduct = product.id;
    addButton.setAttribute("aria-label", `Agregar ${product.name} al pedido`);
    bottom.append(addButton);
    info.append(descriptionWrap, bottom);
    card.append(photoWrap, info);
    grid.append(card);
  });
}

function renderCart() {
  const container = document.getElementById("cartItems");
  const availableItems = cart.filter(item => products.some(product => product.id === item.id));
  if (availableItems.length !== cart.length) cart.splice(0, cart.length, ...availableItems);
  const count = cart.reduce((sum, item) => sum + item.quantity, 0);
  const total = cart.reduce((sum, item) => {
    const product = products.find(current => current.id === item.id);
    return sum + (product ? Number(product.price) * item.quantity : 0);
  }, 0);
  document.getElementById("cartCount").textContent = count;
  document.getElementById("cartTotal").textContent = money(total);
  container.replaceChildren();

  if (!cart.length) {
    container.append(makeTextElement("p", "empty-cart", "Todavía no agregaste productos. ¡Elegí tus favoritos!"));
    return;
  }
  cart.forEach(item => {
    const product = products.find(current => current.id === item.id);
    if (!product) return;
    const line = document.createElement("div");
    line.className = "cart-line";
    const details = document.createElement("div");
    details.append(makeTextElement("strong", "", product.name), makeTextElement("small", "", `${item.quantity} × ${money(Number(product.price))}`));
    const actions = document.createElement("div");
    actions.append(makeTextElement("strong", "", money(Number(product.price) * item.quantity)));
    const remove = makeTextElement("button", "remove-item", "Quitar");
    remove.type = "button";
    remove.dataset.removeCartItem = product.id;
    remove.setAttribute("aria-label", `Quitar una unidad de ${product.name}`);
    actions.append(" ", remove);
    line.append(details, actions);
    container.append(line);
  });
}

const filterRow = document.getElementById("productFilters");
filterRow.addEventListener("click", event => {
  const button = event.target.closest("[data-filter]");
  if (!button) return;
  filterRow.querySelectorAll(".filter-btn").forEach(filter => filter.classList.toggle("active", filter === button));
  activeFilter = button.dataset.filter;
  renderProducts();
});

document.getElementById("productGrid").addEventListener("click", event => {
  const button = event.target.closest("[data-add-product]");
  if (!button) return;
  const product = products.find(item => item.id === button.dataset.addProduct);
  if (!product) return;
  const existing = cart.find(item => item.id === product.id);
  if (existing) existing.quantity += 1;
  else cart.push({ id: product.id, quantity: 1 });
  renderCart();
  showToast(`${product.name} agregado al pedido`);
});

document.getElementById("cartItems").addEventListener("click", event => {
  const button = event.target.closest("[data-remove-cart-item]");
  if (!button) return;
  const item = cart.find(current => current.id === button.dataset.removeCartItem);
  if (!item) return;
  item.quantity -= 1;
  if (item.quantity <= 0) cart.splice(cart.indexOf(item), 1);
  renderCart();
});

function formatCartOptions(item, product) {
  const values = [item.variant, item.variants, item.extras, item.modifications, product.variant, product.variants, product.extras, product.modifications]
    .flatMap(value => Array.isArray(value) ? value : value ? [value] : [])
    .map(value => typeof value === "string" ? value : value.name || value.label || value.value || "")
    .filter(Boolean);
  return [...new Set(values)];
}

function buildWhatsAppMessage() {
  if (!cart.length) {
    return DEFAULT_WHATSAPP_MESSAGE;
  }

  let total = 0;
  const lines = cart.map(item => {
    const product = products.find(current => current.id === item.id);
    if (!product) return "";
    const quantity = Number(item.quantity) || 0;
    const unitPrice = Number(product.price) || 0;
    const subtotal = unitPrice * quantity;
    total += subtotal;
    const options = formatCartOptions(item, product);
    const optionLine = options.length ? `\n  Detalles: ${options.join(", ")}` : "";
    return `• ${product.name} x${quantity}${optionLine}\n  Precio individual: ${money(unitPrice)}\n  Subtotal: ${money(subtotal)}`;
  }).filter(Boolean);

  return `¡Hola! Quisiera realizar el siguiente pedido de Nova Limpieza:\n\n*Mi pedido:*\n\n${lines.join("\n\n")}\n\n--------------------\n*Total: ${money(total)}*\n\n¿Me podrían confirmar el pedido? ¡Gracias!`;
}

function openWhatsAppChat(message) {
  if (!/^\d{10,15}$/.test(WHATSAPP_NUMBER)) {
    showToast("Configurá el número de WhatsApp en WHATSAPP_NUMBER, al inicio de script.js");
    return;
  }
  const encodedMessage = encodeURIComponent(message);
  const whatsappUrl = `https://wa.me/${WHATSAPP_NUMBER}?text=${encodedMessage}`;
  window.open(whatsappUrl, "_blank", "noopener,noreferrer");
}

document.getElementById("checkoutBtn").addEventListener("click", () => {
  openWhatsAppChat(buildWhatsAppMessage());
});

document.getElementById("contactWhatsAppBtn").addEventListener("click", () => {
  openWhatsAppChat(DEFAULT_WHATSAPP_MESSAGE);
});

async function refreshCatalog() {
  try {
    products = await loadCatalog();
    renderProducts();
    renderCart();
  } catch (error) {
    showToast("No se pudo cargar el catálogo. Revisá la conexión.");
    console.error("Error al cargar los productos:", error);
  }
}

// El sitio es estático: consulta periódicamente el JSON para ver nuevas publicaciones.
window.setInterval(refreshCatalog, 60_000);

const menuToggle = document.getElementById("menuToggle");
const navLinks = document.getElementById("navLinks");
menuToggle.addEventListener("click", () => {
  const isOpen = navLinks.classList.toggle("open");
  menuToggle.setAttribute("aria-expanded", String(isOpen));
});
navLinks.querySelectorAll("a").forEach(link => link.addEventListener("click", () => {
  navLinks.classList.remove("open");
  menuToggle.setAttribute("aria-expanded", "false");
}));


const footerBrand = document.getElementById("footerBrand");
const adminAccessLink = document.getElementById("adminAccessLink");
let footerBrandTaps = 0;
let footerBrandTapTimer;
footerBrand.addEventListener("click", event => {
  event.preventDefault();
  footerBrandTaps += 1;
  window.clearTimeout(footerBrandTapTimer);
  footerBrandTapTimer = window.setTimeout(() => { footerBrandTaps = 0; }, 3500);
  if (footerBrandTaps === 6) {
    footerBrandTaps = 0;
    window.clearTimeout(footerBrandTapTimer);
    adminAccessLink.click();
  }
});

renderProducts();
renderCart();














refreshCatalog();
