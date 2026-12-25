import { useEffect, useMemo, useState } from "react";
import { Check, CircleOff, FileUp, Pencil, Plus, RotateCcw, Trash2, X } from "lucide-react";
import type { PublicUser } from "@lared/shared";
import { api } from "../api.js";

type Category = { id: number; nombre: string; colorHex: string; destinoKds: string; orden: number; _count?: { productos: number } };
type Product = {
  id: number; sku: string; nombre: string; nombreCorto: string; categoriaId: number;
  precioVenta: string | number; tipoControl: "DISPONIBILIDAD" | "STOCK_UNITARIO";
  destinoKds: string; disponiblePorDefecto: boolean; disponibleHoy: boolean;
  esCombo: boolean; stockActual: number; stockMinimo: number; activo: boolean;
  categoria: { id: number; nombre: string; colorHex: string };
};
type QuickNote = { id: number; texto: string; orden: number };
type ProductForm = {
  sku: string; nombre: string; nombreCorto: string; categoriaId: number;
  precioVenta: number; tipoControl: Product["tipoControl"]; destinoKds: string;
  disponiblePorDefecto: boolean; esCombo: boolean; stockActual: number; stockMinimo: number;
};
type Preview = { valid: boolean; total: number; categories?: number; errors: Array<{ row: number; message: string }>; preview: Array<Record<string, string>> };

const blankProduct: ProductForm = {
  sku: "", nombre: "", nombreCorto: "", categoriaId: 0, precioVenta: 0,
  tipoControl: "DISPONIBILIDAD", destinoKds: "COCINA", disponiblePorDefecto: true,
  esCombo: false, stockActual: 0, stockMinimo: 0,
};
const entries = ["Ceviche", "Chilcano", "Leche de Tigre"];
const comboFunds = ["Arroz con Mariscos", "Chaufa de Mariscos"];

function ComboSelectorModal({ product, onClose }: { product: Product; onClose: () => void }) {
  const isCombo2 = product.sku === "SKU-069";
  const hasSelection = /^SKU-06[8-9]$|^SKU-07[0-3]$/.test(product.sku);
  const requiresSelection = hasSelection;
  const [step, setStep] = useState(0);
  const [entry, setEntry] = useState("");
  const [fund, setFund] = useState("");
  const [complete, setComplete] = useState(false);

  function chooseEntry(value: string) {
    setEntry(value);
    if (isCombo2) setStep(1);
    else setComplete(true);
  }

  return (
    <div className="modal-backdrop" role="presentation">
      <section className="modal-card" role="dialog" aria-modal="true" aria-labelledby="combo-title">
        <div className="panel-heading">
          <div><p className="eyebrow">{product.sku} · {product.nombreCorto}</p><h2 id="combo-title">{requiresSelection ? "Arma tu combo" : "Combo Mar y Tierra"}</h2></div>
          <button className="icon-button" aria-label="Cerrar" onClick={onClose}><X size={20} /></button>
        </div>
        {!requiresSelection ? (
          <p>Este combo incluye ceviche fijo y no requiere selección adicional.</p>
        ) : complete ? (
          <div className="success-panel"><Check size={24} /><p>Selección lista: {entry}{isCombo2 ? ` + ${fund}` : ""}.</p></div>
        ) : step === 0 ? (
          <>
            <p className="muted">Paso 1 de {isCombo2 ? 2 : 1} · Elige una entrada</p>
            <div className="choice-grid">{entries.map((value) => <button className="choice-button" key={value} onClick={() => chooseEntry(value)}>{value}</button>)}</div>
          </>
        ) : (
          <>
            <p className="muted">Paso 2 de 2 · Elige el fondo</p>
            <div className="choice-grid">{comboFunds.map((value) => <button className="choice-button" key={value} onClick={() => { setFund(value); setComplete(true); }}>{value}</button>)}</div>
          </>
        )}
        {complete && <button className="button button-primary full-width" onClick={onClose}>Listo</button>}
      </section>
    </div>
  );
}

