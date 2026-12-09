import React from 'react';
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { RegistrarSaludDialog } from './RegistrarSaludDialog';

function tocarFuera() {
  const fondo = document.querySelector('[data-slot="dialog-viewport"]')!;
  fireEvent.pointerDown(fondo, { button: 0, pointerType: 'mouse' });
  fireEvent.mouseDown(fondo, { button: 0 });
  fireEvent.pointerUp(fondo, { button: 0, pointerType: 'mouse' });
  fireEvent.mouseUp(fondo, { button: 0 });
  fireEvent.click(fondo, { button: 0 });
}

describe('RegistrarSaludDialog - cierre accidental', () => {
  afterEach(() => cleanup());

  async function abrir() {
    const onOpenChange = vi.fn();
    render(
      <RegistrarSaludDialog
        open
        onOpenChange={onOpenChange}
        pacienteId="p1"
        pacienteNombre="Nala"
        tipo="vacuna"
        registrosExistentes={[]}
        onCreated={vi.fn()}
      />,
    );
    await screen.findByRole('dialog');
    return onOpenChange;
  }

  it('sin datos se cierra al tocar fuera', async () => {
    const onOpenChange = await abrir();
    tocarFuera();
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
  });

  it.each([
    ['escribir', () => fireEvent.change(screen.getByLabelText(/Lote/i), { target: { value: 'L1' } })],
    ['elegir una sugerencia', () => fireEvent.click(screen.getByRole('button', { name: 'Rabia' }))],
    ['activar el interruptor', () => fireEvent.click(screen.getByRole('switch'))],
  ])('después de %s no se cierra al tocar fuera, pero sí con Cancelar', async (_, llenar) => {
    const onOpenChange = await abrir();
    llenar();
    tocarFuera();
    await new Promise((r) => setTimeout(r, 50));
    expect(onOpenChange).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});
