import React from "react";

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?:
    | "default"
    | "primary"
    | "accent"
    | "outline"
    | "success"
    | "warning"
    | "danger";
}

export function Badge({
  variant = "default",
  className = "",
  children,
  ...props
}: BadgeProps): React.JSX.Element {
  const base =
    "inline-flex items-center px-2.5 py-0.5 rounded-full font-mono text-[10px] font-semibold uppercase tracking-[0.1em] transition-colors";

  const variants = {
    default: "bg-surface-muted text-foreground border border-border",
    primary: "bg-primary/10 text-primary border border-primary/25",
    accent: "bg-accent/10 text-accent border border-accent/25",
    outline: "border border-border text-foreground-muted",
    success: "bg-success/10 text-success border border-success/25",
    warning: "bg-warning/10 text-warning border border-warning/25",
    danger: "bg-danger/10 text-danger border border-danger/25",
  };

  return (
    <span className={`${base} ${variants[variant]} ${className}`} {...props}>
      {children}
    </span>
  );
}
