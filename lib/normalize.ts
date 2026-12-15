// Minúsculas y sin acentos, con los espacios repetidos juntados: para buscar y comparar nombres.
export function normalizeText(s: string) {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}
