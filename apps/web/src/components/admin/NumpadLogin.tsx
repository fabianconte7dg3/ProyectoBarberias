'use client';

import React, { useEffect, useCallback } from 'react';
import { ArrowLeft, Delete, Check } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Alert } from '@/components/ui/alert';
import { cn } from '@/lib/utils';

interface NumpadLoginProps {
  pin: string;
  setPin: (pin: string) => void;
  onSubmit: (pinToSubmit?: string) => void;
  error: boolean;
  isLoading: boolean;
  onBack: () => void;
  userName: string;
}

const PIN_LENGTH = 4;

export function NumpadLogin({
  pin,
  setPin,
  onSubmit,
  error,
  isLoading,
  onBack,
  userName,
}: NumpadLoginProps) {
  const handleInput = useCallback(
    (value: string) => {
      if (isLoading) return;
      if (pin.length < PIN_LENGTH) {
        const newPin = pin + value;
        setPin(newPin);
        if (newPin.length === PIN_LENGTH) {
          setTimeout(() => onSubmit(newPin), 50);
        }
      }
    },
    [pin, setPin, onSubmit, isLoading],
  );

  const handleDelete = useCallback(() => {
    if (isLoading) return;
    setPin(pin.slice(0, -1));
  }, [pin, setPin, isLoading]);

  // Manejador para teclado físico (soporte para PC + Enter)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (isLoading) return;
      if (e.key >= '0' && e.key <= '9') {
        handleInput(e.key);
      } else if (e.key === 'Backspace') {
        handleDelete();
      } else if (e.key === 'Enter' && pin.length === PIN_LENGTH) {
        onSubmit(pin);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleInput, handleDelete, isLoading, pin, onSubmit]);

  const digitButtonClass =
    'h-16 sm:h-[72px] rounded-xl border border-border bg-card text-foreground text-2xl font-semibold tabular transition-colors hover:bg-surface-hover hover:border-border-strong active:scale-[0.98] focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/30 disabled:pointer-events-none disabled:opacity-40 cursor-pointer';

  return (
    <div
      className={cn(
        'w-full max-w-sm mx-auto flex flex-col items-center',
        error && 'animate-shake',
      )}
    >
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={onBack}
        className="mb-5 text-muted-foreground"
      >
        <ArrowLeft size={16} aria-hidden="true" />
        <span>Cambiar de usuario</span>
      </Button>

      <h2 className="text-xl font-semibold tracking-tight text-foreground mb-1">
        Hola, {userName}
      </h2>
      <p className="text-sm text-muted-foreground mb-6">Ingresa tu PIN de 4 dígitos</p>

      {/* Indicador de dígitos */}
      <div className="flex justify-center gap-4 mb-6" aria-label={`PIN ingresado: ${pin.length} de ${PIN_LENGTH} dígitos`}>
        {Array.from({ length: PIN_LENGTH }).map((_, i) => {
          const filled = i < pin.length;
          return (
            <div
              key={i}
              className={cn(
                'size-4 rounded-full border transition-colors duration-150',
                error
                  ? 'border-destructive bg-destructive-soft'
                  : filled
                    ? 'border-primary bg-primary'
                    : 'border-border-strong bg-surface',
              )}
            />
          );
        })}
      </div>

      {error && (
        <Alert variant="destructive" className="w-full mb-4">
          PIN incorrecto. Intenta nuevamente.
        </Alert>
      )}

      {isLoading && (
        <p className="text-muted-foreground mb-4 text-sm font-medium">
          Validando PIN...
        </p>
      )}

      {/* Teclado numérico táctil */}
      <div className="grid grid-cols-3 gap-3 w-full mb-4">
        {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((num) => (
          <button
            key={num}
            type="button"
            onClick={() => handleInput(num.toString())}
            disabled={isLoading}
            className={digitButtonClass}
          >
            {num}
          </button>
        ))}

        {/* Botón Borrar */}
        <button
          type="button"
          onClick={handleDelete}
          disabled={isLoading || pin.length === 0}
          aria-label="Borrar dígito"
          className="h-16 sm:h-[72px] flex justify-center items-center rounded-xl border border-border bg-surface text-muted-foreground hover:bg-surface-hover hover:text-foreground active:scale-[0.98] transition-colors focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/30 disabled:pointer-events-none disabled:opacity-40 cursor-pointer"
        >
          <Delete size={24} aria-hidden="true" />
        </button>

        {/* Cero */}
        <button
          type="button"
          onClick={() => handleInput('0')}
          disabled={isLoading}
          className={digitButtonClass}
        >
          0
        </button>

        {/* Botón Confirmar rápido */}
        <button
          type="button"
          onClick={() => onSubmit(pin)}
          disabled={isLoading || pin.length !== PIN_LENGTH}
          aria-label="Confirmar PIN"
          title="Ingresar"
          className={cn(
            'h-16 sm:h-[72px] flex justify-center items-center rounded-xl border transition-colors active:scale-[0.98] focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/30 disabled:pointer-events-none cursor-pointer',
            pin.length === PIN_LENGTH && !isLoading
              ? 'border-primary bg-primary text-primary-foreground hover:bg-primary/90'
              : 'border-border bg-surface text-muted-foreground opacity-40',
          )}
        >
          <Check size={24} aria-hidden="true" />
        </button>
      </div>

      {/* Botón de Confirmación Expreso debajo */}
      <Button
        type="button"
        size="lg"
        onClick={() => onSubmit(pin)}
        disabled={pin.length !== PIN_LENGTH}
        loading={isLoading}
        className="w-full"
      >
        <span>Ingresar</span>
        <Check size={18} aria-hidden="true" />
      </Button>
    </div>
  );
}
