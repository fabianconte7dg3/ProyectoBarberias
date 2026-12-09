/** Para `@Transform`: recorta espacios y trata el texto vacío como ausente. */
export const recortar = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() || undefined : value;
