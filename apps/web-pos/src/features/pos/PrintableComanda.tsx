import type { OrderItem } from "./types.js";

export type PrintJob = {
  lugar: string;
  piso?: string;
  numeroRonda: number | string;
  fecha: string;
  operador: string;
  detalles: OrderItem[];
};

function modifiersText(value: unknown) {
  if (!Array.isArray(value)) return "";
  return value
    .map((item) => {
      if (!item || typeof item !== "object") return "";
      const option = "opcion" in item && typeof item.opcion === "string" ? item.opcion : "";
      const group = "grupo" in item && typeof item.grupo === "string" ? item.grupo : "";
      return option ? `${group ? `${group}: ` : ""}${option}` : "";
    })
    .filter(Boolean)
    .join(", ");
}

export function PrintableComanda({ job }: { job: PrintJob }) {
  return (
    <article className="print-sheet">
      <header>
        <h1>MARISQUERÍA LA RED</h1>
        <strong>{job.lugar}{job.piso ? ` · ${job.piso}` : ""}</strong>
        <span>Ronda #{job.numeroRonda}</span>
        <span>{new Date(job.fecha).toLocaleString("es-PE")}</span>
        <span>Mozo: {job.operador}</span>
      </header>
      <hr />
      <ul>
        {job.detalles.map((item) => (
          <li key={item.id} className={item.estadoItem === "ANULADO" ? "print-cancelled" : ""}>
            <strong>{item.cantidad} × {item.producto?.nombre ?? item.nombrePersonalizado ?? "Ítem"}</strong>
            {modifiersText(item.modificadoresJson) && <b>{modifiersText(item.modificadoresJson)}</b>}
            {item.notaCocina && <b>Nota: {item.notaCocina}</b>}
            {item.estadoItem === "ANULADO" && <b>ANULADO</b>}
          </li>
        ))}
      </ul>
    </article>
  );
}
