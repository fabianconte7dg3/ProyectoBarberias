import React from 'react';
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor, within } from '@testing-library/react';
import { HistoriaClinica } from './HistoriaClinica';
import { fetchApi } from '@/lib/api';
import { useAdminStore } from '@/lib/adminStore';

const pushMock = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: pushMock }) }));
vi.mock('@/lib/api', () => ({ fetchApi: vi.fn() }));

const mockedFetchApi = vi.mocked(fetchApi);

const consultas = [
  {
    id: 'nc-1',
    citaId: null,
    motivo: 'Se rasca la oreja',
    diagnostico: 'Otitis leve',
    tratamiento: 'Gotas óticas',
    proximaRevisionEn: null,
    createdAt: '2026-10-01T15:00:00.000Z',
    empleadoNombre: 'Dra. Sofía',
  },
];
const recetas = [
  {
    id: 'rec-1',
    fecha: '2026-10-01',
    medicamentos: [{ nombre: 'Amoxicilina', dosis: '1', frecuencia: '2', duracion: '3' }],
    indicaciones: null,
    anuladaAt: null,
    empleadoNombre: 'Dra. Sofía',
  },
];

function renderHistoria() {
  render(
    <HistoriaClinica tenantSlug="vet" pacienteId="pac-1" pacienteNombre="Luna" activo />,
  );
}

describe('HistoriaClinica', () => {
  beforeEach(() => {
    pushMock.mockReset();
    mockedFetchApi.mockReset();
    useAdminStore.setState({ user: null, tenantSlug: null, impersonation: null });
    mockedFetchApi.mockImplementation(async (path: string, opts?: RequestInit) => {
      if (path === '/notas-clinicas/paciente/pac-1') return consultas;
      if (path === '/recetas/paciente/pac-1') return recetas;
      if (path === '/notas-clinicas' && opts?.method === 'POST') return {};
      if (path === '/recetas' && opts?.method === 'POST') return { id: 'rec-2' };
      if (path === '/recetas/rec-1/anular' && opts?.method === 'PATCH') return {};
      throw new Error(`Unexpected path: ${path}`);
    });
  });

  afterEach(() => cleanup());

  it('muestra consultas con autor y recetas, y anula con confirmación', async () => {
    renderHistoria();

    expect(await screen.findByText(/Otitis leve/)).toBeTruthy();
    expect(screen.getAllByText(/Dra\. Sofía/).length).toBe(2);
    expect(screen.getByRole('link', { name: /Imprimir o enviar/ }).getAttribute('href')).toBe(
      '/vet/admin/pacientes/pac-1/recetas/rec-1',
    );

    fireEvent.click(screen.getByRole('button', { name: 'Anular' }));
    const confirmar = await screen.findByRole('alertdialog');
    fireEvent.click(within(confirmar).getByRole('button', { name: 'Anular receta' }));
    await waitFor(() =>
      expect(mockedFetchApi).toHaveBeenCalledWith('/recetas/rec-1/anular', { method: 'PATCH' }),
    );
  });

  it('registra una consulta sin cobrar y no envía una vacía', async () => {
    renderHistoria();
    fireEvent.click(screen.getByRole('button', { name: 'Registrar consulta' }));
    const dialog = await screen.findByRole('dialog');

    fireEvent.click(within(dialog).getByRole('button', { name: 'Guardar consulta' }));
    expect(await within(dialog).findByText(/al menos un dato/)).toBeTruthy();

    fireEvent.change(within(dialog).getByLabelText('Motivo'), { target: { value: 'Control' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Guardar consulta' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    const [, opts] = mockedFetchApi.mock.calls.find(([path]) => path === '/notas-clinicas')!;
    expect(JSON.parse(String(opts?.body))).toMatchObject({ pacienteId: 'pac-1', motivo: 'Control' });
  });

  it('crea una receta desde una consulta y abre la vista imprimible', async () => {
    renderHistoria();
    fireEvent.click(await screen.findByRole('button', { name: 'Recetar' }));
    const dialog = await screen.findByRole('dialog');

    for (const [campo, valor] of [
      [/^Medicamento(?! \d| ?s)/, 'Meloxicam'],
      [/^Dosis/, '1 ml'],
      [/^Frecuencia/, 'diaria'],
      [/^Duración/, '3 días'],
    ] as const) {
      fireEvent.change(within(dialog).getByRole('textbox', { name: campo }), {
        target: { value: valor },
      });
    }
    fireEvent.click(within(dialog).getByRole('button', { name: 'Guardar receta' }));

    await waitFor(() =>
      expect(pushMock).toHaveBeenCalledWith('/vet/admin/pacientes/pac-1/recetas/rec-2'),
    );
    const [, opts] = mockedFetchApi.mock.calls.find(([path]) => path === '/recetas')!;
    const cuerpo = JSON.parse(String(opts?.body));
    expect(cuerpo).toMatchObject({ pacienteId: 'pac-1', notaId: 'nc-1' });
    expect(cuerpo.medicamentos).toEqual([
      { nombre: 'Meloxicam', dosis: '1 ml', frecuencia: 'diaria', duracion: '3 días', indicaciones: '' },
    ]);
  });

  it('el acceso de soporte no pide ni muestra contenido clínico', () => {
    useAdminStore.setState({ impersonation: { active: true, superAdminEmail: 'a@b.c' } });
    renderHistoria();

    expect(screen.getByText(/soporte no muestra/)).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
    expect(mockedFetchApi).not.toHaveBeenCalled();
  });
});
