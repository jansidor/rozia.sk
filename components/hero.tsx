import { ArrowRight, MapPin } from 'lucide-react';
import Image from 'next/image';
import heroPhoto from '@/public/img/hero.webp';
import { ButtonLink } from './ui/button';

export function Hero() {
  return (
    <section className="relative overflow-hidden bg-surface">
      <div aria-hidden className="pointer-events-none absolute inset-0">
        <Image src={heroPhoto} alt="" priority placeholder="blur" sizes="100vw" className="hero-photo absolute inset-0 size-full object-cover object-[70%_center] [mask-image:linear-gradient(to_bottom,rgb(0_0_0/.7)_0%,transparent_50%)] lg:object-center lg:[mask-image:linear-gradient(to_right,transparent_28%,rgb(0_0_0/.5)_52%,#000_82%)]" />
      </div>
      <div className="container-page relative pt-12 pb-28 sm:pt-20 sm:pb-40 lg:pt-28 lg:pb-44">
        <div className="hero-in max-w-3xl lg:max-w-[50%]">
          <p className="inline-flex items-center gap-2 rounded-full border border-subtle bg-white px-3 py-1.5 text-sm font-medium">
            <MapPin aria-hidden className="size-4 text-green-700" />
            Ružomberok · Liptovský Mikuláš · Jasná · Liptovská Mara
          </p>
          <h1 className="mt-5 text-4xl sm:text-5xl lg:text-6xl lg:leading-[1.08]">
            Koľko dnes stojí váš byt na&nbsp;Liptove?
          </h1>
          <p className="mt-5 max-w-2xl text-lg text-muted sm:text-xl">
            Na nacenime.sk zadáte adresu. Rozsah ceny uvidíte hneď, presné ocenenie od makléra z vašej lokality do 24 hodín. Bez záväzku.
          </p>
          <div className="mt-8">
            <ButtonLink href="https://nacenime.sk/" variant="brand" size="lg">
              Zistiť cenu na nacenime.sk
              <ArrowRight aria-hidden className="size-5" />
            </ButtonLink>
          </div>
          <div className="mt-5 flex flex-wrap gap-3">
            <ButtonLink href="/predaj/" variant="secondary">Hľadám bývanie</ButtonLink>
            <ButtonLink href="/kariera/" variant="secondary">Som maklér</ButtonLink>
          </div>
        </div>
      </div>
    </section>
  );
}
