// Panel del catálogo. La autenticación y las escrituras se validan en Cloudflare Worker.
(() => {
  const { load, api, money } = window.NovaCatalog;
  const form = document.getElementById("productForm");
  let products = [];
  let editingId = null;
  let photoPreviewUrl = "";

  const text = (tag, className, value) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    node.textContent = value;
    return node;
  };
  const feedback = (message, type = "success") => {
    const node = document.getElementById("adminFeedback");
    node.textContent = message;
    node.dataset.type = type;
  };
  const loginFeedback = message => { document.getElementById("loginFeedback").textContent = message; };

  function renderProducts() {
    const list = document.getElementById("adminProductList");
    document.getElementById("adminProductCount").textContent = products.length;
    list.replaceChildren();
    if (!products.length) list.append(text("p", "admin-empty", "Todavía no hay productos publicados."));
    for (const product of products) {
      const row = document.createElement("div");
      row.className = "admin-product-row";
      const image = document.createElement("img");
      image.src = product.image;
      image.alt = "";
      image.loading = "lazy";
      const details = document.createElement("div");
      details.className = "admin-product-details";
      const state = product.available === false ? " · No disponible" : "";
      details.append(text("strong", "", product.name), text("span", "", `${money(Number(product.price))} · ${product.category}${state}`));
      const actions = document.createElement("div");
      actions.className = "admin-product-actions";
      const edit = text("button", "admin-edit", "Editar");
      edit.type = "button";
      edit.dataset.editProduct = product.id;
      const remove = text("button", "admin-remove", "Quitar");
      remove.type = "button";
      remove.dataset.removeProduct = product.id;
      remove.setAttribute("aria-label", `Quitar ${product.name} del catálogo`);
      actions.append(edit, remove);
      row.append(image, details, actions);
      list.append(row);
    }
  }

  async function refreshProducts() {
    try {
      products = await load();
      renderProducts();
    } catch (error) {
      feedback(error.message, "error");
    }
  }

  function resetForm() {
    editingId = null;
    form.reset();
    document.getElementById("productAvailable").checked = true;
    document.getElementById("productPhoto").required = true;
    document.getElementById("photoPreview").hidden = true;
    document.getElementById("photoPreviewImage").removeAttribute("src");
    if (photoPreviewUrl) URL.revokeObjectURL(photoPreviewUrl);
    photoPreviewUrl = "";
    form.querySelector("button[type='submit']").innerHTML = "Agregar producto <span>＋</span>";
    document.getElementById("cancelEdit").hidden = true;
  }

  async function initialize() {
    if (!window.NOVA_API_URL || window.NOVA_API_URL.includes("TU-CUENTA")) {
      loginFeedback("Configurá la URL del Worker en worker-config.js para habilitar el acceso.");
      document.querySelector("#adminLoginForm button[type='submit']").disabled = true;
      return;
    }
    try {
      const session = await api("/auth/session", { method: "GET", headers: {} });
      if (session.authenticated) await showWorkspace();
    } catch { /* La sesión aún no se inició. */ }
  }

  async function showWorkspace() {
    document.getElementById("adminLogin").hidden = true;
    document.getElementById("adminWorkspace").hidden = false;
    await refreshProducts();
    document.getElementById("productName").focus();
  }

  document.getElementById("adminLoginForm").addEventListener("submit", async event => {
    event.preventDefault();
    const button = event.currentTarget.querySelector("button[type='submit']");
    button.disabled = true;
    loginFeedback("Verificando acceso…");
    try {
      const session = await api("/auth/login", { method: "POST", body: JSON.stringify({ password: document.getElementById("adminPassword").value }) });
      sessionStorage.setItem("novaAdminToken", session.token);
      document.getElementById("adminPassword").value = "";
      await showWorkspace();
    } catch (error) {
      loginFeedback(error.message);
      document.getElementById("adminPassword").value = "";
    } finally { button.disabled = false; }
  });

  document.getElementById("adminLogout").addEventListener("click", async () => {
    try { await api("/auth/logout", { method: "POST", body: "{}" }); } catch { /* Se cierra el panel aunque falle la red. */ }
    sessionStorage.removeItem("novaAdminToken");
    document.getElementById("adminWorkspace").hidden = true;
    document.getElementById("adminLogin").hidden = false;
    loginFeedback("Sesión cerrada.");
  });

  document.getElementById("productPhoto").addEventListener("change", event => {
    const file = event.target.files[0];
    const preview = document.getElementById("photoPreview");
    if (photoPreviewUrl) URL.revokeObjectURL(photoPreviewUrl);
    photoPreviewUrl = "";
    if (!file) { preview.hidden = true; return; }
    if (!file.type.startsWith("image/")) {
      event.target.value = "";
      preview.hidden = true;
      feedback("Elegí una imagen JPG, PNG o WEBP.", "error");
      return;
    }
    photoPreviewUrl = URL.createObjectURL(file);
    document.getElementById("photoPreviewImage").src = photoPreviewUrl;
    preview.hidden = false;
  });

  document.getElementById("cancelEdit").addEventListener("click", resetForm);

  function resizeImage(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const image = new Image();
      image.onload = () => {
        const scale = Math.min(1, 1000 / Math.max(image.naturalWidth, image.naturalHeight));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
        canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
        URL.revokeObjectURL(url);
        canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error("No se pudo preparar la imagen.")), "image/jpeg", 0.78);
      };
      image.onerror = () => { URL.revokeObjectURL(url); reject(new Error("No se pudo abrir la imagen.")); };
      image.src = url;
    });
  }

  form.addEventListener("submit", async event => {
    event.preventDefault();
    const button = form.querySelector("button[type='submit']");
    const photo = document.getElementById("productPhoto").files[0];
    if (!editingId && !photo) { feedback("Agregá una foto para publicar el producto.", "error"); return; }
    button.disabled = true;
    const wasEditing = Boolean(editingId);
    button.textContent = photo ? "Preparando imagen…" : "Guardando…";
    try {
      const previous = products.find(product => product.id === editingId);
      const product = {
        ...(previous || {}),
        id: editingId || crypto.randomUUID(),
        name: document.getElementById("productName").value.trim(),
        price: Number(document.getElementById("productPrice").value),
        description: document.getElementById("productDescription").value.trim(),
        category: document.getElementById("productCategory").value,
        available: document.getElementById("productAvailable").checked
      };
      let imageData = null;
      if (photo) {
        const blob = await resizeImage(photo);
        imageData = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result);
          reader.onerror = () => reject(new Error("No se pudo leer la imagen."));
          reader.readAsDataURL(blob);
        });
      }
      await api("/products/upsert", { method: "POST", body: JSON.stringify({ product, imageData }) });
      resetForm();
      await refreshProducts();
      feedback(wasEditing ? "Producto actualizado." : "Producto agregado y publicado.");
    } catch (error) { feedback(error.message, "error"); }
    finally {
      button.disabled = false;
      if (editingId) button.textContent = "Guardar cambios";
      else button.innerHTML = "Agregar producto <span>＋</span>";
    }
  });

  document.getElementById("adminProductList").addEventListener("click", async event => {
    const editButton = event.target.closest("[data-edit-product]");
    if (editButton) {
      const product = products.find(item => item.id === editButton.dataset.editProduct);
      if (!product) return;
      editingId = product.id;
      document.getElementById("productName").value = product.name;
      document.getElementById("productPrice").value = product.price;
      document.getElementById("productDescription").value = product.description;
      document.getElementById("productCategory").value = product.category;
      document.getElementById("productAvailable").checked = product.available !== false;
      document.getElementById("productPhoto").required = false;
      document.getElementById("photoPreviewImage").src = product.image;
      document.getElementById("photoPreview").hidden = false;
      form.querySelector("button[type='submit']").textContent = "Guardar cambios";
      document.getElementById("cancelEdit").hidden = false;
      document.getElementById("productName").focus();
      return;
    }
    const removeButton = event.target.closest("[data-remove-product]");
    if (!removeButton) return;
    const product = products.find(item => item.id === removeButton.dataset.removeProduct);
    if (!product || !window.confirm(`¿Querés quitar “${product.name}” del catálogo para todos?`)) return;
    removeButton.disabled = true;
    try {
      const result = await api("/products/delete", { method: "POST", body: JSON.stringify({ id: product.id }) });
      await refreshProducts();
      feedback(result.imageRemoved ? `${product.name} se quitó del catálogo.` : `${product.name} se quitó; la foto antigua quedó en el repositorio.`, result.imageRemoved ? "success" : "error");
    } catch (error) { removeButton.disabled = false; feedback(error.message, "error"); }
  });

  initialize();
})();
