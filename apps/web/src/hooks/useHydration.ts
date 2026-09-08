import { useSyncExternalStore } from 'react';

// El store nunca cambia: `subscribe` no tiene a qué suscribirse y devuelve un
// cleanup vacío. La diferencia está en los dos snapshots — en el servidor (y en
// el primer render del cliente, el que tiene que coincidir con el HTML del
// servidor) devuelve false; después de la hidratación, true.
const suscribir = () => () => {};
const enCliente = () => true;
const enServidor = () => false;

/**
 * `true` una vez que el componente hidrató en el cliente.
 *
 * Sirve para no leer estado persistido (Zustand + sessionStorage/localStorage) durante
 * el primer render, que provocaría un mismatch de hidratación contra el HTML del servidor.
 *
 * Implementado con `useSyncExternalStore` en vez del clásico `useState(false)` +
 * `useEffect(() => setIsHydrated(true))`: es la API que React expone justamente para
 * distinguir servidor de cliente, y evita el render en cascada que provoca setear estado
 * dentro de un efecto (react-hooks/set-state-in-effect).
 */
export function useHydration() {
  return useSyncExternalStore(suscribir, enCliente, enServidor);
}
