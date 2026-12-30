import React, { useState } from 'react';
import {
  ArrowRight,
  Award,
  CheckCircle2,
  ChevronDown,
  ClipboardCheck,
  Droplets,
  Factory,
  Flame,
  Hammer,
  Layers3,
  Lock,
  PackageCheck,
  PhoneCall,
  Ruler,
  Send,
  ShieldCheck,
  Sparkles,
  Truck,
} from 'lucide-react';
import { sendPublicInquiry } from './utils/handover.js';
import { apiClient } from './services/apiClient';

const BASE = import.meta.env.BASE_URL;

const PRODUCT_CATALOG = [
  {
    id: 'marine',
    category: 'Plywood',
    name: 'Marine Plywood (BWP)',
    standard: 'IS:710 Grade',
    tagline: 'Boiling-water-proof strength built for wet & coastal interiors',
    image: `${BASE}prod-marine.jpg`,
    alt: 'Neatly stacked Marine Plywood sheets showing hardwood core layers and rich Gurjan face veneer',
    accent: 'from-emerald-700 to-teal-900',
    badgeCls: 'bg-emerald-100 text-emerald-900 border-emerald-200',
    tagCls: 'bg-emerald-50 text-emerald-800',
    sizes: '8×4, 7×4 ft',
    thickness: '6, 9, 12, 16, 19, 25 mm',
    core: 'Selected Hardwood / Eucalyptus + Gurjan Face',
    resin: 'Phenol Formaldehyde (PF) BWP',
    resistance: 'Boiling Waterproof',
    use: 'Modular kitchens, vanity units, coastal homes, bathrooms & exterior joinery.',
    highlights: ['Multi-daylight hot pressed', 'Zero core gap calibration', 'Borer & termite treated'],
    tags: ['Kitchens', 'Bathrooms', 'Coastal', 'Exterior'],
  },
  {
    id: 'commercial',
    category: 'Plywood',
    name: 'Commercial Plywood (MR)',
    standard: 'IS:303 Grade',
    tagline: 'Smooth, flat, dimensionally stable boards for fine furniture',
    image: `${BASE}prod-commercial.jpg`,
    alt: 'Calibrated stacks of golden-honey Commercial Plywood sheets in a bright modern showroom',
    accent: 'from-amber-600 to-orange-800',
    badgeCls: 'bg-amber-100 text-amber-950 border-amber-200',
    tagCls: 'bg-amber-50 text-amber-900',
    sizes: '8×4, 7×4, 6×4 ft',
    thickness: '4, 6, 9, 12, 15, 19 mm',
    core: 'Poplar / Hardwood Core + Smooth Face Veneer',
    resin: 'Urea Formaldehyde (UF) MR',
    resistance: 'Moisture Resistant',
    use: 'Wardrobes, office workstations, partitions, TV units & modular OEM furniture.',
    highlights: ['Uniform sanding both sides', 'Ideal for laminate & veneer', 'High screw-holding grip'],
    tags: ['Wardrobes', 'Offices', 'Partitions', 'OEM'],
  },
  {
    id: 'blockboard',
    category: 'Blockboard & Shuttering',
    name: 'Blockboard & Shuttering Ply',
    standard: 'IS:1659 / IS:4990',
    tagline: 'Warp-free pine battens & mirror-smooth film-faced slab panels',
    image: `${BASE}prod-blockboard.jpg`,
    alt: 'Glossy dark phenolic film-faced shuttering plywood beside pine batten core blockboard cross-section',
    accent: 'from-orange-700 to-amber-900',
    badgeCls: 'bg-orange-100 text-orange-950 border-orange-200',
    tagCls: 'bg-orange-50 text-orange-900',
    sizes: '8×4 ft',
    thickness: '12, 19, 25 mm',
    core: 'Seasoned Pine Battens / High-Density Film Face',
    resin: 'PF / Melamine Fortified',
    resistance: 'Heavy-Duty Structural',
    use: 'Long-span shutters, bookshelves, heavy beds, concrete slabs & formwork.',
    highlights: ['Tightly packed seasoned battens', 'Smooth phenolic shuttering face', 'Built for repeat site pours'],
    tags: ['Shuttering', 'Slabs', 'Long Shutters', 'Beds'],
  },
  {
    id: 'doors',
    category: 'Flush Doors',
    name: 'Flush Doors',
    standard: 'IS:2202 Grade',
    tagline: 'Solid-frame calibrated doors ready for laminate, veneer or paint',
    image: `${BASE}prod-doors.jpg`,
    alt: 'Luxury walnut and warm teak veneer flush doors in a contemporary residential corridor',
    accent: 'from-stone-700 to-emerald-950',
    badgeCls: 'bg-teal-100 text-teal-950 border-teal-200',
    tagCls: 'bg-teal-50 text-teal-900',
    sizes: '78×30, 81×33, 84×36 in',
    thickness: '30, 32, 35 mm',
    core: 'Solid Pine Frame + Tubular / Batten Core',
    resin: 'BWP / BWR Cross-Bonded',
    resistance: 'Twist & Warp Resistant',
    use: 'Apartments, villas, hotels, offices, hospitals & institutional doorways.',
    highlights: ['Cross-bonded lock blocks', 'Square-trimmed precision edges', 'Custom project sizes available'],
    tags: ['Residential', 'Hotels', 'Offices', 'Custom'],
  },
];

const CATEGORIES = ['All', 'Plywood', 'Blockboard & Shuttering', 'Flush Doors'];

const SIZE_REFERENCE = [
  { label: '8 × 4 ft', area: '32 Sq.Ft', use: 'Full standard sheet (ply & blockboard)' },
  { label: '7 × 4 ft', area: '28 Sq.Ft', use: 'Tall wardrobes & kitchen panels' },
  { label: '6 × 4 ft', area: '24 Sq.Ft', use: 'Compact shutters & modular furniture' },
  { label: '7 × 3 ft', area: '21 Sq.Ft', use: 'Standard residential door size (84×36 in)' },
  { label: '81 × 33 in', area: '18.56 Sq.Ft', use: 'Bedroom & office flush doors' },
  { label: '78 × 30 in', area: '16.25 Sq.Ft', use: 'Bathroom & utility doorways' },
];

