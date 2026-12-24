import { BadgeCheck, Eye, FileSignature, KeyRound, Landmark, Mail, Phone, ScrollText, Wallet, type LucideIcon } from 'lucide-react';
import { eurText, type PitchDoc } from '@/lib/crm/pitch';

/**
 * Podklad pre majiteľa, dve strany A4. Značka NajBývanie (nie Rozia), písmo aplikácie.
 * Štýly sú v dokumente, aby vyzeral rovnako na obrazovke, pri tlači aj v PDF z iPhonu (PrintButton). Písmo nie je pod 16 px.
 */
const CSS = `
.pitch{--navy:#16226b;--blue:#2f6fde;--accent:#6fa8ff;--red:#d32f4a;--ink:#1b2236;--muted:#4b5468;--line:#dde3f0;font-family:var(--font-sans,'Inter Variable',system-ui,sans-serif);font-size:16px;line-height:1.5;color:var(--ink);max-width:794px;margin:0 auto}
.pitch *{box-sizing:border-box}
.pitch h1,.pitch h2,.pitch h3,.pitch p,.pitch ol,.pitch dl,.pitch dd{margin:0;padding:0}
.pitch h1,.pitch h2,.pitch h3,.pitch-top{font-family:var(--font-display,'Plus Jakarta Sans Variable',var(--font-sans,system-ui),sans-serif)}
.pitch-page{background:#fff;border:1px solid var(--line);border-radius:12px;overflow:hidden;margin-bottom:24px;position:relative;display:flex;flex-direction:column;min-height:1123px}
.pitch-head{background:linear-gradient(135deg,#16226b 0%,#1f3a9a 100%);color:#fff;padding:28px 40px 40px;position:relative;overflow:hidden}
.pitch-head svg.deco{position:absolute;right:-10px;bottom:-6px;opacity:.95}
.pitch-head,.pitch-top,.pitch-band,.pitch-foot{flex-shrink:0}
.pitch-top{background:#fff;padding:14px 40px 12px;border-bottom:4px solid var(--red)}
.pitch-head h1{font-size:34px;line-height:1.15;margin-top:0;font-weight:800;max-width:70%}
.pitch-head p{margin-top:8px;color:#cfdcff}
.pitch-body{padding:24px 40px;flex:1;display:flex;flex-direction:column;gap:18px}
.pitch h2{font-size:21px;font-weight:800;color:var(--navy);display:flex;align-items:center;gap:10px}
.pitch h2::before{content:'';width:8px;height:22px;border-radius:3px;background:var(--red)}
.pitch-facts{display:grid;grid-template-columns:repeat(2,1fr);gap:12px}
.pitch-facts div{background:#f3f6fd;border-radius:10px;padding:10px 16px;border-left:5px solid var(--blue)}
.pitch-facts dt{color:var(--muted)}
.pitch-facts dd{font-weight:700}
.pitch-est{box-shadow:0 10px 24px rgba(31,58,154,.25);background:linear-gradient(135deg,#1f3a9a,#2f6fde);color:#fff;border-radius:16px;padding:26px 30px;break-inside:avoid}
.pitch-est small{display:inline-block;background:rgba(255,255,255,.18);border-radius:99px;padding:2px 14px;font-weight:700}
.pitch-est strong{display:block;font-family:var(--font-display,inherit);font-size:38px;line-height:1.15;margin-top:12px}
.pitch-bar{position:relative;height:12px;border-radius:99px;background:rgba(255,255,255,.25);margin:20px 0 6px}
.pitch-bar i{position:absolute;left:12%;right:12%;top:0;bottom:0;border-radius:99px;background:#fff}
.pitch-scale{display:flex;justify-content:space-between;padding:0 12%;font-weight:700}
.pitch-est p{margin-top:16px;color:#e3ecff}
.pitch-noest{border:2px dashed var(--line);border-radius:14px;padding:20px 26px;color:var(--muted)}
.pitch-broker{display:grid;grid-template-columns:132px 1fr;gap:30px;align-items:center;border:1px solid var(--line);border-radius:16px;padding:22px 26px;break-inside:avoid;background:#fbfcff}
.pitch-photo{width:132px;height:132px;border-radius:50%;object-fit:cover;background:linear-gradient(135deg,#dfe9ff,#f3f7ff);box-shadow:0 0 0 6px #fff,0 0 0 10px var(--accent);display:grid;place-items:center;color:var(--navy);font-weight:800;font-size:42px;font-family:var(--font-display,inherit);}
.pitch-broker h3{font-size:26px;color:var(--navy);font-weight:800;line-height:1.2}
.pitch-broker p{margin-top:8px;white-space:pre-line}
.pitch-contact{display:flex;flex-wrap:wrap;gap:6px 22px;margin-top:12px;font-weight:700}
.pitch-contact span{display:inline-flex;align-items:center;gap:8px}
.pitch-steps{list-style:none;display:grid;gap:7px;position:relative}
.pitch-steps li{display:grid;grid-template-columns:52px 1fr;gap:16px;align-items:center;break-inside:avoid;border-radius:14px;padding:4px 16px 4px 8px;border-left:6px solid var(--c);background:color-mix(in srgb,var(--c) 9%,#fff)}
.pitch-ico{width:52px;height:52px;border-radius:14px;display:grid;place-items:center;color:#fff}
.pitch-steps h3{font-size:18px;font-weight:800;display:flex;gap:8px;align-items:baseline}
.pitch-steps h3 em{font-style:normal;color:var(--muted);font-size:16px;font-weight:700}
.pitch-steps p{color:var(--muted)}
.pitch p.pitch-note{color:var(--muted);background:#f3f6fd;border-radius:10px;padding:10px 16px}
.pitch-terms{border-left:5px solid var(--red);padding:6px 0 6px 16px}
.pitch-band{background:var(--navy);color:#fff;padding:18px 40px;display:flex;justify-content:space-between;align-items:center;gap:16px;flex-wrap:wrap}
.pitch-band b{font-size:19px;font-family:var(--font-display,inherit)}
.pitch-band span{display:inline-flex;align-items:center;gap:8px;margin-left:18px}
.pitch-foot{padding:12px 40px 18px;color:var(--muted);display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap}
@media (max-width:640px){.pitch-head,.pitch-body,.pitch-foot,.pitch-band{padding-left:20px;padding-right:20px}.pitch-head h1{max-width:none;font-size:28px}.pitch-head svg.deco{display:none}.pitch-top{padding-left:20px;padding-right:20px}.pitch-facts{grid-template-columns:1fr}.pitch-broker{grid-template-columns:1fr;justify-items:center;text-align:center}.pitch-page{min-height:0}.pitch-est strong{font-size:30px}}
@media print{
  @page{size:A4;margin:0}
  .pitch{max-width:none}
  .pitch-page{border:0;border-radius:0;margin:0;width:210mm;height:296mm;min-height:0;break-after:page;page-break-after:always}
  .pitch-page:last-child{break-after:auto;page-break-after:auto}
  .pitch *{-webkit-print-color-adjust:exact;print-color-adjust:exact}
}
`;

