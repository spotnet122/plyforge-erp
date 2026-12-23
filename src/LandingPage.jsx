import React, { useState } from 'react';
import {
  ArrowRight,
  Award,
  CheckCircle2,
  ClipboardCheck,
  Factory,
  Layers3,
  Lock,
  PhoneCall,
  Ruler,
  Send,
  ShieldCheck,
  Truck,
} from 'lucide-react';
import { sendPublicInquiry } from './utils/handover.js';
import { apiClient } from './services/apiClient';

const PRODUCT_CATALOG = [
  {
    name: 'Marine Plywood (BWP)',
    standard: 'IS:710 Grade',
    sizes: '8x4, 7x4 ft',
    thickness: '6mm, 9mm, 12mm, 16mm, 19mm, 25mm',
    core: 'Selected Hardwood / Eucalyptus + Gurjan Face',
    resin: 'Phenol Formaldehyde (PF) BWP',
    use: 'Kitchens, bathrooms, coastal & exterior woodwork',
  },
  {
    name: 'Commercial Plywood (MR)',
    standard: 'IS:303 Grade',
    sizes: '8x4, 7x4, 6x4 ft',
    thickness: '4mm, 6mm, 9mm, 12mm, 15mm, 19mm',
    core: 'Poplar / Hardwood Core + Smooth Face Veneer',
    resin: 'Urea Formaldehyde (UF) MR',
    use: 'Wardrobes, partitions, office & modular furniture',
  },
  {
    name: 'Blockboard & Shuttering Ply',
    standard: 'IS:1659 / IS:4990',
    sizes: '8x4 ft',
    thickness: '12mm, 19mm, 25mm',
    core: 'Seasoned Pine Battens / High-Density Film Face',
    resin: 'PF / Melamine Fortified',
    use: 'Long-span shutters, slabs, heavy-duty construction',
  },
  {
    name: 'Flush Doors',
    standard: 'IS:2202 Grade',
    sizes: '78x30, 81x33, 84x36 in',
    thickness: '30mm, 32mm, 35mm',
    core: 'Solid Pine Frame + Tubular / Batten Core',
    resin: 'BWP / BWR Cross-Bonded',
    use: 'Residential, commercial & institutional doorways',
  },
];

const QUALITY_STEPS = [
  {
    num: '01',
    title: 'Timber & Veneer Grading',
    desc: 'Moisture-checked eucalyptus logs, calibrated core veneers, and defect-free face sheets.',
  },
  {
    num: '02',
    title: 'Resin & Hot-Press Bonding',
    desc: 'Controlled PF/UF glue spread and multi-daylight hot press temperature & pressure cycles.',
  },
  {
    num: '03',
    title: 'Sanding & Dimension Calibration',
    desc: 'Uniform thickness calibration, square edge trimming, and smooth finish across every batch.',
  },
  {
    num: '04',
    title: 'Batch QC & Scheduled Dispatch',
    desc: 'Sheet-by-sheet grading before loading with vehicle tracking and delivery confirmation.',
  },
];

