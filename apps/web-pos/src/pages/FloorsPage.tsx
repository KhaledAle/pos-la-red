import { useEffect, useMemo, useRef, useState } from "react";
import { Plus, Save, Trash2 } from "lucide-react";
import type { PublicUser } from "@lared/shared";
import { api } from "../api.js";

type Table = {
  id: number; codigo: string; capacidad: number; forma: "CUADRADA" | "RECTANGULAR" | "CIRCULAR";
  posX: number; posY: number; ancho: number; alto: number;
};
type MapElement = {
  id: number; tipo: string; etiqueta: string; posX: number; posY: number; ancho: number; alto: number;
};
type Floor = {
  id: number; nombre: string; anchoGrid: number; altoGrid: number; orden: number;
  mesas: Table[]; elementosMapa: MapElement[];
};
type Site = { id: number; nombre: string; direccion: string; pisos: Floor[] };
type MoveStart = {
  kind: "mesa" | "elemento";
  id: number;
  startClientX: number;
  startClientY: number;
};
type DragPreview = {
  kind: MoveStart["kind"];
  id: number;
  posX: number;
  posY: number;
  deltaX: number;
  deltaY: number;
  valid: boolean;
};

const elementTypes = ["ESCALERA", "BARRA", "PUERTA", "COCINA", "BANO", "PARED"];

function overlaps(a: { posX: number; posY: number; ancho: number; alto: number }, b: { posX: number; posY: number; ancho: number; alto: number }) {
  return a.posX < b.posX + b.ancho && a.posX + a.ancho > b.posX
    && a.posY < b.posY + b.alto && a.posY + a.alto > b.posY;
}