const STEP_ICONS: { Icon: LucideIcon; color: string }[] = [
  { Icon: FileSignature, color: '#2f6fde' },
  { Icon: Eye, color: '#0e8f86' },
  { Icon: Wallet, color: '#d98a00' },
  { Icon: ScrollText, color: '#6d4bc2' },
  { Icon: Landmark, color: '#c2416c' },
  { Icon: KeyRound, color: '#2e8b57' },
  { Icon: BadgeCheck, color: '#16226b' },
];

function Brand({ src, height }: { src: string; height: number }) {
  return (
    <div className="pitch-top">
      {/* eslint-disable-next-line @next/next/no-img-element -- logo firmy NajBývanie z public/, PDF z prehliadača */}
      <img src={src} alt="NajBývanie" height={height} style={{ height, width: 'auto', display: 'block' }} />
    </div>
  );
}

const Deco = () => (
  <svg className="deco" width="300" height="170" viewBox="0 0 300 170" aria-hidden="true">
    <rect x="30" y="86" width="86" height="84" rx="4" fill="#2f6fde" opacity=".55" />
    <rect x="124" y="46" width="100" height="124" rx="4" fill="#6fa8ff" opacity=".6" />
    <path d="M110 86 167 30l62 56z" fill="#fff" opacity=".18" />
    <g fill="#fff" opacity=".55"><rect x="140" y="64" width="18" height="18" rx="2" /><rect x="170" y="64" width="18" height="18" rx="2" /><rect x="140" y="96" width="18" height="18" rx="2" /><rect x="170" y="96" width="18" height="18" rx="2" /><rect x="50" y="104" width="16" height="16" rx="2" /><rect x="76" y="104" width="16" height="16" rx="2" /></g>
    <rect x="240" y="100" width="46" height="70" rx="4" fill="#fff" opacity=".28" />
  </svg>
);

