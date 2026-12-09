import React, { useState } from 'react';
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from './dialog';
import { ConfirmDialog } from './confirm-dialog';

describe('Dialog', () => {
  afterEach(() => {
    cleanup();
  });

  it('abre desde trigger, expone título/descripción accesibles y cierra con Escape', async () => {
    render(
      <Dialog>
        <DialogTrigger>Abrir modal</DialogTrigger>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Nueva cita</DialogTitle>
            <DialogDescription>Completa los datos de la reserva.</DialogDescription>
          </DialogHeader>
          <DialogBody>
            <input aria-label="Nombre del cliente" />
          </DialogBody>
          <DialogFooter>
            <button type="button">Guardar</button>
          </DialogFooter>
        </DialogContent>
      </Dialog>,
    );

    expect(screen.queryByRole('dialog')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Abrir modal' }));

    const dialog = await screen.findByRole('dialog');
    expect(dialog).toBeTruthy();
    expect(screen.getByText('Nueva cita')).toBeTruthy();
    expect(screen.getByText('Completa los datos de la reserva.')).toBeTruthy();

    // Clases de hoja inferior móvil + scroll interno + botón de cierre >= 44px
    expect(dialog.className).toContain('rounded-t-2xl');
    expect(dialog.className).toContain('sm:rounded-2xl');
    expect(dialog.className).toContain('overflow-y-auto');
    expect(screen.getByRole('button', { name: 'Cerrar diálogo' }).className).toContain('size-11');

    // Mueve el foco al interior del diálogo (primer elemento tabbable o el popup)
    await waitFor(() => {
      expect(dialog.contains(document.activeElement)).toBe(true);
    });

    // Escape cierra el diálogo y devuelve el foco
    fireEvent.keyDown(dialog, { key: 'Escape', code: 'Escape' });

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
  });

  it('cierra al pulsar el botón de cierre y mantiene el foco atrapado dentro cuando está abierto', async () => {
    function ControlledHarness() {
      const [open, setOpen] = useState(true);
      return (
        <div>
          <button type="button">Botón externo</button>
          <Dialog open={open} onOpenChange={setOpen}>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Detalle</DialogTitle>
              </DialogHeader>
              <DialogBody>
                <button type="button">Acción interna</button>
              </DialogBody>
            </DialogContent>
          </Dialog>
        </div>
      );
    }

    render(<ControlledHarness />);

    const dialog = await screen.findByRole('dialog');
    // El contenido externo queda oculto para lectores de pantalla e inerte, y el body bloquea scroll
    expect(screen.queryByRole('button', { name: 'Botón externo' })).toBeNull();
    expect(screen.getByText('Botón externo').closest('[aria-hidden="true"]')).toBeTruthy();
    expect(document.body.style.overflow).toBe('hidden');
    expect(document.querySelectorAll('[data-base-ui-focus-guard]').length).toBeGreaterThanOrEqual(2);
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));

    fireEvent.click(screen.getByRole('button', { name: 'Cerrar diálogo' }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
  });
});

describe('Dialog protegerDatos', () => {
  afterEach(() => cleanup());

  it('deja de estar protegido al cerrarse y volver a abrirse', async () => {
    const onOpenChange = vi.fn();
    function Harness() {
      const [open, setOpen] = useState(true);
      return (
        <>
          <button type="button" onClick={() => setOpen(true)}>
            Reabrir
          </button>
          <Dialog
            open={open}
            protegerDatos
            onOpenChange={(next) => {
              onOpenChange(next);
              setOpen(next);
            }}
          >
            <DialogContent>
              <DialogTitle>Formulario</DialogTitle>
              <input aria-label="Dato" />
            </DialogContent>
          </Dialog>
        </>
      );
    }
    const tocarFuera = () => {
      const fondo = document.querySelector('[data-slot="dialog-viewport"]')!;
      fireEvent.pointerDown(fondo, { button: 0, pointerType: 'mouse' });
      fireEvent.mouseDown(fondo, { button: 0 });
      fireEvent.pointerUp(fondo, { button: 0, pointerType: 'mouse' });
      fireEvent.mouseUp(fondo, { button: 0 });
      fireEvent.click(fondo, { button: 0 });
    };
    render(<Harness />);

    fireEvent.change(await screen.findByLabelText('Dato'), { target: { value: 'x' } });
    tocarFuera();
    await new Promise((r) => setTimeout(r, 50));
    expect(onOpenChange).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Cerrar diálogo' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    fireEvent.click(screen.getByRole('button', { name: 'Reabrir' }));
    await screen.findByRole('dialog');
    onOpenChange.mockClear();
    tocarFuera();
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
  });
});

describe('ConfirmDialog', () => {
  afterEach(() => {
    cleanup();
  });

  it('ejecuta onConfirm, permite cancelar y bloquea cierre mientras está cargando', async () => {
    const onConfirm = vi.fn();
    const onOpenChange = vi.fn();

    const { rerender } = render(
      <ConfirmDialog
        open={true}
        onOpenChange={onOpenChange}
        title="¿Cancelar cita?"
        description="Esta acción notificará al cliente."
        variant="destructive"
        confirmLabel="Sí, cancelar"
        onConfirm={onConfirm}
      />,
    );

    const alertDialog = await screen.findByRole('alertdialog');
    expect(alertDialog).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Sí, cancelar' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(onOpenChange).toHaveBeenCalledWith(false);

    rerender(
      <ConfirmDialog
        open={true}
        onOpenChange={onOpenChange}
        title="¿Cancelar cita?"
        loading={true}
        onConfirm={onConfirm}
      />,
    );

    expect((screen.getByRole('button', { name: 'Cancelar' }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: 'Confirmar' }) as HTMLButtonElement).disabled).toBe(true);
  });
});