export function CatalogPage({ user }: { user: PublicUser }) {
  const canManage = user.permisos.includes("catalog:manage");
  const canToggle = user.permisos.includes("catalog:availability");
  const [categories, setCategories] = useState<Category[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [notes, setNotes] = useState<QuickNote[]>([]);
  const [categoryId, setCategoryId] = useState<number | "all">("all");
  const [search, setSearch] = useState("");
  const [availabilitySearch, setAvailabilitySearch] = useState("");
  const [includeUnavailable, setIncludeUnavailable] = useState(true);
  const [selectedProduct, setSelectedProduct] = useState<Product>();
  const [form, setForm] = useState<ProductForm>(blankProduct);
  const [editingId, setEditingId] = useState<number>();
  const [formOpen, setFormOpen] = useState(false);
  const [newCategory, setNewCategory] = useState("");
  const [newNote, setNewNote] = useState("");
  const [file, setFile] = useState<File>();
  const [preview, setPreview] = useState<Preview>();
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  async function load() {
    try {
      const [categoryResult, productResult, noteResult] = await Promise.all([
        api<Category[]>("/api/categories"),
        api<Product[]>("/api/products"),
        api<QuickNote[]>("/api/quick-notes"),
      ]);
      setCategories(categoryResult);
      setProducts(productResult);
      setNotes(noteResult);
      setForm((value) => value.categoriaId || !categoryResult[0]
        ? value
        : { ...value, categoriaId: categoryResult[0].id });
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "No se pudo cargar el catálogo.");
    }
  }

  useEffect(() => { void load(); }, []);

  const visibleProducts = useMemo(() => products.filter((product) => (
    (categoryId === "all" || product.categoriaId === categoryId)
    && (includeUnavailable || product.disponibleHoy)
    && `${product.nombre} ${product.nombreCorto} ${product.sku}`.toLocaleLowerCase().includes(search.toLocaleLowerCase())
  )), [products, categoryId, includeUnavailable, search]);
  const quickProducts = products
    .filter((product) => !availabilitySearch
      ? !product.disponibleHoy || !product.disponiblePorDefecto
      : `${product.nombre} ${product.nombreCorto} ${product.sku}`.toLocaleLowerCase().includes(availabilitySearch.toLocaleLowerCase()))
    .slice(0, 12);
  const seasonalCount = products.filter((product) => !product.disponiblePorDefecto).length;
  const unavailableCount = products.filter((product) => !product.disponibleHoy).length;

  function openCreate() {
    setEditingId(undefined);
    setForm({ ...blankProduct, categoriaId: categories[0]?.id ?? 0 });
    setFormOpen(true);
  }

  function openEdit(product: Product) {
    setEditingId(product.id);
    setForm({
      sku: product.sku,
      nombre: product.nombre,
      nombreCorto: product.nombreCorto,
      categoriaId: product.categoriaId,
      precioVenta: Number(product.precioVenta),
      tipoControl: product.tipoControl,
      destinoKds: product.destinoKds,
      disponiblePorDefecto: product.disponiblePorDefecto,
      esCombo: product.esCombo,
      stockActual: product.stockActual,
      stockMinimo: product.stockMinimo,
    });
    setFormOpen(true);
  }

  async function saveProduct(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      const path = editingId ? `/api/products/${editingId}` : "/api/products";
      await api(path, {
        method: editingId ? "PATCH" : "POST",
        body: JSON.stringify(form),
      });
      setFormOpen(false);
      setNotice(editingId ? "Producto actualizado." : "Producto creado.");
      await load();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "No se pudo guardar el producto.");
    } finally {
      setBusy(false);
    }
  }

  async function toggleAvailability(product: Product) {
    try {
      await api(`/api/products/${product.id}/availability`, {
        method: "PATCH",
        body: JSON.stringify({ disponibleHoy: !product.disponibleHoy }),
      });
      setProducts((items) => items.map((item) => item.id === product.id ? { ...item, disponibleHoy: !item.disponibleHoy } : item));
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "No se pudo cambiar la disponibilidad.");
    }
  }

  async function resetAvailability() {
    if (!window.confirm("¿Restablecer la disponibilidad según el catálogo? Los 9 platos estacionales volverán a quedar desactivados.")) return;
    try {
      await api("/api/products/reset-daily-availability", { method: "POST" });
      setNotice("Disponibilidad diaria reiniciada.");
      await load();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "No se pudo reiniciar la disponibilidad.");
    }
  }

  async function createCategory(event: React.FormEvent) {
    event.preventDefault();
    try {
      await api("/api/categories", {
        method: "POST",
        body: JSON.stringify({ nombre: newCategory, destinoKds: "COCINA" }),
      });
      setNewCategory("");
      setNotice("Categoría creada.");
      await load();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "No se pudo crear la categoría.");
    }
  }

  async function deleteCategory(category: Category) {
    if (!window.confirm(`¿Eliminar la categoría ${category.nombre}?`)) return;
    try {
      await api(`/api/categories/${category.id}`, { method: "DELETE" });
      setNotice("Categoría eliminada.");
      await load();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "No se pudo eliminar la categoría.");
    }
  }

  async function addQuickNote(event: React.FormEvent) {
    event.preventDefault();
    try {
      await api("/api/quick-notes", {
        method: "POST",
        body: JSON.stringify({ texto: newNote, orden: notes.length + 1 }),
      });
      setNewNote("");
      await load();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "No se pudo añadir la nota.");
    }
  }

  async function deleteQuickNote(id: number) {
    try {
      await api(`/api/quick-notes/${id}`, { method: "DELETE" });
      await load();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "No se pudo eliminar la nota.");
    }
  }

  async function previewCsv() {
    if (!file) return;
    const data = new FormData();
    data.append("file", file);
    setBusy(true);
    try {
      const result = await api<Preview>("/api/catalog/preview-csv", { method: "POST", body: data });
      setPreview(result);
      setNotice(result.valid ? `Vista previa válida: ${result.total} productos.` : "Corrige los errores antes de importar.");
    } catch (error) {
      setPreview(undefined);
      setNotice(error instanceof Error ? error.message : "No se pudo validar el CSV.");
    } finally {
      setBusy(false);
    }
  }

  async function importCsv() {
    if (!file || !preview?.valid) return;
    const data = new FormData();
    data.append("file", file);
    setBusy(true);
    try {
      const result = await api<{ imported: number; categories: number }>("/api/catalog/import-csv", { method: "POST", body: data });
      setNotice(`Importación completa: ${result.imported} productos, ${result.categories} categorías. Los SKU se actualizaron sin duplicarse.`);
      setPreview(undefined);
      setFile(undefined);
      await load();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "No se pudo importar el CSV.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="page-stack">
      <div className="page-heading">
        <div><p className="eyebrow">78 productos · Inventario híbrido</p><h1>Carta y disponibilidad</h1><p className="muted">Control del día (86 / estacionales), categorías y productos.</p></div>
        {canToggle && <button className="button button-secondary" onClick={() => void resetAvailability()}><RotateCcw size={18} /> Reiniciar disponibilidad del día</button>}
      </div>
      <section className="stats-row">
        <div className="stat-card"><strong>{products.length}</strong><span>Productos</span></div>
        <div className="stat-card"><strong>{categories.length}</strong><span>Categorías</span></div>
        <div className="stat-card"><strong>{seasonalCount}</strong><span>Estacionales</span></div>
        <div className="stat-card"><strong>{unavailableCount}</strong><span>Agotados / inactivos hoy</span></div>
      </section>
      <section className="panel">
        <div className="panel-heading"><div><p className="eyebrow">Acceso rápido</p><h2>Control del Día (86 / Estacionales)</h2></div><span className="badge">{unavailableCount} no disponibles</span></div>
        <p className="muted">Gaseosas y cervezas usan stock unitario; el resto se administra por disponibilidad diaria.</p>
        <input aria-label="Buscar producto para cambiar disponibilidad" placeholder="Buscar un plato o bebida…" value={availabilitySearch} onChange={(event) => setAvailabilitySearch(event.target.value)} />
        <div className="availability-list">
          {quickProducts.map((product) => (
            <button key={product.id} className={`availability-chip ${product.disponibleHoy ? "available" : "unavailable"}`} disabled={!canToggle} onClick={() => void toggleAvailability(product)}>
              {product.disponibleHoy ? <Check size={16} /> : <CircleOff size={16} />} {product.nombreCorto}
            </button>
          ))}
          {seasonalCount === 0 && <span className="muted">No hay productos estacionales configurados.</span>}
        </div>
      </section>

      <section className="panel">
        <div className="panel-heading">
          <div><p className="eyebrow">Carta del restaurante</p><h2>Productos</h2></div>
          {canManage && <button className="button button-primary" onClick={openCreate}><Plus size={18} /> Nuevo producto</button>}
        </div>
        <div className="toolbar catalog-toolbar">
          <input aria-label="Buscar producto" placeholder="Buscar por nombre o SKU…" value={search} onChange={(event) => setSearch(event.target.value)} />
          <select aria-label="Filtrar por categoría" value={categoryId} onChange={(event) => setCategoryId(event.target.value === "all" ? "all" : Number(event.target.value))}>
            <option value="all">Todas las categorías</option>
            {categories.map((category) => <option key={category.id} value={category.id}>{category.nombre}</option>)}
          </select>
          <label className="inline-check"><input type="checkbox" checked={includeUnavailable} onChange={(event) => setIncludeUnavailable(event.target.checked)} /> Mostrar agotados</label>
        </div>
        {canManage && <div className="category-manage">
          <form onSubmit={createCategory} className="inline-form"><input placeholder="Nueva categoría" value={newCategory} onChange={(event) => setNewCategory(event.target.value)} required /><button className="button button-quiet" type="submit"><Plus size={16} /> Añadir categoría</button></form>
          <div className="category-pills">{categories.map((category) => <span className="category-pill" key={category.id} style={{ borderColor: category.colorHex }}>{category.nombre}<small>{category._count?.productos ?? "·"} prod.</small><button aria-label={`Eliminar ${category.nombre}`} onClick={() => void deleteCategory(category)}><Trash2 size={14} /></button></span>)}</div>
        </div>}
        {formOpen && canManage && (
          <form className="product-form" onSubmit={(event) => void saveProduct(event)}>
            <div className="panel-heading"><h3>{editingId ? "Editar producto" : "Nuevo producto"}</h3><button type="button" className="icon-button" aria-label="Cerrar formulario" onClick={() => setFormOpen(false)}><X size={18} /></button></div>
            <div className="form-grid">
              <label>SKU<input required value={form.sku} onChange={(event) => setForm({ ...form, sku: event.target.value })} /></label>
              <label>Nombre<input required value={form.nombre} onChange={(event) => setForm({ ...form, nombre: event.target.value })} /></label>
              <label>Nombre corto<input required value={form.nombreCorto} onChange={(event) => setForm({ ...form, nombreCorto: event.target.value })} /></label>
              <label>Categoría<select required value={form.categoriaId} onChange={(event) => setForm({ ...form, categoriaId: Number(event.target.value) })}>{categories.map((category) => <option value={category.id} key={category.id}>{category.nombre}</option>)}</select></label>
              <label>Precio (S/)<input type="number" step="0.01" min="0" required value={form.precioVenta} onChange={(event) => setForm({ ...form, precioVenta: Number(event.target.value) })} /></label>
              <label>Control<select value={form.tipoControl} onChange={(event) => setForm({ ...form, tipoControl: event.target.value as ProductForm["tipoControl"] })}><option value="DISPONIBILIDAD">Disponibilidad</option><option value="STOCK_UNITARIO">Stock unitario</option></select></label>
              <label>Destino<select value={form.destinoKds} onChange={(event) => setForm({ ...form, destinoKds: event.target.value })}><option value="COCINA">Cocina</option><option value="BARRA_CAJA">Barra / caja</option><option value="NINGUNO">Ninguno</option></select></label>
              {form.tipoControl === "STOCK_UNITARIO" && <><label>Stock actual<input type="number" min="0" value={form.stockActual} onChange={(event) => setForm({ ...form, stockActual: Number(event.target.value) })} /></label><label>Stock mínimo<input type="number" min="0" value={form.stockMinimo} onChange={(event) => setForm({ ...form, stockMinimo: Number(event.target.value) })} /></label></>}
              <label className="inline-check"><input type="checkbox" checked={form.disponiblePorDefecto} onChange={(event) => setForm({ ...form, disponiblePorDefecto: event.target.checked })} /> Disponible por defecto</label>
              <label className="inline-check"><input type="checkbox" checked={form.esCombo} onChange={(event) => setForm({ ...form, esCombo: event.target.checked })} /> Es combo</label>
            </div>
            <div className="button-row"><button type="button" className="button button-quiet" onClick={() => setFormOpen(false)}>Cancelar</button><button type="submit" className="button button-primary" disabled={busy}>{busy ? "Guardando…" : "Guardar producto"}</button></div>
          </form>
        )}
        <div className="product-grid">
          {visibleProducts.map((product) => (
            <article key={product.id} className={`product-card ${!product.disponibleHoy ? "is-unavailable" : ""}`}>
              <div className="product-card-top"><span className="badge" style={{ borderColor: product.categoria.colorHex }}>{product.categoria.nombre}</span><small>{product.sku}</small></div>
              <h3>{product.nombre}</h3>
              <div className="product-card-bottom"><strong>S/ {Number(product.precioVenta).toFixed(2)}</strong><span className="stock-tag">{product.tipoControl === "STOCK_UNITARIO" ? `Stock ${product.stockActual} · mín. ${product.stockMinimo}` : "Disponibilidad"}</span></div>
              <div className="button-row product-actions">
                {canToggle && <button className={`button ${product.disponibleHoy ? "button-success" : "button-danger"}`} onClick={() => void toggleAvailability(product)}>{product.disponibleHoy ? <Check size={16} /> : <CircleOff size={16} />}{product.disponibleHoy ? "Disponible" : "Agotado hoy"}</button>}
                {canManage && <button className="icon-button" aria-label={`Editar ${product.nombre}`} onClick={() => openEdit(product)}><Pencil size={17} /></button>}
                {product.esCombo && <button className="button button-quiet" onClick={() => setSelectedProduct(product)}>Probar combo</button>}
              </div>
            </article>
          ))}
          {visibleProducts.length === 0 && <p className="empty-state">No hay productos que coincidan con el filtro.</p>}
        </div>
      </section>

      <section className="panel">
        <div className="panel-heading"><div><p className="eyebrow">Preparación de cocina</p><h2>Notas rápidas táctiles</h2></div></div>
        <div className="availability-list">{notes.map((note) => <span key={note.id} className="note-chip">{note.texto}{canManage && <button aria-label={`Eliminar nota ${note.texto}`} onClick={() => void deleteQuickNote(note.id)}><X size={15} /></button>}</span>)}</div>
        {canManage && <form className="inline-form" onSubmit={(event) => void addQuickNote(event)}><input placeholder="Nueva nota rápida" value={newNote} onChange={(event) => setNewNote(event.target.value)} required /><button className="button button-quiet"><Plus size={16} /> Añadir</button></form>}
      </section>

      {canManage && <section className="panel">
        <div className="panel-heading"><div><p className="eyebrow">Importación masiva</p><h2>CSV de productos</h2></div><FileUp size={22} /></div>
        <p className="muted">Primero se valida una vista previa. La confirmación hace upsert por SKU en una sola transacción.</p>
        <div className="toolbar"><input type="file" accept=".csv,text/csv" onChange={(event) => { setFile(event.target.files?.[0]); setPreview(undefined); }} /><button className="button button-secondary" disabled={!file || busy} onClick={() => void previewCsv()}>Validar y previsualizar</button></div>
        {preview && <div className={`preview-box ${preview.valid ? "valid" : "invalid"}`}>
          <strong>{preview.valid ? `${preview.total} productos listos · ${preview.categories} categorías` : `${preview.errors.length} errores encontrados`}</strong>
          {preview.errors.slice(0, 8).map((error, index) => <p key={`${error.row}-${index}`}>Fila {error.row}: {error.message}</p>)}
          {preview.preview.length > 0 && <div className="preview-table">{preview.preview.map((row, index) => <span key={index}>{row.sku}: {row.nombre} · S/ {row.precio_venta}</span>)}</div>}
          {preview.valid && <button className="button button-primary" disabled={busy} onClick={() => void importCsv()}>{busy ? "Importando…" : "Confirmar importación"}</button>}
        </div>}
      </section>}
      {notice && <p className="notice" role="status">{notice}</p>}
      {selectedProduct && <ComboSelectorModal product={selectedProduct} onClose={() => setSelectedProduct(undefined)} />}
    </div>
  );
}
