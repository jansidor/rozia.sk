import { ArrowLeft } from 'lucide-react';
import Link from '@/components/crm-link';

/** Jednotný odkaz „späť“ na začiatku podstránok CRM (šípka + text, dosť veľký na ťuknutie). */
export function BackLink({ href, children, className = '' }: { href: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={('mb-2 ' + className).trim()}>
      <Link href={href} className="inline-flex min-h-11 items-center gap-2 font-medium text-green-700 hover:underline">
        <ArrowLeft aria-hidden className="size-5" /> {children}
      </Link>
    </div>
  );
}
