import type { PitchDoc } from '@/lib/crm/pitch';

/**
 * Podklad pre majiteľa: značka NajBývanie (nie Rozia). Štýly sú priamo v dokumente, aby vyzeral rovnako na obrazovke,
 * pri tlači aj v PDF z iPhonu (PrintButton). Písmo nie je pod 16 px.
 */
const CSS = `
.pitch{--navy:#16226b;--accent:#6fa8ff;--ink:#1b2236;--muted:#4b5468;--line:#d9deea;background:#fff;color:var(--ink);font-family:var(--font-archivo),Archivo,system-ui,sans-serif;font-size:16px;line-height:1.5;max-width:820px;margin:0 auto;border:1px solid var(--line);border-radius:12px;overflow:hidden}
.pitch *{box-sizing:border-box}
.pitch h1,.pitch h2,.pitch h3,.pitch p,.pitch ol,.pitch ul,.pitch dl,.pitch dd{margin:0;padding:0}
.pitch-head{background:var(--navy);color:#fff;padding:28px 36px}
.pitch-brand{display:flex;align-items:center;gap:10px;font-weight:800;font-size:22px;letter-spacing:.02em}
.pitch-brand i{display:inline-block;width:14px;height:14px;background:var(--accent);border-radius:3px}
.pitch-head h1{font-size:30px;line-height:1.2;margin-top:18px;font-weight:800}
.pitch-head p{margin-top:6px;color:#cfdcff}
.pitch-body{padding:28px 36px 20px}
.pitch h2{font-size:20px;font-weight:800;color:var(--navy);margin:26px 0 12px;padding-bottom:6px;border-bottom:2px solid var(--accent)}
.pitch h2:first-child{margin-top:0}
.pitch-facts{display:grid;grid-template-columns:repeat(2,1fr);gap:10px 24px}
.pitch-facts dt{color:var(--muted)}
.pitch-facts dd{font-weight:700}
.pitch-est{background:#eef3ff;border-left:6px solid var(--navy);border-radius:8px;padding:16px 20px;margin-top:14px;break-inside:avoid}
.pitch-est strong{display:block;font-size:28px;color:var(--navy);line-height:1.2}
.pitch-est span{display:block;color:var(--muted);margin-top:6px}
.pitch-steps{list-style:none;display:grid;gap:12px}
.pitch-steps li{display:grid;grid-template-columns:40px 1fr;gap:14px;break-inside:avoid}
.pitch-steps b{display:grid;place-items:center;width:40px;height:40px;border-radius:50%;background:var(--navy);color:#fff;font-size:18px}
.pitch-steps h3{font-size:17px;font-weight:700}
.pitch-steps p{color:var(--muted)}
.pitch-broker{break-inside:avoid;border:1px solid var(--line);border-radius:10px;padding:16px 20px}
.pitch-broker h3{font-size:22px;color:var(--navy);font-weight:800}
.pitch-broker p{margin-top:8px;white-space:pre-line}
.pitch-foot{padding:14px 36px 22px;color:var(--muted);display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap}
@media (max-width:560px){.pitch-head,.pitch-body,.pitch-foot{padding-left:20px;padding-right:20px}.pitch-facts{grid-template-columns:1fr}}
@media print{.pitch{border:0;border-radius:0;max-width:none}.pitch-head{-webkit-print-color-adjust:exact;print-color-adjust:exact}.pitch-est,.pitch-steps b{-webkit-print-color-adjust:exact;print-color-adjust:exact}}
`;

export function PitchDocument({ doc }: { doc: PitchDoc }) {
  return (
    <article className="pitch" aria-label="Podklad pre majiteľa nehnuteľnosti">
      <style dangerouslySetInnerHTML={{ __html: CSS }} />
      <header className="pitch-head">
        <div className="pitch-brand"><i aria-hidden="true" />NajBývanie</div>
        <h1>{doc.title}</h1>
        <p>Podklad pre majiteľa nehnuteľnosti · {doc.dateText}</p>
      </header>
      <div className="pitch-body">
        <h2>Vaša nehnuteľnosť</h2>
        <dl className="pitch-facts">
          {doc.facts.map((f) => (<div key={f.label}><dt>{f.label}</dt><dd>{f.value}</dd></div>))}
        </dl>
        {doc.estimate && (
          <div className="pitch-est">
            <strong>{doc.estimate.text}</strong>
            <span>Orientačný odhad ceny. {doc.estimate.note}</span>
          </div>
        )}
        <h2>Ako prebieha predaj</h2>
        <ol className="pitch-steps">
          {doc.steps.map((s, i) => (
            <li key={s.title}><b aria-hidden="true">{i + 1}</b><div><h3>{s.title}</h3><p>{s.text}</p></div></li>
          ))}
        </ol>
        <h2>Váš maklér</h2>
        <section className="pitch-broker">
          <h3>{doc.broker.name}</h3>
          {doc.broker.intro && <p>{doc.broker.intro}</p>}
          {doc.broker.lines.length > 0 && <p>{doc.broker.lines.join('\n')}</p>}
        </section>
        {doc.terms && (<><h2>Podmienky spolupráce</h2><p>{doc.terms}</p></>)}
      </div>
      <footer className="pitch-foot"><span>NajBývanie</span><span>Nezáväzný podklad, nie je zmluvou ani ponukou.</span></footer>
    </article>
  );
}
