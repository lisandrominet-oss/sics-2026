// Órdenes de compra de la SIC. Vive fuera de SicActions ("use client") porque el detalle de la SIC,
// que es un componente de servidor, también usa orderLabel: una función de un módulo cliente
// llega al servidor como referencia y al llamarla falla ("is not a function").

/** Orden de compra de la SIC: una por proveedor. El monto llega null si el usuario no puede verlo. */
export type SicOrder = {
  id: string;
  position: number;
  providerId: string | null;
  // Nombre del proveedor: null si el usuario no puede verlo (operativo) o si la OC es anterior a este cambio.
  providerName: string | null;
  poNumber: string | null;
  status: "pendiente" | "emitida" | "recibida" | "anulada";
  isService: boolean;
  amount: number | null;
  approvedAmount: number | null;
};

/** Rótulo de una OC: el proveedor si se puede ver; si no, "OC 1", "OC 2". */
export function orderLabel(o: Pick<SicOrder, "providerName" | "position">) {
  return o.providerName ?? `OC ${o.position}`;
}