export function PitchDocument({ doc }: { doc: PitchDoc }) {
  const b = doc.broker;
  const contact = (
    <div className="pitch-contact">
      {b.phone && <span><Phone size={18} aria-hidden="true" />{b.phone}</span>}
      {b.email && <span><Mail size={18} aria-hidden="true" />{b.email}</span>}
    </div>
  );
  return (
    <article className="pitch" aria-label="Podklad pre majiteľa nehnuteľnosti">
      <style dangerouslySetInnerHTML={{ __html: CSS }} />
      <section className="pitch-page">
        <Brand src={doc.logoSrc} height={doc.logoTall ? 96 : 60} />
        <header className="pitch-head">
          <h1>{doc.title}</h1>
          <p>Odhad ceny, postup predaja a váš maklér · {doc.dateText}</p>
          <Deco />
        </header>
        <div className="pitch-body">
          <h2>Vaša nehnuteľnosť</h2>
          <dl className="pitch-facts">
            {doc.facts.map((f) => (<div key={f.label}><dt>{f.label}</dt><dd>{f.value}</dd></div>))}
          </dl>
          {doc.estimate ? (
            <div className="pitch-est">
              <small>Orientačný odhad ceny</small>
              <strong>{doc.estimate.text}</strong>
              {doc.estimate.low != null && doc.estimate.high != null && (
                <>
                  <div className="pitch-bar" aria-hidden="true"><i /></div>
                  <div className="pitch-scale"><span>{eurText(doc.estimate.low)}</span><span>{eurText(doc.estimate.high)}</span></div>
                </>
              )}
              <p>{doc.estimate.note}</p>
            </div>
          ) : (
            <div className="pitch-noest">Cenu nehnuteľnosti určíme po obhliadke a porovnaní s trhom.</div>
          )}
          <h2>Váš maklér</h2>
          <section className="pitch-broker">
            {b.photoUrl
              // eslint-disable-next-line @next/next/no-img-element -- podpísaná adresa fotky, PDF z prehliadača
              ? <img className="pitch-photo" src={b.photoUrl} alt={b.name} crossOrigin="anonymous" />
              : <div className="pitch-photo" aria-hidden="true">{b.initials}</div>}
            <div>
              <h3>{b.name}</h3>
              {b.experience && <p><strong>{b.experience}</strong></p>}
              {b.intro && <p>{b.intro}</p>}
              {contact}
            </div>
          </section>
        </div>
        <footer className="pitch-foot"><span>NajBývanie</span><span>Nezáväzný podklad, nie je zmluvou ani ponukou.</span></footer>
      </section>

      <section className="pitch-page">
        <Brand src={doc.logoSrc} height={doc.logoTall ? 64 : 52} />
        <header className="pitch-head" style={{ padding: '20px 40px 26px' }}>
          <h1 style={{ marginTop: 0, fontSize: 28, maxWidth: '100%' }}>Ako prebieha predaj</h1>
          <p>Sedem krokov od dohody po uzavretie obchodu</p>
        </header>
        <div className="pitch-body">
          <ol className="pitch-steps">
            {doc.steps.map((s, i) => {
              const { Icon, color } = STEP_ICONS[i] ?? STEP_ICONS[0]!;
              return (
                <li key={s.title} style={{ ['--c' as string]: color }}>
                  <span className="pitch-ico" style={{ background: color }}><Icon size={26} aria-hidden="true" /></span>
                  <div><h3><em>{i + 1}.</em>{s.title}</h3><p>{s.text}</p></div>
                </li>
              );
            })}
          </ol>
          <p className="pitch-note">{doc.stepsNote}</p>
          {doc.terms && <div className="pitch-terms"><h2 style={{ marginBottom: 6 }}>Podmienky spolupráce</h2><p>{doc.terms}</p></div>}
        </div>
        <div className="pitch-band">
          <b>{b.name}</b>
          <div>
            {b.phone && <span><Phone size={18} aria-hidden="true" />{b.phone}</span>}
            {b.email && <span><Mail size={18} aria-hidden="true" />{b.email}</span>}
          </div>
        </div>
        <footer className="pitch-foot"><span>NajBývanie</span><span>Nezáväzný podklad, nie je zmluvou ani ponukou.</span></footer>
      </section>
    </article>
  );
}
