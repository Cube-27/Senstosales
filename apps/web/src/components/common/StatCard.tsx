import { Link, type LinkProps } from "@tanstack/react-router";
import type { ReactNode } from "react";

import { cn } from "../../lib/cn.ts";

export type StatColor = "primary" | "success" | "warning" | "error" | "secondary";
type TrendDirection = "up" | "down" | "neutral";

export interface StatCardProps {
  readonly title: string;
  readonly value: string | number;
  readonly icon?: ReactNode;
  readonly trend?: { readonly value: string; readonly direction: TrendDirection };
  readonly color?: StatColor;
  /** A card that opens this route… */
  readonly to?: LinkProps["to"];
  /** …or runs this (a filter on the page). */
  readonly onClick?: () => void;
  readonly isActive?: boolean;
}

/** A figure is ink; green, amber and red only when it means done, look at this or wrong. */
const COLOURS: Record<StatColor, { value: string; active: string }> = {
  primary: { value: "", active: "bg-primary-subtle" },
  success: { value: "text-success", active: "bg-success-subtle" },
  warning: { value: "text-warning", active: "bg-warning-subtle" },
  error: { value: "text-error", active: "bg-error-subtle" },
  secondary: { value: "", active: "bg-secondary-subtle" },
};

const TREND: Record<TrendDirection, { label: string; arrow: string; colour: string }> = {
  up: { label: "Trending up:", arrow: "↑", colour: "text-success" },
  down: { label: "Trending down:", arrow: "↓", colour: "text-error" },
  neutral: { label: "No change:", arrow: "→", colour: "text-muted" },
};

/** A formatted amount (`₹1,200.00`, `-₹50.00`) shows its rupee sign in the sans face; anything else as is. */
function StatValue({ value }: { readonly value: string | number }) {
  const amount = typeof value === "string" ? /^(-?)₹(.+)$/.exec(value) : null;
  if (!amount) return value;
  return (
    <>
      {amount[1]}
      <span className="role-currency-symbol" aria-hidden="true">
        ₹
      </span>
      <span className="sr-only"> rupees </span>
      {amount[2]}
    </>
  );
}

/** One figure of a `StatCardRow`: its label with an optional icon, the value and an optional trend line. */
export function StatCard({
  title,
  value,
  icon,
  trend,
  color = "primary",
  to,
  onClick,
  isActive = false,
}: StatCardProps) {
  const colours = COLOURS[color];
  const clickable = to !== undefined || onClick !== undefined;
  const card = cn(
    "flex min-h-[84px] flex-col justify-center bg-surface px-4 py-3 text-left transition-colors duration-150",
    clickable && !isActive && "hover:bg-surface-sunken",
    isActive && colours.active,
  );
  const content = (
    <>
      <div className="flex items-center gap-2 text-muted">
        {icon}
        <p className="truncate role-field-label">{title}</p>
      </div>
      <p className={cn("mt-1 truncate role-kpi-lg", colours.value)}>
        <StatValue value={value} />
      </p>
      {trend && (
        <p className="mt-0.5 truncate role-metadata">
          <span className="sr-only">{TREND[trend.direction].label}</span>
          <span className={cn("mr-1 inline-block", TREND[trend.direction].colour)} aria-hidden="true">
            {TREND[trend.direction].arrow}
          </span>
          {trend.value}
        </p>
      )}
    </>
  );

  if (to !== undefined) {
    return (
      <Link to={to} className={card}>
        {content}
      </Link>
    );
  }
  if (onClick) {
    return (
      <button type="button" aria-pressed={isActive} onClick={onClick} className={cn(card, "w-full")}>
        {content}
      </button>
    );
  }
  return <div className={card}>{content}</div>;
}

/** The page summary panel: one bordered, divided row of `StatCard`s. */
export function StatCardRow({ children }: { readonly children: ReactNode }) {
  return (
    <section
      aria-label="Page summary"
      className="grid grid-cols-1 divide-y divide-border overflow-hidden rounded-md border border-border bg-surface sm:grid-cols-2 sm:divide-x sm:divide-y-0 lg:grid-cols-4"
    >
      {children}
    </section>
  );
}
