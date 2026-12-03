import { forwardRef, type ButtonHTMLAttributes } from "react";
import { cn } from "@/lib/cn";
import Spinner from "./Spinner";

export type ButtonVariant = "primary" | "secondary" | "danger" | "danger-outline" | "warning" | "ghost" | "link" | "link-danger";
export type ButtonSize = "sm" | "md" | "lg";

// Botones Fiori: primario azul lleno (uno por zona), secundario blanco con borde y texto azul, transparente y enlace en azul.
// La presión al tocar (clase `press`) está en globals.css.
const VARIANTS: Record<ButtonVariant, string> = {
  primary: "border border-primary bg-primary text-on-primary hover:border-primary-hover hover:bg-primary-hover",
  secondary: "border border-slate-300 bg-surface text-primary hover:border-primary hover:bg-primary-soft",
  // Rojo y ámbar suaves: el color dice "ojo" sin gritar; la acción principal sigue siendo la azul.
  danger: "border border-red-200 bg-red-50 text-red-700 hover:border-red-300 hover:bg-red-100",
  "danger-outline": "border border-red-300 bg-surface text-red-700 hover:bg-red-50",
  warning: "border border-amber-300 bg-attention-soft text-attention-strong hover:bg-amber-200",
  ghost: "border border-transparent text-primary hover:bg-primary-soft",
  link: "text-primary hover:text-primary-hover hover:underline underline-offset-2",
  "link-danger": "text-red-700 hover:underline underline-offset-2",
};

const SIZES: Record<ButtonSize, string> = {
  // 44 px de alto en celular (dedo), 28/32/40 desde sm. `min-h` y no `h`: un texto largo puede envolver sin desbordar.
  sm: "min-h-9 rounded-lg px-3 py-1 text-[13px] sm:min-h-7",
  md: "min-h-11 rounded-lg px-4 py-1.5 text-sm sm:min-h-8",
  lg: "min-h-11 rounded-lg px-5 py-2 text-sm sm:min-h-10",
};

// Los botones de texto (link) no llevan relleno: solo el tamaño de letra.
// En celular el área táctil sube a ~44 px con relleno vertical compensado por margen negativo, así el texto no cambia de lugar.
const LINK_SIZES: Record<ButtonSize, string> = {
  sm: "text-xs max-sm:-my-3.5 max-sm:py-3.5",
  md: "text-sm max-sm:-my-3 max-sm:py-3",
  lg: "text-sm max-sm:-my-3 max-sm:py-3",
};

/** Clases de un botón del sistema, para estilar un <Link> o <a> como botón. */
export function buttonClass({
  variant = "primary",
  size = "md",
  className,
}: {
  variant?: ButtonVariant;
  size?: ButtonSize;
  className?: string;
} = {}) {
  const isLink = variant === "link" || variant === "link-danger";
  return cn(
    "press inline-flex items-center justify-center gap-2 font-medium transition-colors duration-fast ease-out-expo",
    "disabled:cursor-not-allowed disabled:opacity-50",
    VARIANTS[variant],
    isLink ? LINK_SIZES[size] : SIZES[size],
    className
  );
}

type Props = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** Muestra un spinner y bloquea el botón mientras la acción está en curso. */
  loading?: boolean;
};

const Button = forwardRef<HTMLButtonElement, Props>(function Button(
  { variant = "primary", size = "md", loading = false, disabled, className, children, type = "button", ...rest },
  ref
) {
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={buttonClass({ variant, size, className })}
      {...rest}
    >
      {loading && <Spinner className="h-3.5 w-3.5" />}
      {children}
    </button>
  );
});

export default Button;
