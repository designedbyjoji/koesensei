/**
 * 共用 UI 元件（Dark Audio Studio）。修改前需全組同意。
 */
import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";
import type { PassState } from "@/contracts";

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

export function Card({ className, children, ...rest }: ComponentProps<"section">) {
  return (
    <section className={cx("rounded-xl border border-line bg-surface p-5", className)} {...rest}>
      {children}
    </section>
  );
}

export function CardTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-4 flex items-center justify-between gap-3">
      <h2 className="text-sm font-medium text-ink">{children}</h2>
      {action}
    </div>
  );
}

type Variant = "primary" | "secondary" | "ghost" | "danger";
const variants: Record<Variant, string> = {
  primary: "bg-ink text-bg hover:bg-white",
  secondary: "border border-line bg-surface-2 text-ink hover:border-white/20",
  ghost: "text-ink-2 hover:text-ink hover:bg-white/5",
  danger: "border border-fail/40 text-fail hover:bg-fail/10",
};
const base =
  "inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40";

export function Button({ variant = "secondary", className, ...rest }: ComponentProps<"button"> & { variant?: Variant }) {
  return <button type="button" className={cx(base, variants[variant], className)} {...rest} />;
}

export function LinkButton({
  variant = "secondary",
  className,
  ...rest
}: ComponentProps<typeof Link> & { variant?: Variant }) {
  return <Link className={cx(base, variants[variant], className)} {...rest} />;
}

const toneClass = {
  hit: "bg-hit/15 text-hit",
  warn: "bg-warn/15 text-warn",
  fail: "bg-fail/15 text-fail",
  user: "bg-user/15 text-user",
  neutral: "bg-white/5 text-ink-2",
};
export type Tone = keyof typeof toneClass;

export function Badge({ tone = "neutral", children }: { tone?: Tone; children: ReactNode }) {
  return (
    <span className={cx("inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-medium", toneClass[tone])}>
      {children}
    </span>
  );
}

export const PASS_LABEL: Record<PassState, string> = { pass: "已達標", close: "接近", fail: "未達標" };
export const PASS_TONE: Record<PassState, Tone> = { pass: "hit", close: "warn", fail: "fail" };
export const PASS_BG: Record<PassState, string> = { pass: "bg-hit", close: "bg-warn", fail: "bg-fail" };
export const PASS_BG_SOFT: Record<PassState, string> = { pass: "bg-hit/20", close: "bg-warn/20", fail: "bg-fail/20" };

export function PageHeader({ title, eyebrow, back, actions }: { title: ReactNode; eyebrow?: ReactNode; back?: { href: string; label: string }; actions?: ReactNode }) {
  return (
    <header className="mb-6 flex items-end justify-between gap-4">
      <div>
        {back && (
          <Link href={back.href} className="mb-2 inline-block text-xs text-ink-3 hover:text-ink-2">
            ← {back.label}
          </Link>
        )}
        {eyebrow && <p className="text-xs text-ink-3">{eyebrow}</p>}
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
      </div>
      {actions && <div className="flex items-center gap-2">{actions}</div>}
    </header>
  );
}

/** 二選一／多選一的分段切換 */
export function Segmented<T extends string>({
  value,
  onChange,
  options,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: ReactNode; hint?: ReactNode }[];
}) {
  return (
    <div className="grid auto-cols-fr grid-flow-col gap-2">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          onClick={() => onChange(o.value)}
          className={cx(
            "rounded-lg border px-3 py-2.5 text-left transition-colors",
            value === o.value ? "border-white/30 bg-surface-2" : "border-line hover:border-white/15",
          )}
        >
          <div className="text-sm font-medium">{o.label}</div>
          {o.hint && <div className="mt-0.5 text-xs text-ink-3">{o.hint}</div>}
        </button>
      ))}
    </div>
  );
}

export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: ReactNode }) {
  return (
    <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-ink-2">
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={cx("relative h-5 w-9 rounded-full transition-colors", checked ? "bg-hit" : "bg-white/15")}
      >
        <span className={cx("absolute top-0.5 h-4 w-4 rounded-full bg-white transition-all", checked ? "left-[18px]" : "left-0.5")} />
      </button>
      {label}
    </label>
  );
}

export function Stat({ label, value, sub }: { label: ReactNode; value: ReactNode; sub?: ReactNode }) {
  return (
    <Card className="p-4">
      <div className="text-xs text-ink-3">{label}</div>
      <div className="mt-1 flex items-baseline gap-2">
        <span className="tabular text-3xl font-semibold">{value}</span>
        {sub}
      </div>
    </Card>
  );
}

export function PageFallback() {
  return <div className="p-8 text-sm text-ink-3">載入中…</div>;
}

export function ErrorNote({ error }: { error: unknown }) {
  return (
    <Card className="border-fail/30 text-sm text-fail">
      出錯了：{error instanceof Error ? error.message : String(error)}
    </Card>
  );
}

/** 開發中的佔位區塊：標示「這裡之後要做什麼、誰負責」 */
export function Placeholder({ owner, children }: { owner: string; children: ReactNode }) {
  return (
    <div className="rounded-lg border border-dashed border-white/15 px-3 py-2 text-xs text-ink-3">
      <span className="mr-2 rounded bg-white/5 px-1.5 py-0.5 font-mono text-[10px]">TODO·{owner}</span>
      {children}
    </div>
  );
}

export { cx };
