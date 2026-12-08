import { sql, type AnyColumn, type SQL } from 'drizzle-orm';

const ACENTOS_ORIGEN = 'ÁÀÄÂÃÉÈËÊÍÌÏÎÓÒÖÔÕÚÙÜÛÑáàäâãéèëêíìïîóòöôõúùüûñ';
const ACENTOS_DESTINO = 'aaaaaeeeeiiiiooooouuuunaaaaaeeeeiiiiooooouuuun';

/**
 * Normaliza texto a minúsculas sin tildes ni diacríticos para búsquedas.
 */
export function normalizarTextoBusqueda(texto: string): string {
  return texto
    .normalize('NFKC')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

/**
 * Escapa comodines de LIKE (`\`, `%`, `_`) y construye el patrón `%texto%`
 * ya normalizado sin tildes ni mayúsculas.
 */
export function patronLikeSinTildes(query: string): string {
  const normalizado = normalizarTextoBusqueda(query.trim());
  const escapado = normalizado.replace(/[\\%_]/g, (ch) => `\\${ch}`);
  return `%${escapado}%`;
}

/**
 * Condición SQL insensible a tildes, ñ y mayúsculas usando `translate()`
 * sobre vocales y ñ (sin depender de la extensión `unaccent`).
 */
export function ilikeSinTildes(columna: AnyColumn, query: string): SQL {
  const patron = patronLikeSinTildes(query);
  return sql`translate(lower(${columna}), ${ACENTOS_ORIGEN}, ${ACENTOS_DESTINO}) LIKE ${patron} ESCAPE '\\'`;
}