export default function LandingPage() {
  const [form, setForm] = useState({
    name: '',
    phone: '',
    city: '',
    product: PRODUCT_CATALOG[0].name,
    size: '8x4 · 19mm',
    qty: '100',
    note: '',
  });
  const [submitted, setSubmitted] = useState(null);
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const selectProductForQuote = (productName) => {
    setForm((prev) => ({ ...prev, product: productName }));
    document.getElementById('inquiry')?.scrollIntoView({ behavior: 'smooth' });
  };

  const handleInquiry = async (event) => {
    event.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setSubmitted(null);
    setFormError('');
    try {
      const saved = await sendPublicInquiry(apiClient, form);
      setSubmitted(saved);
      setFormError('');
      setForm({
        name: '',
        phone: '',
        city: '',
        product: PRODUCT_CATALOG[0].name,
        size: '8x4 · 19mm',
        qty: '100',
        note: '',
      });
    } catch (err) {
      setFormError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#f4f1ea] text-[#1a2923] antialiased">
      {/* Sticky Header */}
      <header className="sticky top-0 z-40 border-b border-[#d9d4c8]/80 bg-[#f4f1ea]/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-5 py-3.5 sm:px-8">
          <a href="./" className="flex items-center gap-3" aria-label="SSM Infratech home">
            <img
              src={`${import.meta.env.BASE_URL}ssm-logo.png`}
              alt="SSM Infratech logo"
              className="size-10 shrink-0 rounded-xl shadow-sm"
            />
            <div>
              <span className="block text-base font-black tracking-tight leading-none">SSM Infratech</span>
              <span className="block text-[11px] font-semibold text-stone-600 mt-0.5">Plywood, Blockboard &amp; Flush Doors</span>
            </div>
          </a>

          <nav className="flex items-center gap-2 sm:gap-5 text-xs sm:text-sm font-bold">
            <a href="#products" className="hidden text-stone-700 hover:text-[#183f35] md:inline">Products</a>
            <a href="#specs" className="hidden text-stone-700 hover:text-[#183f35] md:inline">Specifications</a>
            <a href="#process" className="hidden text-stone-700 hover:text-[#183f35] lg:inline">Quality Process</a>
            <a href="#inquiry" className="hidden rounded-full bg-[#e2b974] px-4 py-2 text-[#183f35] font-black hover:bg-[#ecc788] sm:inline-flex items-center gap-1.5">
              Request Quote
            </a>
            <a
              href="?app=1"
              className="inline-flex items-center gap-1.5 rounded-full border border-[#183f35] bg-[#183f35] px-4 py-2 text-white transition hover:bg-[#10251f]"
            >
              <Lock className="size-3.5" /> Staff Login
            </a>
          </nav>
        </div>
      </header>

      <main>
        {/* Hero */}
        <section className="relative isolate overflow-hidden bg-[#132923] text-white">
          <img
            src={`${import.meta.env.BASE_URL}factory-hero.webp`}
            alt="SSM Infratech plywood and flush door manufacturing line"
            className="absolute inset-0 h-full w-full object-cover object-center opacity-55"
            fetchPriority="high"
          />
          <div className="absolute inset-0 bg-gradient-to-r from-[#0e211c]/95 via-[#0e211c]/80 to-[#0e211c]/35" />

          <div className="relative mx-auto max-w-7xl px-5 py-16 sm:px-8 sm:py-24 lg:py-28">
            <div className="max-w-3xl space-y-6">
              <span className="inline-flex items-center gap-2 rounded-full border border-[#e2b974]/40 bg-[#183f35]/80 px-3.5 py-1 text-xs font-extrabold uppercase tracking-wider text-[#f3d494]">
                <ShieldCheck className="size-4" /> Industrial Plywood &amp; Door Manufacturing
              </span>
              <h1 className="text-4xl font-black leading-[1.06] tracking-tight sm:text-6xl">
                Engineered plywood &amp; flush doors, <span className="text-[#e4bc73]">built for scale.</span>
              </h1>
              <p className="max-w-2xl text-base leading-relaxed text-stone-200 sm:text-lg">
                Supplying dealers, builders, and furniture OEMs with IS-grade Marine, Commercial, Shuttering plywood, Blockboards, and calibrated Flush Doors.
              </p>
              <div className="flex flex-wrap gap-3 pt-2">
                <a
                  href="#inquiry"
                  className="inline-flex items-center gap-2 rounded-full bg-[#e2b974] px-6 py-3 text-sm font-black text-[#172e28] shadow-lg transition hover:bg-[#f0cf97]"
                >
                  Request Bulk Quote <ArrowRight className="size-4" />
                </a>
                <a
                  href="#specs"
                  className="inline-flex items-center gap-2 rounded-full border border-white/40 px-6 py-3 text-sm font-bold text-white transition hover:bg-white/10"
                >
                  View Technical Specs
                </a>
              </div>
            </div>

            {/* Industry Standards Strip */}
            <div className="mt-12 grid gap-3 sm:grid-cols-2 lg:grid-cols-4 border-t border-white/15 pt-8">
              {[
                { icon: Award, title: 'IS:710 & IS:303', sub: 'BWP Marine & MR Commercial' },
                { icon: Ruler, title: 'Calibrated Thickness', sub: '4mm to 35mm precision press' },
                { icon: ClipboardCheck, title: '4-Stage QC', sub: 'Batch grading before dispatch' },
                { icon: Truck, title: 'Direct Factory Supply', sub: 'Tracked pan-region dispatch' },
              ].map(({ icon: Icon, title, sub }) => (
                <div key={title} className="flex items-start gap-3 rounded-2xl bg-white/8 p-4 backdrop-blur-xs border border-white/10">
                  <Icon className="size-5 shrink-0 text-[#e4bc73] mt-0.5" />
                  <div>
                    <p className="text-sm font-black text-white">{title}</p>
                    <p className="text-xs text-stone-300 mt-0.5">{sub}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Product Portfolio */}
        <section id="products" className="mx-auto max-w-7xl px-5 py-16 sm:px-8 sm:py-20">
          <div className="mb-10 flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-xs font-black uppercase tracking-[0.2em] text-[#9c6f35]">Product Range</p>
              <h2 className="mt-2 text-3xl font-black tracking-tight sm:text-4xl">Built for every structural &amp; interior job</h2>
            </div>
            <p className="max-w-md text-sm leading-6 text-stone-600">
              Select a category below to request dealer or project-specific quotations directly from our sales desk.
            </p>
          </div>

          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {PRODUCT_CATALOG.map((item) => (
              <article
                key={item.name}
                className="flex flex-col justify-between rounded-2xl border border-[#d9d4c8] bg-white p-6 shadow-xs transition hover:-translate-y-0.5 hover:shadow-md"
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="grid size-10 place-items-center rounded-xl bg-[#e8eee8] text-[#183f35]">
                      <Layers3 className="size-5" />
                    </span>
                    <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-black text-amber-900">
                      {item.standard}
                    </span>
                  </div>
                  <h3 className="text-lg font-black text-stone-900">{item.name}</h3>
                  <p className="text-xs leading-5 text-stone-600">{item.use}</p>
                  <dl className="space-y-1.5 border-t border-stone-100 pt-3 text-xs">
                    <div>
                      <dt className="font-bold text-stone-500">Standard Sizes</dt>
                      <dd className="font-semibold text-stone-800">{item.sizes}</dd>
                    </div>
                    <div>
                      <dt className="font-bold text-stone-500">Thickness</dt>
                      <dd className="font-semibold text-stone-800">{item.thickness}</dd>
                    </div>
                  </dl>
                </div>
                <button
                  type="button"
                  onClick={() => selectProductForQuote(item.name)}
                  className="mt-5 inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#183f35] px-4 py-2 text-xs font-black text-[#183f35] transition hover:bg-[#183f35] hover:text-white cursor-pointer"
                >
                  Request Quote <ArrowRight className="size-3.5" />
                </button>
              </article>
            ))}
          </div>
        </section>

        {/* Technical Specifications Matrix */}
        <section id="specs" className="border-y border-[#d9d4c8] bg-white px-5 py-16 sm:px-8">
          <div className="mx-auto max-w-7xl space-y-6">
            <div>
              <p className="text-xs font-black uppercase tracking-[0.2em] text-[#9c6f35]">Technical Specifications</p>
              <h2 className="mt-2 text-2xl font-black tracking-tight sm:text-3xl">Grade, Core &amp; Resin Matrix</h2>
            </div>
            <div className="overflow-x-auto rounded-2xl border border-stone-200">
              <table className="w-full min-w-[720px] text-left text-xs sm:text-sm">
                <thead className="bg-[#183f35] text-white">
                  <tr>
                    <th className="px-4 py-3 font-bold">Product Line</th>
                    <th className="px-4 py-3 font-bold">Standard</th>
                    <th className="px-4 py-3 font-bold">Core &amp; Face</th>
                    <th className="px-4 py-3 font-bold">Resin / Bonding</th>
                    <th className="px-4 py-3 font-bold">Available Sizes</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-200 bg-white">
                  {PRODUCT_CATALOG.map((row) => (
                    <tr key={row.name} className="hover:bg-[#faf8f4]">
                      <td className="px-4 py-3 font-black text-stone-900">{row.name}</td>
                      <td className="px-4 py-3 font-semibold text-[#183f35]">{row.standard}</td>
                      <td className="px-4 py-3 text-stone-700">{row.core}</td>
                      <td className="px-4 py-3 text-stone-700">{row.resin}</td>
                      <td className="px-4 py-3 font-mono text-xs text-stone-800">{row.sizes}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>

        {/* Manufacturing & Quality Process */}
        <section id="process" className="bg-[#173d33] px-5 py-16 text-white sm:px-8">
          <div className="mx-auto max-w-7xl space-y-8">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <p className="text-xs font-black uppercase tracking-[0.2em] text-[#e2b974]">Manufacturing Discipline</p>
                <h2 className="mt-2 text-3xl font-black tracking-tight sm:text-4xl">Consistent quality across every press cycle</h2>
              </div>
              <span className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3.5 py-1.5 text-xs font-bold text-[#e2b974]">
                <Factory className="size-4" /> In-House &amp; Job-Work Quality Control
              </span>
            </div>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {QUALITY_STEPS.map((s) => (
                <div key={s.num} className="rounded-2xl border border-white/15 bg-white/5 p-5">
                  <span className="font-mono text-sm font-black text-[#e2b974]">{s.num}</span>
                  <h3 className="mt-2 text-base font-black">{s.title}</h3>
                  <p className="mt-2 text-xs leading-relaxed text-stone-200">{s.desc}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Direct Inquiry Form */}
        <section id="inquiry" className="mx-auto max-w-7xl px-5 py-16 sm:px-8 sm:py-20">
          <div className="grid gap-8 rounded-3xl border border-[#d9d4c8] bg-white p-6 shadow-sm sm:p-10 lg:grid-cols-[0.92fr_1.08fr]">
            <div className="space-y-4">
              <span className="inline-flex items-center gap-2 rounded-full bg-[#e8eee8] px-3 py-1 text-xs font-black uppercase tracking-wider text-[#183f35]">
                <PhoneCall className="size-3.5" /> Bulk &amp; Dealer Sales Desk
              </span>
              <h2 className="text-3xl font-black tracking-tight">Request a factory quotation</h2>
              <p className="text-sm leading-6 text-stone-600">
                Share your product, grade, size, and sheet count. Your inquiry is logged directly with SSM Infratech’s sales team for rate confirmation and dispatch planning.
              </p>
              <ul className="space-y-2 pt-1 text-xs font-semibold text-stone-700">
                <li className="flex items-center gap-2"><CheckCircle2 className="size-4 text-[#183f35]" /> GST &amp; Non-GST supply documentation</li>
                <li className="flex items-center gap-2"><CheckCircle2 className="size-4 text-[#183f35]" /> Custom thickness &amp; door sizes for project orders</li>
                <li className="flex items-center gap-2"><CheckCircle2 className="size-4 text-[#183f35]" /> Direct mill-to-site dispatch coordination</li>
              </ul>

              {submitted && (
                <div role="status" className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
                  <p className="flex items-center gap-2 font-black"><CheckCircle2 className="size-4" /> Inquiry {submitted.number} received</p>
                  <p className="mt-1 text-xs">
                    Our sales team will reach out on <strong>{submitted.phone}</strong> regarding {submitted.qty || 'requested'} sheets of {submitted.product}.
                  </p>
                </div>
              )}
              {formError && (
                <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm font-semibold text-rose-800">
                  {formError}
                </p>
              )}
            </div>

            <form onSubmit={handleInquiry} className="grid gap-3.5 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-bold text-stone-700">Name / Firm *</label>
                <input aria-label="Name / Firm *" required className="w-full rounded-xl border border-stone-300 px-3 py-2.5 text-sm focus:border-[#183f35] focus:outline-none" placeholder="e.g. Rajesh Timber Traders" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-stone-700">10-Digit Mobile *</label>
                <input aria-label="Mobile number" type="tel" required inputMode="numeric" maxLength={10} pattern="[6-9][0-9]{9}" title="Enter a valid 10-digit Indian mobile number starting with 6, 7, 8 or 9" className="w-full rounded-xl border border-stone-300 px-3 py-2.5 text-sm focus:border-[#183f35] focus:outline-none" placeholder="9876543210" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value.replace(/\D/g, '').slice(0, 10) })} />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-stone-700">Product Category</label>
                <select aria-label="Product Category" className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2.5 text-sm focus:border-[#183f35] focus:outline-none" value={form.product} onChange={(e) => setForm({ ...form, product: e.target.value })}>
                  {PRODUCT_CATALOG.map((p) => (
                    <option key={p.name} value={p.name}>{p.name} ({p.standard})</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-stone-700">Size &amp; Thickness</label>
                <input aria-label="Size &amp; Thickness" className="w-full rounded-xl border border-stone-300 px-3 py-2.5 text-sm focus:border-[#183f35] focus:outline-none" placeholder="e.g. 8x4 · 19mm" value={form.size} onChange={(e) => setForm({ ...form, size: e.target.value })} />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-stone-700">Approx. Quantity (Sheets / Doors)</label>
                <input aria-label="Approx. Quantity (Sheets / Doors)" type="number" min="1" className="w-full rounded-xl border border-stone-300 px-3 py-2.5 text-sm focus:border-[#183f35] focus:outline-none" value={form.qty} onChange={(e) => setForm({ ...form, qty: e.target.value })} />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-stone-700">City / Delivery Site</label>
                <input aria-label="City / Delivery Site" className="w-full rounded-xl border border-stone-300 px-3 py-2.5 text-sm focus:border-[#183f35] focus:outline-none" placeholder="e.g. Jaipur" value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-bold text-stone-700">Project / Delivery Notes</label>
                <input aria-label="Project / Delivery Notes" className="w-full rounded-xl border border-stone-300 px-3 py-2.5 text-sm focus:border-[#183f35] focus:outline-none" placeholder="Timeline, custom size, or dealership inquiry" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
              </div>
              <div className="sm:col-span-2 pt-1">
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex items-center gap-2 rounded-full bg-[#183f35] px-7 py-3 text-sm font-black text-white shadow-sm transition hover:bg-[#10251f] cursor-pointer disabled:opacity-60"
                >
                  <Send className="size-4" /> {submitting ? 'Submitting...' : 'Submit Inquiry'}
                </button>
              </div>
            </form>
          </div>
        </section>
      </main>

      <footer className="border-t border-[#d9d4c8] bg-white px-5 py-8 text-xs text-stone-600 sm:px-8">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <img
              src={`${import.meta.env.BASE_URL}ssm-logo.png`}
              alt="SSM Infratech logo"
              className="size-8 shrink-0 rounded-lg"
            />
            <span>© {new Date().getFullYear()} SSM Infratech. All rights reserved.</span>
          </div>
          <div className="flex flex-wrap items-center gap-4 font-semibold">
            <a href="#products" className="hover:text-[#183f35]">Products</a>
            <a href="#specs" className="hover:text-[#183f35]">Specifications</a>
            <a href="#inquiry" className="hover:text-[#183f35]">Bulk Inquiry</a>
            <a href="?app=1" className="text-[#183f35] hover:underline">Staff Portal →</a>
          </div>
        </div>
      </footer>
    </div>
  );
}