const QUALITY_STEPS = [
  {
    num: '01',
    title: 'Timber & Veneer Grading',
    desc: 'Moisture-checked eucalyptus logs, calibrated core veneers, and defect-free face sheets screened before layup.',
    color: 'border-emerald-400/50 bg-emerald-500/12 text-emerald-200',
    numCls: 'text-emerald-300',
  },
  {
    num: '02',
    title: 'Resin & Hot-Press Bonding',
    desc: 'Controlled PF/UF glue spread with regulated temperature and pressure cycles for uniform layer bonding.',
    color: 'border-amber-400/50 bg-amber-500/12 text-amber-200',
    numCls: 'text-amber-300',
  },
  {
    num: '03',
    title: 'Sanding & Calibration',
    desc: 'Uniform thickness calibration, square edge trimming, and smooth finish across every plywood sheet & door.',
    color: 'border-orange-400/50 bg-orange-500/12 text-orange-200',
    numCls: 'text-orange-300',
  },
  {
    num: '04',
    title: 'Batch QC & Dispatch',
    desc: 'Sheet-by-sheet grading before truck loading with dispatch tracking, vehicle details, and delivery confirmation.',
    color: 'border-teal-400/50 bg-teal-500/12 text-teal-200',
    numCls: 'text-teal-300',
  },
];

const WHY_CHOOSE = [
  {
    icon: ShieldCheck,
    title: 'IS-Grade Manufacturing',
    desc: 'Clear product grading across IS:710, IS:303, IS:1659, IS:4990 & IS:2202 so buyers always know what they receive.',
    iconBg: 'bg-emerald-100 text-emerald-800',
    ring: 'hover:border-emerald-400',
  },
  {
    icon: Ruler,
    title: 'Calibrated Edges & Thickness',
    desc: 'Flat, smooth sheets that save carpenters time on laminate pressing, CNC routing, and modular assembly.',
    iconBg: 'bg-amber-100 text-amber-800',
    ring: 'hover:border-amber-400',
  },
  {
    icon: PackageCheck,
    title: 'Flexible Dealer & Project Supply',
    desc: 'Support for mixed thickness loads, bulk dealer replenishments, and custom flush-door project dimensions.',
    iconBg: 'bg-orange-100 text-orange-800',
    ring: 'hover:border-orange-400',
  },
  {
    icon: Truck,
    title: 'Tracked Factory Dispatch',
    desc: 'Every load leaves with proper GST or non-GST paperwork, vehicle/LR details, and delivery confirmation.',
    iconBg: 'bg-teal-100 text-teal-800',
    ring: 'hover:border-teal-400',
  },
];

const FAQS = [
  {
    q: 'What is the difference between BWP Marine (IS:710) and Commercial MR (IS:303)?',
    a: 'BWP Marine uses Phenol Formaldehyde (PF) resin built to resist boiling water and heavy humidity — ideal for kitchens and bathrooms. Commercial MR uses Urea Formaldehyde (UF) resin engineered for dry interior furniture like wardrobes, partitions, and office desks.',
  },
  {
    q: 'Can we order mixed thicknesses and sizes in a single truckload?',
    a: 'Yes. Dealers and project buyers can combine multiple grades, thicknesses (4mm to 35mm), sheet sizes, and flush doors in a single inquiry for consolidated factory dispatch.',
  },
  {
    q: 'Do you manufacture custom flush door sizes for builders and institutions?',
    a: 'Yes. Alongside standard 78×30, 81×33, and 84×36 inch doors in 30/32/35mm thickness, custom dimensions can be quoted for bulk project orders. Mention your door schedule in the inquiry notes.',
  },
  {
    q: 'How do I get current dealer rates and availability?',
    a: 'Submit the bulk inquiry form below with your product category, thickness, approximate quantity, and city. Our sales team reviews your requirement and replies directly with a formal quotation.',
  },
  {
    q: 'Is GST billing and E-Way documentation provided?',
    a: 'Yes. Full GST Tax Invoices with HSN 4412 breakdown, LR/vehicle details, and delivery confirmation are issued for registered dealers and project orders.',
  },
  {
    q: 'How fast do I receive a response after submitting an inquiry?',
    a: 'Every submitted inquiry gets an instant reference number (like INQ-101) and appears straight in the SSM Infratech sales desk inbox for quick follow-up.',
  },
];

