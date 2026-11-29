import { useState } from 'react';
import { Bench } from './components/Bench';
import { Docs } from './components/Docs';
import { Findings } from './components/Findings';
import { LiveLab } from './components/LiveLab';

const TABS = [
  { id: 'findings', label: 'ممیزی و یافته‌ها' },
  { id: 'live', label: 'آزمایشگاه زنده' },
  { id: 'bench', label: 'بنچمارک قبل/بعد' },
  { id: 'docs', label: 'پلن، CHANGELOG و کد' },
] as const;

export default function App() {
  const [tab, setTab] = useState<(typeof TABS)[number]['id']>('findings');
  return (
    <div dir="rtl" lang="fa" className="min-h-screen bg-[radial-gradient(1200px_600px_at_80%_-10%,#1e3a8a55,transparent),radial-gradient(900px_500px_at_0%_0%,#7c3aed44,transparent)] bg-slate-950 text-slate-100">
      <header className="mx-auto max-w-6xl px-5 pb-4 pt-10">
        <p className="mb-2 text-sm text-sky-300" dir="ltr">liquid-gpu · performance pass</p>
        <h1 className="text-3xl font-extrabold leading-tight text-white sm:text-4xl">Dirty-flag، رفع Layout-thrash در Safari و آزمایشگاه بنچمارک WebGPU</h1>
        <p className="mt-3 max-w-3xl leading-8 text-slate-300">
          معماری «Capture-once + Compositor-move» حفظ شده؛ لایهٔ Dirty-tracking روی آن اضافه شده، هر بهینه‌سازی پشت Feature Flag است و برای هر فاز یک بنچمارک قبل/بعد روی صحنهٔ ۲۴ شیشه‌ای اجرا می‌شود.
        </p>
        <nav className="mt-6 flex flex-wrap gap-2">
          {TABS.map((t) => (
            <button key={t.id} onClick={() => setTab(t.id)} className={`rounded-full px-4 py-2 text-sm font-medium transition ${tab === t.id ? 'bg-white text-slate-900' : 'bg-white/10 text-slate-200 hover:bg-white/20'}`}>
              {t.label}
            </button>
          ))}
        </nav>
      </header>
      <main className="mx-auto max-w-6xl px-5 pb-20">
        {tab === 'findings' && <Findings />}
        {tab === 'live' && <LiveLab />}
        {tab === 'bench' && <Bench />}
        {tab === 'docs' && <Docs />}
      </main>
    </div>
  );
}
