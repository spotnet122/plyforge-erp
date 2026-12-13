import React from 'react';
import { ArrowRight, Factory, Layers3, ShieldCheck, Truck } from 'lucide-react';

const products = [
  { name: 'Plywood', detail: 'Panels for furniture and interiors', icon: Layers3 },
  { name: 'Flush Doors', detail: 'Dependable doors for everyday spaces', icon: Factory },
  { name: 'Made to specification', detail: 'Grades and sizes matched to the job', icon: ShieldCheck },
];

export default function LandingPage() {
  return (
    <div className="min-h-screen bg-[#f3f0e9] text-[#1f2d26]">
      <header className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-5 py-5 sm:px-8">
        <a href="./" className="flex items-center gap-3" aria-label="SSM Infratech home">
          <span className="grid size-10 place-items-center rounded-lg bg-[#183f35] text-sm font-black text-[#e8ca87]">SSM</span>
          <span className="text-lg font-black tracking-tight">SSM Infratech</span>
        </a>
        <a href="?app=1" className="rounded-full border border-[#1f473a] px-5 py-2.5 text-sm font-bold transition hover:bg-[#183f35] hover:text-white">Explore demo <span aria-hidden="true">↗</span></a>
      </header>

      <main>
        <section className="relative isolate mx-auto min-h-[610px] max-w-[1600px] overflow-hidden bg-[#172e28] text-white lg:min-h-[690px]">
          <img src={`${import.meta.env.BASE_URL}factory-hero.webp`} alt="Plywood and flush doors on a factory production line" className="absolute inset-0 h-full w-full object-cover object-center" fetchPriority="high" />
          <div className="absolute inset-0 bg-gradient-to-r from-[#10251f]/95 via-[#10251f]/72 to-[#10251f]/5" />
          <div className="relative mx-auto flex min-h-[610px] max-w-7xl flex-col justify-center px-6 py-20 sm:px-10 lg:min-h-[690px]">
            <p className="mb-5 w-fit border-l-4 border-[#d7af68] pl-3 text-xs font-black uppercase tracking-[0.24em] text-[#f5d89d]">SSM Infratech</p>
            <h1 className="max-w-3xl text-5xl font-black leading-[1.05] tracking-tight sm:text-7xl">Built with care.<br /><span className="text-[#e4bc73]">Made to last.</span></h1>
            <p className="mt-7 max-w-xl text-base leading-7 text-stone-200 sm:text-lg">Plywood and flush doors shaped by a clear process, careful material handling and attention to the finished product.</p>
            <div className="mt-10 flex flex-wrap gap-3">
              <a href="#products" className="inline-flex items-center gap-2 rounded-full bg-[#e2b974] px-6 py-3 text-sm font-black text-[#1f2d26] transition hover:bg-[#f0cf97]">Explore products <ArrowRight className="size-4" /></a>
              <a href="#process" className="inline-flex items-center gap-2 rounded-full border border-white/50 px-6 py-3 text-sm font-bold text-white transition hover:bg-white/10">How we work</a>
            </div>
          </div>
        </section>

        <section id="products" className="mx-auto max-w-7xl px-5 py-20 sm:px-8">
          <div className="mb-9 flex flex-wrap items-end justify-between gap-4">
            <div><p className="text-xs font-black uppercase tracking-[0.2em] text-[#9c6f35]">Our range</p><h2 className="mt-2 text-3xl font-black tracking-tight sm:text-4xl">Materials for every build</h2></div>
            <p className="max-w-md text-sm leading-6 text-stone-600">Choose the product, grade and size that fit the application.</p>
          </div>
          <div className="grid gap-4 md:grid-cols-3">
            {products.map(({ name, detail, icon: Icon }) => <article key={name} className="rounded-2xl border border-[#d9d4c8] bg-white p-7 shadow-sm">
              <span className="mb-8 grid size-12 place-items-center rounded-xl bg-[#e8eee8] text-[#245548]"><Icon className="size-6" /></span>
              <h3 className="text-xl font-black">{name}</h3><p className="mt-2 text-sm leading-6 text-stone-600">{detail}</p>
            </article>)}
          </div>
        </section>

        <section id="process" className="bg-[#173d33] px-5 py-16 text-white sm:px-8">
          <div className="mx-auto grid max-w-7xl gap-10 lg:grid-cols-2 lg:items-center">
            <div><p className="text-xs font-black uppercase tracking-[0.2em] text-[#e2b974]">From material to delivery</p><h2 className="mt-3 max-w-xl text-3xl font-black tracking-tight sm:text-4xl">A connected production journey</h2></div>
            <div className="grid gap-4 sm:grid-cols-3">
              {[['01', 'Material'], ['02', 'Production'], ['03', 'Supply']].map(([number, label]) => <div key={number} className="border-l border-white/30 pl-4"><span className="text-sm font-bold text-[#e2b974]">{number}</span><p className="mt-2 text-lg font-bold">{label}</p></div>)}
            </div>
          </div>
        </section>
      </main>
      <footer className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-5 py-8 text-sm text-stone-600 sm:px-8">
        <span>© {new Date().getFullYear()} SSM Infratech</span>
        <span className="flex items-center gap-2"><Truck className="size-4" /> Plywood and door manufacturing</span>
      </footer>
    </div>
  );
}
