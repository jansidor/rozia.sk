import type { ReactNode } from 'react';

/** Template sa na rozdiel od layoutu pri každej navigácii pripojí znova, takže nová obrazovka krátko vojde (app/crm/motion.css). */
export default function CrmTemplate({ children }: { children: ReactNode }) {
  return <div className="crm-page">{children}</div>;
}
