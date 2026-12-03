import type { Database } from "@/lib/database.types";
import type { BadgeTone } from "@/components/ui/Badge";

export type ContractItemType = Database["public"]["Enums"]["contract_item_type"];
export type ContractRenewalType = Database["public"]["Enums"]["contract_renewal_type"];
export type ContractInstallmentStatus = Database["public"]["Enums"]["contract_installment_status"];
export type ProviderInvoiceKind = Database["public"]["Enums"]["provider_invoice_kind"];
export type ProviderInvoiceStatus = Database["public"]["Enums"]["provider_invoice_status"];
export type ContractDocumentType = Database["public"]["Enums"]["contract_document_type"];

export const CONTRACT_ITEM_TYPE_LABELS: Record<ContractItemType, string> = {
  maquina: "Máquina",
  camioneta: "Camioneta",
  herramienta: "Herramienta",
};

export const CONTRACT_RENEWAL_TYPE_LABELS: Record<ContractRenewalType, string> = {
  automatica: "Automática",
  expresa: "Expresa",
  sin_renovacion: "Sin renovación",
};

export const CONTRACT_INSTALLMENT_STATUS_LABELS: Record<ContractInstallmentStatus, string> = {
  pendiente_de_factura: "Pendiente de factura",
  facturada: "Facturada",
  pagada: "Pagada",
  con_diferencia: "Con diferencia",
  diferencia_aceptada: "Diferencia aceptada",
};

export const CONTRACT_INSTALLMENT_STATUS_TONES: Record<ContractInstallmentStatus, BadgeTone> = {
  pendiente_de_factura: "neutral",
  facturada: "info",
  pagada: "success",
  con_diferencia: "danger",
  diferencia_aceptada: "warning",
};

export const PROVIDER_INVOICE_KIND_LABELS: Record<ProviderInvoiceKind, string> = {
  factura: "Factura",
  nota_credito: "Nota de crédito",
  pago: "Pago",
};

export const CONTRACT_DOCUMENT_TYPE_LABELS: Record<ContractDocumentType, string> = {
  contrato: "Contrato",
  adenda: "Adenda",
  condiciones: "Condiciones",
  seguro: "Seguro",
  acta_devolucion: "Acta de devolución",
  informe_horas: "Informe de horas",
  otro: "Otro",
};

export type ContractDisplayStatus = "vigente" | "por_vencer" | "vencido" | "devuelto" | "anulado";

const POR_VENCER_WINDOW_DAYS = 60;

// "vigente/por_vencer/vencido" no se guardan: se calculan acá por fecha,
// tal como pide la especificación (solo "devuelto" y "anulado" son hechos reales).
export function contractDisplayStatus(contract: {
  end_date: string;
  returned: boolean;
  voided_at?: string | null;
}): ContractDisplayStatus {
  if (contract.voided_at) return "anulado";
  if (contract.returned) return "devuelto";
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const end = new Date(contract.end_date + "T00:00:00");
  const daysLeft = Math.floor((end.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
  if (daysLeft < 0) return "vencido";
  if (daysLeft <= POR_VENCER_WINDOW_DAYS) return "por_vencer";
  return "vigente";
}

export const CONTRACT_DISPLAY_STATUS_LABELS: Record<ContractDisplayStatus, string> = {
  vigente: "Vigente",
  por_vencer: "Por vencer",
  vencido: "Vencido",
  devuelto: "Devuelto",
  anulado: "Anulado",
};

export const CONTRACT_DISPLAY_STATUS_TONES: Record<ContractDisplayStatus, BadgeTone> = {
  vigente: "success",
  por_vencer: "warning",
  vencido: "danger",
  devuelto: "muted",
  anulado: "danger",
};

export function formatDateOnly(iso: string) {
  return new Intl.DateTimeFormat("es-AR", { dateStyle: "short", timeZone: "UTC" }).format(new Date(iso + "T00:00:00"));
}

export function formatUsd(amount: number | null) {
  if (amount === null || amount === undefined) return "-";
  return new Intl.NumberFormat("es-AR", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(amount);
}

export function formatArs(amount: number | null) {
  if (amount === null || amount === undefined) return "-";
  return new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS", maximumFractionDigits: 0 }).format(amount);
}

// Fecha límite = vencimiento − días de preaviso (regla 4.5).
export function noticeDeadline(contract: { end_date: string; notice_days: number }): Date {
  const end = new Date(contract.end_date + "T00:00:00");
  end.setDate(end.getDate() - contract.notice_days);
  return end;
}

export function daysUntil(date: Date): number {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return Math.floor((date.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
}

// Alertas de renovación: 60/30/15 días antes de la fecha límite (regla 4.5).
export function isRenewalAlertActive(contract: { end_date: string; notice_days: number; returned: boolean; voided_at?: string | null; renewal_type: ContractRenewalType }): boolean {
  if (contract.returned || contract.voided_at || contract.renewal_type === "sin_renovacion") return false;
  const days = daysUntil(noticeDeadline(contract));
  return days <= 60;
}

// Avisos sin atender de Contratos (renovación, documentos por vencer y cuotas con diferencia). Lo usan la lista de
// Contratos y el Inicio, para que las dos muestren la misma cifra. Los contratos anulados no generan avisos.
export const CONTRACT_ALERT_WINDOW_DAYS = 60;

export function contractAlerts<
  C extends { id: string; end_date: string; notice_days: number; returned: boolean; voided_at?: string | null; renewal_type: ContractRenewalType },
  D extends { id: string; contract_id: string | null; expires_at: string | null },
  I extends { id: string; contract_id: string; status: ContractInstallmentStatus },
>(input: { contracts: C[]; documents: D[]; installments: I[]; attended: { kind: string; target_id: string }[] }) {
  const attended = new Set(input.attended.map((a) => `${a.kind}:${a.target_id}`));
  const voided = new Set(input.contracts.filter((c) => c.voided_at).map((c) => c.id));
  const renewal = input.contracts.filter((c) => isRenewalAlertActive(c) && !attended.has(`renovacion:${c.id}`));
  const documents = input.documents.filter((d) => {
    if (!d.expires_at || attended.has(`documento:${d.id}`)) return false;
    if (d.contract_id && voided.has(d.contract_id)) return false;
    return daysUntil(new Date(d.expires_at + "T00:00:00")) <= CONTRACT_ALERT_WINDOW_DAYS;
  });
  const differences = input.installments.filter(
    (inst) => inst.status === "con_diferencia" && !voided.has(inst.contract_id) && !attended.has(`diferencia:${inst.id}`)
  );
  return { renewal, documents, differences, total: renewal.length + documents.length + differences.length };
}