export function FloorsPage({ user }: { user: PublicUser }) {
  const canEdit = user.permisos.includes("floor:manage");
  const [sites, setSites] = useState<Site[]>([]);
  const [siteId, setSiteId] = useState<number>();
  const [floorId, setFloorId] = useState<number>();
  const [draftTables, setDraftTables] = useState<Table[]>([]);
  const [draftElements, setDraftElements] = useState<MapElement[]>([]);
  const [selectedTableId, setSelectedTableId] = useState<number>();
  const [elementType, setElementType] = useState("BARRA");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [dragPreview, setDragPreview] = useState<DragPreview | null>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const moveStart = useRef<MoveStart | null>(null);

  const site = sites.find((item) => item.id === siteId);
  const floor = site?.pisos.find((item) => item.id === floorId);

  async function loadSites() {
    try {
      const result = await api<Site[]>("/api/sedes");
      setSites(result);
      if (!siteId && result[0]) setSiteId(result[0].id);
      const selectedSite = result.find((item) => item.id === siteId) ?? result[0];
      if (selectedSite && !selectedSite.pisos.some((item) => item.id === floorId)) {
        setFloorId(selectedSite.pisos[0]?.id);
      }
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "No se pudo cargar el salón.");
    }
  }

  useEffect(() => { void loadSites(); }, []);
  useEffect(() => {
    if (floor) {
      setDraftTables(floor.mesas.map((item) => ({ ...item })));
      setDraftElements(floor.elementosMapa.map((item) => ({ ...item })));
    }
  }, [floor?.id, floor?.mesas, floor?.elementosMapa]);

  const selectedTable = draftTables.find((table) => table.id === selectedTableId);
  const allDraftItems = useMemo(() => [...draftTables, ...draftElements], [draftTables, draftElements]);
  const isDirty = floor && (
    JSON.stringify(draftTables) !== JSON.stringify(floor.mesas)
    || JSON.stringify(draftElements) !== JSON.stringify(floor.elementosMapa)
  );

  function startMove(kind: MoveStart["kind"], id: number, event: React.PointerEvent<HTMLElement>) {
    if (!canEdit) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    moveStart.current = { kind, id, startClientX: event.clientX, startClientY: event.clientY };
    setDragPreview(null);
  }

  function getDragPreview(event: React.PointerEvent<HTMLElement>): DragPreview | null {
    const active = moveStart.current;
    const currentFloor = floor;
    const grid = gridRef.current;
    if (!active || !currentFloor || !grid) return null;
    const bounds = grid.getBoundingClientRect();
    const cellWidth = bounds.width / currentFloor.anchoGrid;
    const cellHeight = bounds.height / currentFloor.altoGrid;
    const item = allDraftItems.find((candidate) => candidate.id === active.id);
    if (!item) return null;
    const posX = Math.max(0, Math.min(currentFloor.anchoGrid - item.ancho, Math.floor((event.clientX - bounds.left) / cellWidth - item.ancho / 2)));
    const posY = Math.max(0, Math.min(currentFloor.altoGrid - item.alto, Math.floor((event.clientY - bounds.top) / cellHeight - item.alto / 2)));
    const updated = { ...item, posX, posY };
    const conflict = allDraftItems.some((candidate) => candidate.id !== item.id && overlaps(updated, candidate));
    return {
      kind: active.kind,
      id: active.id,
      posX,
      posY,
      deltaX: event.clientX - active.startClientX,
      deltaY: event.clientY - active.startClientY,
      valid: !conflict,
    };
  }

  function moveItem(event: React.PointerEvent<HTMLElement>) {
    if (!moveStart.current) return;
    setDragPreview(getDragPreview(event));
  }

  function finishMove(event: React.PointerEvent<HTMLElement>) {
    if (!moveStart.current) return;
    const preview = getDragPreview(event);
    moveStart.current = null;
    setDragPreview(null);
    if (!preview) return;
    if (!preview.valid) {
      setNotice("No se puede superponer una mesa o elemento con otro.");
      return;
    }
    const { id, posX, posY, kind } = preview;
    if (kind === "mesa") {
      setDraftTables((items) => items.map((candidate) => candidate.id === id ? { ...candidate, posX, posY } : candidate));
    } else {
      setDraftElements((items) => items.map((candidate) => candidate.id === id ? { ...candidate, posX, posY } : candidate));
    }
    setNotice("");
  }

  function cancelMove() {
    moveStart.current = null;
    setDragPreview(null);
  }

  async function saveLayout() {
    if (!floor || !canEdit) return;
    const duplicates = new Set(draftTables.map(({ codigo }) => codigo.trim().toLowerCase())).size !== draftTables.length;
    if (duplicates) {
      setNotice("Cada mesa debe tener un código único en el piso.");
      return;
    }
    const collision = allDraftItems.some((item, index) => allDraftItems.slice(index + 1).some((other) => overlaps(item, other)));
    if (collision) {
      setNotice("Corrige las superposiciones antes de guardar.");
      return;
    }
    setBusy(true);
    try {
      await api(`/api/pisos/${floor.id}/layout`, {
        method: "PUT",
        body: JSON.stringify({
          mesas: draftTables.map(({ id, codigo, capacidad, forma, posX, posY, ancho, alto }) => ({ id, codigo, capacidad, forma, posX, posY, ancho, alto })),
          elementos: draftElements,
        }),
      });
      setNotice("Distribución guardada en PostgreSQL.");
      await loadSites();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "No se pudo guardar el diseño.");
    } finally {
      setBusy(false);
    }
  }

  async function addTable() {
    if (!floor) return;
    const allSiteTables = site?.pisos.flatMap((item) => item.mesas) ?? draftTables;
    const usedNumbers = new Set(allSiteTables.map(({ codigo }) => Number(codigo.replace(/\D/g, ""))));
    let number = 1;
    while (usedNumbers.has(number)) number += 1;
    const spots = [];
    for (let y = 0; y <= floor.altoGrid - 2; y += 1) {
      for (let x = 0; x <= floor.anchoGrid - 2; x += 1) spots.push({ posX: x, posY: y });
    }
    const spot = spots.find((candidate) => !allDraftItems.some((item) => overlaps({ ...candidate, ancho: 2, alto: 2 }, item)));
    if (!spot) {
      setNotice("No hay espacio libre para agregar otra mesa.");
      return;
    }
    try {
      const table = await api<Table>(`/api/pisos/${floor.id}/mesas`, {
        method: "POST",
        body: JSON.stringify({ ...spot, codigo: `M${number}`, capacidad: 4, forma: "CUADRADA", ancho: 2, alto: 2 }),
      });
      setDraftTables((items) => [...items, table]);
      setSites((items) => items.map((item) => item.id !== siteId ? item : {
        ...item,
        pisos: item.pisos.map((current) => current.id !== floor.id ? current : {
          ...current,
          mesas: [...current.mesas, table],
        }),
      }));
      setSelectedTableId(table.id);
      setNotice("Mesa añadida. Arrástrala a su posición y guarda el plano.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "No se pudo añadir la mesa.");
    }
  }

  async function addElement() {
    if (!floor) return;
    const spots = [];
    for (let y = 0; y <= floor.altoGrid - 1; y += 1) {
      for (let x = 0; x <= floor.anchoGrid - 2; x += 1) spots.push({ posX: x, posY: y });
    }
    const spot = spots.find((candidate) =>
      !allDraftItems.some((item) => overlaps({ ...candidate, ancho: 2, alto: 1 }, item)));
    if (!spot) {
      setNotice("No hay espacio libre para agregar otro elemento.");
      return;
    }
    try {
      const element = await api<MapElement>(`/api/pisos/${floor.id}/elementos`, {
        method: "POST",
        body: JSON.stringify({
          ...spot,
          tipo: elementType,
          etiqueta: elementType,
          ancho: 2,
          alto: 1,
        }),
      });
      setDraftElements((items) => [...items, element]);
      setSites((items) => items.map((item) => item.id !== siteId ? item : {
        ...item,
        pisos: item.pisos.map((current) => current.id !== floor.id ? current : {
          ...current,
          elementosMapa: [...current.elementosMapa, element],
        }),
      }));
      setNotice("Elemento arquitectónico añadido. Arrástralo y guarda el plano.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "No se pudo añadir el elemento.");
    }
  }

  async function deleteSelectedTable() {
    if (!selectedTable) return;
    if (!window.confirm(`¿Eliminar la mesa ${selectedTable.codigo}?`)) return;
    try {
      await api(`/api/mesas/${selectedTable.id}`, { method: "DELETE" });
      setSelectedTableId(undefined);
      setNotice("Mesa eliminada.");
      await loadSites();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "No se pudo eliminar la mesa.");
    }
  }

  async function updateSelected(fields: Partial<Table>) {
    if (!selectedTable) return;
    const next = { ...selectedTable, ...fields };
    const conflict = allDraftItems.some((item) => item.id !== next.id && overlaps(next, item));
    if (conflict) {
      setNotice("El tamaño nuevo se superpone con otro elemento.");
      return;
    }
    setDraftTables((items) => items.map((item) => item.id === next.id ? next : item));
  }

  return (
    <div className="page-stack">
      <div className="page-heading">
        <div><p className="eyebrow">Sede → Piso → Mesa</p><h1>Editor de salón</h1><p className="muted">Organiza mesas y elementos de referencia en la cuadrícula táctil.</p></div>
        {canEdit && <button className="button button-primary" disabled={!floor || busy || !isDirty} onClick={() => void saveLayout()}><Save size={18} /> {busy ? "Guardando…" : "Guardar distribución"}</button>}
      </div>
      {sites.length > 0 ? (
        <>
          <div className="toolbar">
            <label>Sede
              <select value={siteId ?? ""} onChange={(event) => {
                const next = Number(event.target.value);
                setSiteId(next);
                setFloorId(sites.find((item) => item.id === next)?.pisos[0]?.id);
              }}>
                {sites.map((item) => <option value={item.id} key={item.id}>{item.nombre}</option>)}
              </select>
            </label>
            <div className="floor-tabs">
              {site?.pisos.map((item) => <button key={item.id} className={`button ${floorId === item.id ? "button-primary" : "button-quiet"}`} onClick={() => { setFloorId(item.id); setSelectedTableId(undefined); }}>{item.nombre}</button>)}
            </div>
            {canEdit && <div className="button-row">
              <button className="button button-secondary" onClick={() => void addTable()} disabled={!floor}><Plus size={18} /> Añadir mesa</button>
              <select value={elementType} onChange={(event) => setElementType(event.target.value)} aria-label="Tipo de elemento">
                {elementTypes.map((type) => <option key={type}>{type}</option>)}
              </select>
              <button className="button button-quiet" onClick={() => void addElement()} disabled={!floor}>Añadir elemento</button>
            </div>}
          </div>
          {floor ? (
            <div className="floor-workspace">
              <div className="floor-canvas-wrap">
                <div className="floor-canvas-title"><strong>{floor.nombre}</strong><span>{draftTables.length} mesas · Cuadrícula {floor.anchoGrid} × {floor.altoGrid}</span></div>
                <div
                  ref={gridRef}
                  className="layout-grid"
                  style={{
                    gridTemplateColumns: `repeat(${floor.anchoGrid}, minmax(0, 1fr))`,
                    gridTemplateRows: `repeat(${floor.altoGrid}, minmax(0, 1fr))`,
                    backgroundSize: `calc(100% / ${floor.anchoGrid}) calc(100% / ${floor.altoGrid})`,
                    aspectRatio: `${floor.anchoGrid} / ${floor.altoGrid}`,
                  }}
                  onPointerMove={moveItem}
                  onPointerUp={finishMove}
                  onPointerCancel={cancelMove}
                >
                  {dragPreview && (
                    <div
                      aria-hidden="true"
                      className={`drop-preview ${dragPreview.valid ? "valid" : "invalid"}`}
                      style={{
                        gridColumn: `${dragPreview.posX + 1} / span ${(allDraftItems.find((item) => item.id === dragPreview.id)?.ancho ?? 1)}`,
                        gridRow: `${dragPreview.posY + 1} / span ${(allDraftItems.find((item) => item.id === dragPreview.id)?.alto ?? 1)}`,
                      }}
                    />
                  )}
                  {draftTables.map((table) => (
                    <button
                      type="button"
                      key={table.id}
                      className={`map-table shape-${table.forma.toLowerCase()} ${selectedTableId === table.id ? "selected" : ""} ${dragPreview?.kind === "mesa" && dragPreview.id === table.id ? "dragging" : ""}`}
                      style={{
                        gridColumn: `${table.posX + 1} / span ${table.ancho}`,
                        gridRow: `${table.posY + 1} / span ${table.alto}`,
                        ...(dragPreview?.kind === "mesa" && dragPreview.id === table.id
                          ? { transform: `translate3d(${dragPreview.deltaX}px, ${dragPreview.deltaY}px, 0) scale(1.05)` }
                          : {}),
                      }}
                      onClick={() => setSelectedTableId(table.id)}
                      onPointerDown={(event) => startMove("mesa", table.id, event)}
                      aria-label={`${table.codigo}, capacidad ${table.capacidad}`}
                    >
                      <strong>{table.codigo}</strong><small>{table.capacidad} personas</small>
                    </button>
                  ))}
                  {draftElements.map((element) => (
                    <div
                      role="button"
                      tabIndex={canEdit ? 0 : -1}
                      key={element.id}
                      className={`map-element ${dragPreview?.kind === "elemento" && dragPreview.id === element.id ? "dragging" : ""}`}
                      style={{
                        gridColumn: `${element.posX + 1} / span ${element.ancho}`,
                        gridRow: `${element.posY + 1} / span ${element.alto}`,
                        ...(dragPreview?.kind === "elemento" && dragPreview.id === element.id
                          ? { transform: `translate3d(${dragPreview.deltaX}px, ${dragPreview.deltaY}px, 0) scale(1.05)` }
                          : {}),
                      }}
                      onPointerDown={(event) => startMove("elemento", element.id, event)}
                      title={canEdit ? "Arrastra para mover" : element.etiqueta}
                    >
                      {element.etiqueta}
                    </div>
                  ))}
                </div>
                <p className="muted small-text">{canEdit ? "Arrastra una mesa o elemento para moverlo. Selecciona una mesa para editar tamaño y capacidad." : "Vista de salón en modo lectura."}</p>
              </div>
              {canEdit && selectedTable && (
                <aside className="edit-card">
                  <div className="panel-heading"><h2>{selectedTable.codigo}</h2><button className="icon-button danger" aria-label="Eliminar mesa" onClick={() => void deleteSelectedTable()}><Trash2 size={18} /></button></div>
                  <label>Código<input value={selectedTable.codigo} maxLength={12} onChange={(event) => void updateSelected({ codigo: event.target.value })} /></label>
                  <label>Capacidad<input type="number" min={1} max={30} value={selectedTable.capacidad} onChange={(event) => void updateSelected({ capacidad: Number(event.target.value) })} /></label>
                  <label>Forma<select value={selectedTable.forma} onChange={(event) => void updateSelected({ forma: event.target.value as Table["forma"] })}>
                    <option value="CUADRADA">Cuadrada</option><option value="RECTANGULAR">Rectangular</option><option value="CIRCULAR">Circular</option>
                  </select></label>
                  <div className="input-row">
                    <label>Ancho<input type="number" min={1} max={12} value={selectedTable.ancho} onChange={(event) => void updateSelected({ ancho: Number(event.target.value) })} /></label>
                    <label>Alto<input type="number" min={1} max={8} value={selectedTable.alto} onChange={(event) => void updateSelected({ alto: Number(event.target.value) })} /></label>
                  </div>
                  <div className="input-row">
                    <label>Posición X<input type="number" min={0} max={floor.anchoGrid - selectedTable.ancho} value={selectedTable.posX} onChange={(event) => void updateSelected({ posX: Number(event.target.value) })} /></label>
                    <label>Posición Y<input type="number" min={0} max={floor.altoGrid - selectedTable.alto} value={selectedTable.posY} onChange={(event) => void updateSelected({ posY: Number(event.target.value) })} /></label>
                  </div>
                </aside>
              )}
            </div>
          ) : <p className="empty-state">Esta sede todavía no tiene pisos.</p>}
        </>
      ) : <p className="empty-state">No hay sedes activas. Ejecuta el seed o crea una sede.</p>}
      {notice && <p className="notice" role="status">{notice}</p>}
    </div>
  );
}
