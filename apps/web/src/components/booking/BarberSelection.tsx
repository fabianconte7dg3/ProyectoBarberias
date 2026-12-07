'use client';
import Image from 'next/image';
import { Empleado } from '@/lib/types';
import { useTenant } from '@/lib/tenant-context';
import { Check, UserCircle2 } from 'lucide-react';

interface Props {
  empleados: Empleado[];
  selectedId?: string | null; // null significa "Cualquiera"
  onSelect: (id: string | null) => void;
}

export function BarberSelection({ empleados, selectedId, onSelect }: Props) {
  const { terminologiaEmpleado } = useTenant();
  return (
    <div className="space-y-4 mt-8">
      <h2 className="text-base sm:text-lg font-bold px-1 text-foreground">Elige a tu {terminologiaEmpleado.toLowerCase()}</h2>
      
      {/* Grilla Responsiva para Empleados (Desktop y Mobile Grid) */}
      <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 gap-3">
        
        {/* Opción especial: Cualquiera */}
        <button
          onClick={() => onSelect(null)}
          className={`flex flex-col items-center space-y-2 p-3 rounded-2xl border-2 transition-all ${
            selectedId === null ? 'border-primary bg-primary/5 shadow-md' : 'border-border bg-card hover:bg-secondary/50'
          }`}
          aria-pressed={selectedId === null}
        >
          <div className={`relative w-14 h-14 sm:w-16 sm:h-16 rounded-full flex items-center justify-center border-2 ${
            selectedId === null ? 'border-primary text-primary bg-card' : 'border-border text-secondary-foreground bg-secondary'
          }`}>
            <UserCircle2 size={32} strokeWidth={1.5} />
            {selectedId === null && (
              <div className="absolute -bottom-1 -right-1 bg-primary text-primary-foreground rounded-full p-0.5">
                <Check size={12} strokeWidth={4} />
              </div>
            )}
          </div>
          <span className="text-xs sm:text-sm font-semibold text-center leading-tight text-foreground">Cualquiera</span>
        </button>

        {/* Mapeo de empleados reales */}
        {empleados.map((b) => {
          const isSelected = selectedId === b.id;
          return (
            <button
              key={b.id}
              onClick={() => onSelect(b.id)}
              className={`flex flex-col items-center space-y-2 p-3 rounded-2xl border-2 transition-all ${
                isSelected ? 'border-primary bg-primary/5 shadow-md' : 'border-border bg-card hover:bg-secondary/50'
              }`}
              aria-pressed={isSelected}
            >
              <div className={`relative w-14 h-14 sm:w-16 sm:h-16 rounded-full flex items-center justify-center border-2 bg-card ${
                isSelected ? 'border-primary' : 'border-border'
              }`}>
                {b.fotoUrl ? (
                  <Image
                    src={b.fotoUrl}
                    alt={b.nombre}
                    width={64}
                    height={64}
                    unoptimized
                    className="w-full h-full rounded-full object-cover"
                  />
                ) : (
                  <span className="text-lg font-bold text-muted-foreground">{b.nombre.charAt(0)}</span>
                )}
                
                {isSelected && (
                  <div className="absolute -bottom-1 -right-1 bg-primary text-primary-foreground rounded-full p-0.5">
                    <Check size={12} strokeWidth={4} />
                  </div>
                )}
              </div>
              <span className="text-xs sm:text-sm font-semibold text-center leading-tight text-foreground">{b.nombre}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