export default function LandingPage() {
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [openFaq, setOpenFaq] = useState(0);
  const [form, setForm] = useState({
    name: '',
    phone: '',
    city: '',
    product: PRODUCT_CATALOG[0].name,
    size: '8×4 · 19mm',
    qty: '100',
    note: '',
  });
  const [submitted, setSubmitted] = useState(null);
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const visibleProducts =
    selectedCategory === 'All' ? PRODUCT_CATALOG : PRODUCT_CATALOG.filter((p) => p.category === selectedCategory);

  const selectProductForQuote = (productName, sizeHint) => {
    setForm((prev) => ({
      ...prev,
      product: productName,
      ...(sizeHint ? { size: sizeHint } : {}),
    }));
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
      setForm({
        name: '',
        phone: '',
        city: '',
        product: PRODUCT_CATALOG[0].name,
        size: '8×4 · 19mm',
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
    <div className="min-h-screen bg-[#faf6ee] text-[#172822] antialiased pb-16 sm:pb-0">
      {/* Top Announcement Ribbon */}
      <div className="bg-gradient-to-r from-[#0d261f] via-[#184438] to-[#0f362c] px-4 py-1.5 text-center text-[11px] font-semibold text-[#f5d999]">
        <span className="inline-flex flex-wrap items-center justify-center gap-x-3 gap-y-0.5">
          <span className="inline-flex items-center gap-1"><Sparkles className="size-3" /> Direct Mill Supply for Dealers, Builders &amp; OEMs</span>
          <span className="hidden sm:inline text-white/30">•</span>
          <span>IS:710 · IS:303 · IS:1659 · IS:4990 · IS:2202</span>
        </span>
      </div>

      {/* Sticky Header */}
      <header className="sticky top-0 z-40 border-b border-[#dfd7c6]/90 bg-[#faf6ee]/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3 sm:px-8">
          <a href="./" className="flex items-center gap-3 min-w-0" aria-label="SSM Infratech home">
            <img
              src={`${BASE}ssm-logo.png`}
              alt="SSM Infratech logo"
              className="size-10 shrink-0 rounded-xl shadow-md ring-1 ring-[#183f35]/15"
            />
            <div className="min-w-0">
              <span className="block text-base font-black tracking-tight text-[#123128] leading-none truncate">SSM Infratech</span>
              <span className="block text-[11px] font-semibold text-[#8c5a20] mt-0.5 truncate">Plywood, Blockboard &amp; Flush Doors</span>
            </div>
          </a>

          <nav className="flex items-center gap-2 sm:gap-4 text-xs sm:text-sm font-bold shrink-0">
            <a href="#products" className="hidden text-stone-700 hover:text-[#183f35] md:inline">Products</a>
            <a href="#applications" className="hidden text-stone-700 hover:text-[#183f35] lg:inline">Applications</a>
            <a href="#specs" className="hidden text-stone-700 hover:text-[#183f35] md:inline">Specs</a>
            <a href="#process" className="hidden text-stone-700 hover:text-[#183f35] xl:inline">Quality</a>
            <a href="#faq" className="hidden text-stone-700 hover:text-[#183f35] xl:inline">FAQ</a>
            <a
              href="#inquiry"
              className="hidden rounded-full bg-gradient-to-r from-amber-400 via-[#e8be6c] to-orange-400 px-4 py-2 text-[#162d26] font-black shadow-xs transition hover:brightness-105 sm:inline-flex items-center gap-1.5"
            >
              Request Quote
            </a>
            <a
              href="?app=1"
              className="inline-flex items-center gap-1.5 rounded-full border border-[#183f35] bg-[#183f35] px-4 py-2 text-white shadow-xs transition hover:bg-[#0f2922]"
            >
              <Lock className="size-3.5" /> Staff Login
            </a>
          </nav>
        </div>
      </header>

      <main>
        {/* Colorful Full-Bleed Architectural Hero */}
        <section className="relative isolate overflow-hidden bg-[#0c221c] text-white">
          <img
            src={`${BASE}factory-hero.webp`}
            alt="SSM Infratech plywood and flush door manufacturing facility"
            className="absolute inset-0 h-full w-full object-cover object-center opacity-50"
            fetchPriority="high"
          />
          <div className="absolute inset-0 bg-gradient-to-r from-[#0a1e18]/95 via-[#103026]/82 to-[#0e261f]/40" />
          <div className="pointer-events-none absolute -top-28 -right-24 size-96 rounded-full bg-amber-400/20 blur-3xl" />
          <div className="pointer-events-none absolute -bottom-24 left-1/3 size-80 rounded-full bg-emerald-400/18 blur-3xl" />

          <div className="relative mx-auto max-w-7xl px-4 py-14 sm:px-8 sm:py-20 lg:py-24">
            <div className="grid items-center gap-10 lg:grid-cols-[1.15fr_0.85fr]">
              <div className="space-y-6">
                <span className="inline-flex items-center gap-2 rounded-full border border-amber-300/50 bg-amber-400/15 px-3.5 py-1.5 text-xs font-extrabold uppercase tracking-wider text-amber-200 backdrop-blur-xs">
                  <ShieldCheck className="size-4 text-amber-300" /> Industrial Plywood &amp; Flush Door Mill
                </span>
                <h1 className="text-4xl font-black leading-[1.06] tracking-tight sm:text-5xl lg:text-6xl">
                  Engineered plywood &amp; flush doors,{' '}
                  <span className="bg-gradient-to-r from-amber-200 via-[#f2ca77] to-orange-300 bg-clip-text text-transparent">
                    built to last generations.
                  </span>
                </h1>
                <p className="max-w-xl text-base leading-relaxed text-stone-200 sm:text-lg">
                  Supplying dealers, builders, architects, and furniture OEMs with IS-grade Marine, Commercial, Shuttering plywood, Blockboards, and precision Flush Doors.
                </p>

                <div className="flex flex-wrap gap-3 pt-1">
                  <a
                    href="#inquiry"
                    className="inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-amber-300 via-[#f0c56d] to-orange-400 px-6 py-3 text-sm font-black text-[#122a23] shadow-lg transition hover:brightness-105"
                  >
                    Request Bulk Quote <ArrowRight className="size-4" />
                  </a>
                  <a
                    href="#products"
                    className="inline-flex items-center gap-2 rounded-full border border-white/35 bg-white/10 px-6 py-3 text-sm font-bold text-white backdrop-blur-xs transition hover:bg-white/20"
                  >
                    Explore Products
                  </a>
                </div>

                {/* Compact Highlight Counters */}
                <div className="grid grid-cols-3 gap-3 border-t border-white/15 pt-6 max-w-lg">
                  <div>
                    <p className="text-2xl font-black text-amber-300 font-mono">4–35mm</p>
                    <p className="text-[11px] font-semibold text-stone-300">Thickness Range</p>
                  </div>
                  <div>
                    <p className="text-2xl font-black text-emerald-300 font-mono">5 IS</p>
                    <p className="text-[11px] font-semibold text-stone-300">Grade Lines</p>
                  </div>
                  <div>
                    <p className="text-2xl font-black text-orange-300 font-mono">4-Step</p>
                    <p className="text-[11px] font-semibold text-stone-300">Batch QC Check</p>
                  </div>
                </div>
              </div>

              {/* Hero Visual Collage (Desktop & Tablet) */}
              <div className="grid grid-cols-2 gap-3.5">
                <button
                  type="button"
                  onClick={() => selectProductForQuote('Marine Plywood (BWP)', '8×4 · 19mm')}
                  className="group relative col-span-2 overflow-hidden rounded-3xl border border-white/20 shadow-2xl text-left cursor-pointer"
                >
                  <img
                    src={`${BASE}prod-marine.jpg`}
                    alt="Marine Plywood BWP stack"
                    className="h-44 sm:h-52 w-full object-cover transition duration-500 group-hover:scale-105"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-[#091c17]/90 via-transparent to-transparent" />
                  <div className="absolute bottom-3 left-4 right-4 flex items-end justify-between gap-2">
                    <div>
                      <span className="inline-block rounded-full bg-emerald-400 px-2.5 py-0.5 text-[10px] font-black text-[#09211b]">IS:710 BWP</span>
                      <p className="mt-1 text-base font-black text-white">Marine Plywood</p>
                    </div>
                    <span className="rounded-full bg-white/15 px-2.5 py-1 text-[11px] font-bold text-amber-200 backdrop-blur-xs">Quote →</span>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => selectProductForQuote('Flush Doors', '81×33 in · 32mm')}
                  className="group relative overflow-hidden rounded-2xl border border-white/20 shadow-xl text-left cursor-pointer"
                >
                  <img
                    src={`${BASE}prod-doors.jpg`}
                    alt="Luxury wooden flush doors"
                    className="h-36 w-full object-cover transition duration-500 group-hover:scale-105"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-[#091c17]/90 via-transparent to-transparent" />
                  <div className="absolute bottom-2.5 left-3 right-3">
                    <span className="inline-block rounded-full bg-teal-300 px-2 py-0.5 text-[9px] font-black text-[#09211b]">IS:2202</span>
                    <p className="mt-0.5 text-sm font-black text-white">Flush Doors</p>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => selectProductForQuote('Blockboard & Shuttering Ply', '8×4 · 19mm')}
                  className="group relative overflow-hidden rounded-2xl border border-white/20 shadow-xl text-left cursor-pointer"
                >
                  <img
                    src={`${BASE}prod-blockboard.jpg`}
                    alt="Blockboard and Shuttering Plywood"
                    className="h-36 w-full object-cover transition duration-500 group-hover:scale-105"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-[#091c17]/90 via-transparent to-transparent" />
                  <div className="absolute bottom-2.5 left-3 right-3">
                    <span className="inline-block rounded-full bg-orange-300 px-2 py-0.5 text-[9px] font-black text-[#261204]">IS:1659 / 4990</span>
                    <p className="mt-0.5 text-sm font-black text-white">Block &amp; Shuttering</p>
                  </div>
                </button>
              </div>
            </div>

            {/* Industry Standards Strip */}
            <div className="mt-10 grid gap-3 sm:grid-cols-2 lg:grid-cols-4 border-t border-white/15 pt-7">
              {[
                { icon: Award, title: 'IS:710 & IS:303', sub: 'BWP Marine & MR Commercial', tint: 'text-amber-300 bg-amber-400/15' },
                { icon: Ruler, title: 'Calibrated Press', sub: 'Uniform 4mm to 35mm thickness', tint: 'text-emerald-300 bg-emerald-400/15' },
                { icon: ClipboardCheck, title: '4-Stage QC', sub: 'Batch grading before every load', tint: 'text-orange-300 bg-orange-400/15' },
                { icon: Truck, title: 'Direct Supply', sub: 'Tracked dispatch & delivery proof', tint: 'text-teal-300 bg-teal-400/15' },
              ].map(({ icon: Icon, title, sub, tint }) => (
                <div key={title} className="flex items-start gap-3 rounded-2xl border border-white/12 bg-white/8 p-4 backdrop-blur-xs">
                  <span className={`grid size-9 shrink-0 place-items-center rounded-xl ${tint}`}>
                    <Icon className="size-5" />
                  </span>
                  <div>
                    <p className="text-sm font-black text-white">{title}</p>
                    <p className="text-xs text-stone-300 mt-0.5">{sub}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Product Portfolio with Photos & Category Filter */}
        <section id="products" className="mx-auto max-w-7xl px-4 py-16 sm:px-8 sm:py-20">
          <div className="mb-8 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
            <div>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 px-3 py-1 text-[11px] font-black uppercase tracking-wider text-amber-900">
                <Layers3 className="size-3.5" /> Product Catalog
              </span>
              <h2 className="mt-2.5 text-3xl font-black tracking-tight text-[#122e26] sm:text-4xl">
                Built for every structural &amp; interior project
              </h2>
              <p className="mt-1.5 max-w-2xl text-sm leading-6 text-stone-600">
                Browse our core manufacturing lines with grade details, sizes, and resin specs. Click any product to pre-fill your bulk quote request.
              </p>
            </div>

            <div className="flex flex-wrap gap-2" role="tablist" aria-label="Filter product categories">
              {CATEGORIES.map((cat) => {
                const active = selectedCategory === cat;
                return (
                  <button
                    key={cat}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setSelectedCategory(cat)}
                    className={`rounded-full px-4 py-2 text-xs font-extrabold transition cursor-pointer ${
                      active
                        ? 'bg-[#183f35] text-amber-200 shadow-sm'
                        : 'border border-[#d8cfbd] bg-white text-stone-700 hover:border-[#183f35]'
                    }`}
                  >
                    {cat}
                  </button>
                );
              })}
            </div>
          </div>

          <div className={`grid gap-6 ${visibleProducts.length === 1 ? 'max-w-2xl' : 'md:grid-cols-2'}`}>
            {visibleProducts.map((item) => (
              <article
                key={item.id}
                className="group flex flex-col overflow-hidden rounded-3xl border border-[#dfd7c6] bg-white shadow-sm transition duration-300 hover:-translate-y-1 hover:shadow-xl"
              >
                <div className="relative overflow-hidden bg-stone-200">
                  <img
                    src={item.image}
                    alt={item.alt}
                    loading="lazy"
                    className="h-56 sm:h-64 w-full object-cover transition duration-500 group-hover:scale-105"
                  />
                  <div className={`absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t ${item.accent} opacity-75`} />
                  <span className={`absolute top-4 left-4 rounded-full border px-3 py-1 text-[11px] font-black shadow-sm ${item.badgeCls}`}>
                    {item.standard}
                  </span>
                  <span className="absolute top-4 right-4 rounded-full bg-black/55 px-2.5 py-1 text-[10px] font-bold text-white backdrop-blur-xs">
                    {item.resistance}
                  </span>
                  <div className="absolute bottom-3 left-5 right-5 text-white">
                    <h3 className="text-xl font-black tracking-tight">{item.name}</h3>
                    <p className="text-xs font-medium text-white/90">{item.tagline}</p>
                  </div>
                </div>

                <div className="flex flex-1 flex-col justify-between gap-4 p-5 sm:p-6">
                  <div className="space-y-4">
                    <p className="text-sm leading-relaxed text-stone-700">{item.use}</p>

                    <div className="grid grid-cols-2 gap-3 rounded-2xl bg-[#f7f3ea] p-3.5 text-xs">
                      <div>
                        <span className="block text-[10px] font-bold uppercase tracking-wide text-stone-500">Standard Sizes</span>
                        <span className="mt-0.5 block font-extrabold text-stone-900">{item.sizes}</span>
                      </div>
                      <div>
                        <span className="block text-[10px] font-bold uppercase tracking-wide text-stone-500">Thickness</span>
                        <span className="mt-0.5 block font-extrabold text-stone-900">{item.thickness}</span>
                      </div>
                      <div>
                        <span className="block text-[10px] font-bold uppercase tracking-wide text-stone-500">Core &amp; Face</span>
                        <span className="mt-0.5 block font-semibold text-stone-800">{item.core}</span>
                      </div>
                      <div>
                        <span className="block text-[10px] font-bold uppercase tracking-wide text-stone-500">Resin / Bond</span>
                        <span className="mt-0.5 block font-semibold text-stone-800">{item.resin}</span>
                      </div>
                    </div>

                    <ul className="space-y-1.5 text-xs font-semibold text-stone-700">
                      {item.highlights.map((h) => (
                        <li key={h} className="flex items-center gap-2">
                          <CheckCircle2 className="size-4 shrink-0 text-emerald-700" /> {h}
                        </li>
                      ))}
                    </ul>

                    <div className="flex flex-wrap gap-1.5">
                      {item.tags.map((tg) => (
                        <span key={tg} className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${item.tagCls}`}>
                          {tg}
                        </span>
                      ))}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => selectProductForQuote(item.name, item.id === 'doors' ? '81×33 in · 32mm' : '8×4 · 19mm')}
                    className={`inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r ${item.accent} px-5 py-3 text-xs sm:text-sm font-black text-white shadow-sm transition hover:brightness-110 cursor-pointer`}
                  >
                    Request Quote for {item.name.split(' (')[0]} <ArrowRight className="size-4" />
                  </button>
                </div>
              </article>
            ))}
          </div>
        </section>

        {/* Applications Visual Band */}
        <section id="applications" className="bg-gradient-to-b from-[#f3ecde] to-[#faf6ee] px-4 py-16 sm:px-8 border-y border-[#e3dac7]">
          <div className="mx-auto max-w-7xl space-y-8">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <p className="text-xs font-black uppercase tracking-[0.2em] text-orange-700">Real-World Applications</p>
                <h2 className="mt-1.5 text-3xl font-black tracking-tight text-[#122e26]">Where our boards perform best</h2>
              </div>
              <p className="max-w-md text-xs sm:text-sm text-stone-600">
                Matching the right resin, core, and thickness to every site condition reduces warping, swelling, and rework.
              </p>
            </div>

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {[
                {
                  icon: Droplets,
                  title: 'Wet Areas & Kitchens',
                  grade: 'Use Marine BWP (IS:710)',
                  desc: 'Engineered for sinks, under-counters, coastal homes, and high-humidity spaces.',
                  cls: 'from-emerald-600 to-teal-700',
                  prod: 'Marine Plywood (BWP)',
                },
                {
                  icon: Layers3,
                  title: 'Furniture & Interiors',
                  grade: 'Use Commercial MR (IS:303)',
                  desc: 'Smooth calibrated faces built for laminates, wardrobes, offices, and partitions.',
                  cls: 'from-amber-500 to-orange-600',
                  prod: 'Commercial Plywood (MR)',
                },
                {
                  icon: Hammer,
                  title: 'Formwork & Long Spans',
                  grade: 'Use Blockboard / Shuttering',
                  desc: 'High-load concrete slabs and tall warp-free cupboard shutters.',
                  cls: 'from-orange-600 to-rose-700',
                  prod: 'Blockboard & Shuttering Ply',
                },
                {
                  icon: Flame,
                  title: 'Main & Interior Doors',
                  grade: 'Use Flush Doors (IS:2202)',
                  desc: 'Strong pine frames with cross-bonded strength for villas, flats & commercial towers.',
                  cls: 'from-teal-700 to-[#183f35]',
                  prod: 'Flush Doors',
                },
              ].map(({ icon: Icon, title, grade, desc, cls, prod }) => (
                <button
                  key={title}
                  type="button"
                  onClick={() => selectProductForQuote(prod)}
                  className={`group flex flex-col justify-between rounded-3xl bg-gradient-to-br ${cls} p-6 text-left text-white shadow-md transition hover:-translate-y-1 hover:shadow-xl cursor-pointer`}
                >
                  <div>
                    <span className="grid size-11 place-items-center rounded-2xl bg-white/20 backdrop-blur-xs">
                      <Icon className="size-5 text-white" />
                    </span>
                    <h3 className="mt-4 text-lg font-black">{title}</h3>
                    <p className="mt-1 text-xs font-extrabold text-amber-200">{grade}</p>
                    <p className="mt-2 text-xs leading-relaxed text-white/90">{desc}</p>
                  </div>
                  <span className="mt-5 inline-flex items-center gap-1 text-xs font-black text-white">
                    Ask Quote <ArrowRight className="size-3.5 transition group-hover:translate-x-1" />
                  </span>
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* Technical Specifications + Quick Sheet Area Reference */}
        <section id="specs" className="bg-white px-4 py-16 sm:px-8 border-b border-[#e3dac7]">
          <div className="mx-auto max-w-7xl space-y-10">
            <div className="space-y-4">
              <div>
                <p className="text-xs font-black uppercase tracking-[0.2em] text-teal-700">Technical Specifications</p>
                <h2 className="mt-1.5 text-2xl font-black tracking-tight text-[#122e26] sm:text-3xl">Grade, Core &amp; Resin Matrix</h2>
              </div>
              <div className="overflow-x-auto rounded-2xl border border-[#dfd7c6] shadow-xs">
                <table className="w-full min-w-[780px] text-left text-xs sm:text-sm">
                  <thead className="bg-gradient-to-r from-[#12332a] via-[#183f35] to-[#1d5446] text-white">
                    <tr>
                      <th className="px-4 py-3.5 font-bold">Product Line</th>
                      <th className="px-4 py-3.5 font-bold">Standard</th>
                      <th className="px-4 py-3.5 font-bold">Core &amp; Face</th>
                      <th className="px-4 py-3.5 font-bold">Resin / Bonding</th>
                      <th className="px-4 py-3.5 font-bold">Thickness</th>
                      <th className="px-4 py-3.5 font-bold">Sizes</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-200 bg-white">
                    {PRODUCT_CATALOG.map((row) => (
                      <tr key={row.id} className="hover:bg-[#faf6ee]">
                        <td className="px-4 py-3.5 font-black text-stone-900">{row.name}</td>
                        <td className="px-4 py-3.5">
                          <span className={`inline-block rounded-full border px-2.5 py-0.5 text-[11px] font-black whitespace-nowrap ${row.badgeCls}`}>
                            {row.standard}
                          </span>
                        </td>
                        <td className="px-4 py-3.5 text-stone-700">{row.core}</td>
                        <td className="px-4 py-3.5 text-stone-700">{row.resin}</td>
                        <td className="px-4 py-3.5 font-mono text-xs text-stone-800 whitespace-nowrap">{row.thickness}</td>
                        <td className="px-4 py-3.5 font-mono text-xs text-stone-800 whitespace-nowrap">{row.sizes}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Standard Sheet Size / Area Quick Reference */}
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-lg font-black text-[#122e26]">Standard Sheet &amp; Door Area Guide (Quick Reference)</h3>
                <span className="rounded-full bg-emerald-50 px-3 py-1 text-[11px] font-bold text-emerald-800 border border-emerald-200">
                  Helps estimate quantities before requesting a quote
                </span>
              </div>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {SIZE_REFERENCE.map((s) => (
                  <div key={s.label} className="flex items-center justify-between gap-3 rounded-2xl border border-[#e3dac7] bg-[#faf6ee] px-4 py-3">
                    <div>
                      <p className="font-mono text-sm font-black text-[#183f35]">{s.label}</p>
                      <p className="text-[11px] text-stone-600">{s.use}</p>
                    </div>
                    <span className="shrink-0 rounded-xl bg-amber-100 px-3 py-1.5 font-mono text-xs font-black text-amber-950">
                      {s.area}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* Manufacturing & Quality Process */}
        <section id="process" className="relative overflow-hidden bg-gradient-to-br from-[#0d2720] via-[#173d33] to-[#113128] px-4 py-16 text-white sm:px-8 sm:py-20">
          <div className="pointer-events-none absolute -left-20 top-10 size-72 rounded-full bg-emerald-400/15 blur-3xl" />
          <div className="pointer-events-none absolute right-0 bottom-0 size-80 rounded-full bg-amber-400/15 blur-3xl" />

          <div className="relative mx-auto max-w-7xl grid gap-10 lg:grid-cols-[0.95fr_1.05fr] lg:items-center">
            <div className="space-y-5">
              <span className="inline-flex items-center gap-2 rounded-full bg-amber-400/18 border border-amber-300/35 px-3.5 py-1 text-xs font-extrabold uppercase tracking-wider text-amber-200">
                <Factory className="size-4" /> Quality Discipline
              </span>
              <h2 className="text-3xl font-black tracking-tight sm:text-4xl">
                Consistent bonding &amp; calibration across every batch
              </h2>
              <p className="text-sm leading-relaxed text-stone-200">
                From raw core selection through hot pressing, trimming, and final grading, every SSM Infratech dispatch follows a strict four-stage inspection checklist before leaving the gate.
              </p>
              <div className="overflow-hidden rounded-3xl border border-white/15 shadow-2xl">
                <img
                  src={`${BASE}factory-hero.webp`}
                  alt="SSM Infratech hot press and veneer inspection process"
                  loading="lazy"
                  className="h-56 w-full object-cover"
                />
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              {QUALITY_STEPS.map((s) => (
                <div key={s.num} className={`rounded-3xl border p-5 backdrop-blur-xs ${s.color}`}>
                  <span className={`font-mono text-2xl font-black ${s.numCls}`}>{s.num}</span>
                  <h3 className="mt-2 text-base font-black text-white">{s.title}</h3>
                  <p className="mt-2 text-xs leading-relaxed text-stone-200">{s.desc}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Why Dealers & Builders Choose Us */}
        <section className="mx-auto max-w-7xl px-4 py-16 sm:px-8">
          <div className="mb-8 text-center max-w-2xl mx-auto">
            <p className="text-xs font-black uppercase tracking-[0.2em] text-emerald-700">Why Partner With Us</p>
            <h2 className="mt-1.5 text-3xl font-black tracking-tight text-[#122e26]">
              Reliable supply built for dealers, contractors &amp; OEMs
            </h2>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {WHY_CHOOSE.map(({ icon: Icon, title, desc, iconBg, ring }) => (
              <div key={title} className={`rounded-3xl border border-[#dfd7c6] bg-white p-6 shadow-xs transition ${ring} hover:shadow-md`}>
                <span className={`grid size-11 place-items-center rounded-2xl ${iconBg}`}>
                  <Icon className="size-5" />
                </span>
                <h3 className="mt-4 text-base font-black text-stone-900">{title}</h3>
                <p className="mt-1.5 text-xs leading-relaxed text-stone-600">{desc}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Interactive FAQ Section */}
        <section id="faq" className="bg-[#f3ecde] px-4 py-14 sm:px-8 border-y border-[#e3dac7]">
          <div className="mx-auto max-w-4xl space-y-6">
            <div className="text-center">
              <p className="text-xs font-black uppercase tracking-[0.2em] text-amber-800">Buyer Guide &amp; FAQ</p>
              <h2 className="mt-1.5 text-2xl font-black tracking-tight text-[#122e26] sm:text-3xl">Common questions before ordering</h2>
            </div>
            <div className="space-y-2.5">
              {FAQS.map((item, idx) => {
                const isOpen = openFaq === idx;
                return (
                  <div key={item.q} className="overflow-hidden rounded-2xl border border-[#ddd3be] bg-white shadow-xs">
                    <button
                      type="button"
                      onClick={() => setOpenFaq(isOpen ? -1 : idx)}
                      aria-expanded={isOpen}
                      className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left text-sm font-extrabold text-[#14332a] cursor-pointer"
                    >
                      <span>{item.q}</span>
                      <ChevronDown className={`size-4 shrink-0 text-amber-700 transition ${isOpen ? 'rotate-180' : ''}`} />
                    </button>
                    {isOpen && (
                      <div className="border-t border-stone-100 bg-[#fcfaf5] px-5 py-3.5 text-xs sm:text-sm leading-relaxed text-stone-700">
                        {item.a}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* Direct Bulk Inquiry Form */}
        <section id="inquiry" className="mx-auto max-w-7xl px-4 py-16 sm:px-8 sm:py-20">
          <div className="overflow-hidden rounded-3xl border border-[#dfd7c6] bg-white shadow-xl grid lg:grid-cols-[0.9fr_1.1fr]">
            <div className="bg-gradient-to-br from-[#0e2a22] via-[#183f35] to-[#1e5344] p-7 sm:p-10 text-white space-y-6 flex flex-col justify-between">
              <div className="space-y-4">
                <span className="inline-flex items-center gap-2 rounded-full bg-amber-300/20 border border-amber-300/40 px-3 py-1 text-xs font-black uppercase tracking-wider text-amber-200">
                  <PhoneCall className="size-3.5" /> Bulk &amp; Dealer Sales Desk
                </span>
                <h2 className="text-3xl font-black tracking-tight leading-tight">
                  Request your factory quotation today
                </h2>
                <p className="text-sm leading-6 text-stone-200">
                  Share your product, thickness, sheet count, and delivery city. Your inquiry goes directly to SSM Infratech’s sales team with an instant tracking reference number.
                </p>
                <ul className="space-y-2.5 pt-2 text-xs font-semibold text-stone-100">
                  <li className="flex items-center gap-2.5"><CheckCircle2 className="size-4 shrink-0 text-amber-300" /> GST &amp; Non-GST supply documentation</li>
                  <li className="flex items-center gap-2.5"><CheckCircle2 className="size-4 shrink-0 text-amber-300" /> Mixed thickness &amp; custom flush-door sizes</li>
                  <li className="flex items-center gap-2.5"><CheckCircle2 className="size-4 shrink-0 text-amber-300" /> Direct mill-to-site dispatch coordination</li>
                  <li className="flex items-center gap-2.5"><CheckCircle2 className="size-4 shrink-0 text-amber-300" /> Private dealer pricing shared only after review</li>
                </ul>
              </div>

              <div className="rounded-2xl border border-white/15 bg-white/8 p-4 text-xs text-stone-200">
                <p className="font-black text-amber-200">Quick Tip for Faster Quotes</p>
                <p className="mt-1 leading-relaxed">
                  Mention exact sheet size (e.g. 8×4 · 19mm or 81×33 in · 32mm), preferred grade (BWP / MR / Blockboard), and delivery city so our team replies accurately on the first call.
                </p>
              </div>
            </div>

            <div className="p-6 sm:p-10 space-y-5">
              {submitted && (
                <div role="status" className="rounded-2xl border border-emerald-300 bg-emerald-50 p-4 text-sm text-emerald-950">
                  <p className="flex items-center gap-2 font-black"><CheckCircle2 className="size-4 text-emerald-700" /> Inquiry {submitted.number} received!</p>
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

              <form onSubmit={handleInquiry} className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-bold text-stone-700">Name / Firm *</label>
                  <input
                    aria-label="Name / Firm *"
                    required
                    className="w-full rounded-xl border border-stone-300 bg-[#fcfaf6] px-3.5 py-2.5 text-sm focus:border-[#183f35] focus:bg-white focus:outline-none"
                    placeholder="e.g. Rajesh Timber Traders"
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold text-stone-700">10-Digit Mobile *</label>
                  <input
                    aria-label="Mobile number"
                    type="tel"
                    required
                    inputMode="numeric"
                    maxLength={10}
                    pattern="[6-9][0-9]{9}"
                    title="Enter a valid 10-digit Indian mobile number starting with 6, 7, 8 or 9"
                    className="w-full rounded-xl border border-stone-300 bg-[#fcfaf6] px-3.5 py-2.5 text-sm focus:border-[#183f35] focus:bg-white focus:outline-none"
                    placeholder="9876543210"
                    value={form.phone}
                    onChange={(e) => setForm({ ...form, phone: e.target.value.replace(/\D/g, '').slice(0, 10) })}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold text-stone-700">Product Category</label>
                  <select
                    aria-label="Product Category"
                    className="w-full rounded-xl border border-stone-300 bg-[#fcfaf6] px-3.5 py-2.5 text-sm focus:border-[#183f35] focus:bg-white focus:outline-none"
                    value={form.product}
                    onChange={(e) => setForm({ ...form, product: e.target.value })}
                  >
                    {PRODUCT_CATALOG.map((p) => (
                      <option key={p.id} value={p.name}>{p.name} ({p.standard})</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold text-stone-700">Size &amp; Thickness</label>
                  <input
                    aria-label="Size &amp; Thickness"
                    className="w-full rounded-xl border border-stone-300 bg-[#fcfaf6] px-3.5 py-2.5 text-sm focus:border-[#183f35] focus:bg-white focus:outline-none"
                    placeholder="e.g. 8×4 · 19mm"
                    value={form.size}
                    onChange={(e) => setForm({ ...form, size: e.target.value })}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold text-stone-700">Approx. Quantity (Sheets / Doors)</label>
                  <input
                    aria-label="Approx. Quantity (Sheets / Doors)"
                    type="number"
                    min="1"
                    className="w-full rounded-xl border border-stone-300 bg-[#fcfaf6] px-3.5 py-2.5 text-sm focus:border-[#183f35] focus:bg-white focus:outline-none"
                    value={form.qty}
                    onChange={(e) => setForm({ ...form, qty: e.target.value })}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold text-stone-700">City / Delivery Site</label>
                  <input
                    aria-label="City / Delivery Site"
                    className="w-full rounded-xl border border-stone-300 bg-[#fcfaf6] px-3.5 py-2.5 text-sm focus:border-[#183f35] focus:bg-white focus:outline-none"
                    placeholder="e.g. Kanpur / Lucknow"
                    value={form.city}
                    onChange={(e) => setForm({ ...form, city: e.target.value })}
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-bold text-stone-700">Project / Delivery Notes</label>
                  <textarea
                    rows={3}
                    aria-label="Project / Delivery Notes"
                    className="w-full rounded-xl border border-stone-300 bg-[#fcfaf6] px-3.5 py-2.5 text-sm focus:border-[#183f35] focus:bg-white focus:outline-none resize-none"
                    placeholder="Mixed thicknesses, custom flush door schedule, timeline, or dealership inquiry"
                    value={form.note}
                    onChange={(e) => setForm({ ...form, note: e.target.value })}
                  />
                </div>
                <div className="sm:col-span-2 pt-1">
                  <button
                    type="submit"
                    disabled={submitting}
                    className="inline-flex w-full sm:w-auto items-center justify-center gap-2 rounded-full bg-gradient-to-r from-[#183f35] to-teal-700 px-8 py-3.5 text-sm font-black text-white shadow-md transition hover:brightness-110 cursor-pointer disabled:opacity-60"
                  >
                    <Send className="size-4" /> {submitting ? 'Submitting Inquiry...' : 'Submit Bulk Inquiry'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </section>
      </main>

      {/* Rich Dark Footer */}
      <footer className="bg-[#0d241e] text-stone-300 px-4 py-12 sm:px-8">
        <div className="mx-auto max-w-7xl grid gap-8 sm:grid-cols-2 lg:grid-cols-4 border-b border-white/10 pb-8 text-xs">
          <div className="space-y-3 lg:col-span-2">
            <div className="flex items-center gap-3">
              <img src={`${BASE}ssm-logo.png`} alt="SSM Infratech logo" className="size-10 rounded-xl ring-1 ring-amber-300/30" />
              <div>
                <p className="text-base font-black text-white">SSM Infratech</p>
                <p className="text-[11px] font-semibold text-amber-200">Plywood, Blockboard &amp; Flush Doors</p>
              </div>
            </div>
            <p className="max-w-md leading-relaxed text-stone-400">
              Precision-calibrated plywood, shuttering panels, pine-core blockboards, and IS:2202 flush doors engineered for dealers, builders, and furniture OEMs.
            </p>
          </div>

          <div className="space-y-2">
            <p className="font-black uppercase tracking-wider text-amber-200">Products</p>
            <ul className="space-y-1.5">
              {PRODUCT_CATALOG.map((p) => (
                <li key={p.id}>
                  <button
                    type="button"
                    onClick={() => selectProductForQuote(p.name)}
                    className="hover:text-white cursor-pointer"
                  >
                    {p.name}
                  </button>
                </li>
              ))}
            </ul>
          </div>

          <div className="space-y-2">
            <p className="font-black uppercase tracking-wider text-amber-200">Quick Links</p>
            <ul className="space-y-1.5">
              <li><a href="#products" className="hover:text-white">Product Catalog</a></li>
              <li><a href="#specs" className="hover:text-white">Technical Specs</a></li>
              <li><a href="#process" className="hover:text-white">Quality Process</a></li>
              <li><a href="#faq" className="hover:text-white">Buyer FAQ</a></li>
              <li><a href="#inquiry" className="hover:text-white">Request Quotation</a></li>
              <li><a href="?app=1" className="font-bold text-amber-300 hover:underline">Staff Portal →</a></li>
            </ul>
          </div>
        </div>
        <div className="mx-auto mt-6 flex max-w-7xl flex-wrap items-center justify-between gap-2 text-[11px] text-stone-400">
          <span>© {new Date().getFullYear()} SSM Infratech. All rights reserved.</span>
          <span>Public showcase • Factory rates &amp; private records stay secured inside the Staff Portal.</span>
        </div>
      </footer>

      {/* Mobile Quick Action Bar */}
      <div className="fixed inset-x-0 bottom-0 z-30 flex gap-2 border-t border-[#dfd7c6] bg-[#faf6ee]/95 p-2.5 backdrop-blur-md sm:hidden">
        <a href="#products" className="flex-1 rounded-xl border border-[#183f35] bg-white py-2.5 text-center text-xs font-black text-[#183f35]">
          Products
        </a>
        <a href="#inquiry" className="flex-1 rounded-xl bg-gradient-to-r from-amber-400 to-orange-400 py-2.5 text-center text-xs font-black text-[#122a23] shadow-sm">
          Bulk Quote →
        </a>
      </div>
    </div>
  );
}
