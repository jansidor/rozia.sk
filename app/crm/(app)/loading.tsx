/** Kostra obrazovky počas načítania: tlmený shimmer namiesto prázdnej plochy (pohyb vypína prefers-reduced-motion). */
export default function Loading() {
  return (
    <div aria-busy="true" aria-live="polite">
      <span className="sr-only">Načítava sa…</span>
      <div className="crm-skel mb-6 h-9 w-48 rounded-lg" />
      <div className="grid gap-4 sm:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className="crm-skel h-28 rounded-2xl" />
        ))}
      </div>
      <div className="crm-skel mt-6 h-64 rounded-2xl" />
    </div>
  );
}
