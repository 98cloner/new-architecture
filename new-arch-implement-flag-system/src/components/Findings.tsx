const rows: { claim: string; verdict: 'ok' | 'partial' | 'no'; text: string }[] = [
  {
    claim: 'Phase 2 — ResizeObserver واحد یا getBoundingClientRect در حلقهٔ rAF؟',
    verdict: 'partial',
    text: 'در حلقهٔ frame() رندرر هیچ getBoundingClientRect / offsetWidth ای نیست (قبلاً هم برای clip حذف شده بود) و ResizeObserverها فقط borderBoxSize می‌خوانند. خواندن‌های Layout در useLocalRect (روی هر scroll/shift) و measureInLayer است. علت ریشه‌ای باگ iOS: Sheet.tsx در هر فریم gl.rect = clip می‌دهد و CssGlass.apply عرض/ارتفاع عنصر backdrop-filter را می‌نویسد؛ WebKit با هر تغییر اندازه لایهٔ composite را دوباره می‌سازد و سایه را Repaint می‌کند (در Render Server، خارج از پروسهٔ صفحه).',
  },
  {
    claim: 'Phase 3.4 — بلور ۱۷+ tap تک‌پاس',
    verdict: 'no',
    text: 'شیدر فعلی این‌طور نیست: بلور = یک خواندن box چهارنمونه‌ای از سطح mip مناسب (+۲ خواندن «blur fill»؛ ۷ tap فقط هنگام press برای aberration). این همان گزینهٔ «mip از پیش بلور‌شده» است که خود شما پیشنهاد کرده‌اید؛ تبدیل به Gaussian دو‌پاسه ۲ پاس تمام‌صفحه اضافه می‌کرد. دست نزدم و در آزمایشگاه هم همین ساختار را بازتولید کردم.',
  },
  {
    claim: 'Phase 3.3 — BindGroup هر فریم ساخته می‌شود؟',
    verdict: 'ok',
    text: 'بله: یک createBindGroup برای هر گروه شیشه در هر فریم + یکی برای هر updateBackdrop + یکی برای هر blit. کش با کلید (layoutId + ids منابع) و Eviction هنگام تخریب منبع پیاده شد (۳۹ → ۰ BindGroup در هر فریم در سناریوی «همه حرکت می‌کنند»). نکته: getBindGroupLayout روی layout:\'auto\' هر بار شیء جدید می‌دهد و باید Memoize شود وگرنه کلیدها هیچ‌وقت Hit نمی‌شوند.',
  },
  {
    claim: 'Phase 3.1 — Device/Encoder در Worker با OffscreenCanvas',
    verdict: 'partial',
    text: 'برای مسیر تولیدی ممکن نیست: HTML-in-Canvas (drawElementImageToTexture، onpaint، content="drawable") به DOM و Main thread وابسته است و canvas دارای children قابل transfer به OffscreenCanvas نیست. فقط اگر تکسچرهای کپچرشده با ImageBitmap به Worker بروند (کپی اضافه) شدنی است. پروتکل Worker (فقط dirty-list بسته‌بندی‌شده، ~۱۰ float برای هر شکل تغییر‌یافته) را برای صحنهٔ آزمایشگاه ساختم، پشت فلگ workerRenderer (پیش‌فرض خاموش).',
  },
  {
    claim: 'Phase 3.6 — ScrollTimeline به‌جای JS scroll listener',
    verdict: 'partial',
    text: 'ScrollView این کیت با touch-action:none و فیزیک JS حرکت می‌کند و scrollTop هیچ‌وقت تغییر نمی‌کند؛ پس ScrollTimeline چیزی برای دنبال‌کردن ندارد. Helper آماده است (bindScrollProgress) و فقط برای حالت «native scrolling» (TODO خود مخزن) یا Rootهای inline قابل‌استفاده است.',
  },
  {
    claim: 'Phase 3.7 — contain: layout paint size style',
    verdict: 'partial',
    text: '`size` روی لایه‌هایی که اندازه‌شان از محتوا می‌آید (Glass با fit="content") آن‌ها را به صفر فرو می‌ریزد؛ و `paint` سایه/overflow منو را می‌برد. سیاست: layout+style همیشه، paint با فلگ، size فقط وقتی width/height صریح دارد.',
  },
  {
    claim: 'Phase 1 — «شیشه‌های بدون تغییر اصلاً وارد Encoder نشوند»',
    verdict: 'ok',
    text: 'در آزمایشگاه (تکسچرهای ماندگار + Damage Rect): با ۱ شیشهٔ متحرک از ۲۴ شیشه، فقط ۴ شیشه (خودش + همسایه‌های هم‌پوشان) و ۰ لایه Encode می‌شود و ۱۱ پاس به ۱ پاس می‌رسد؛ خروجی با Full-redraw پیکسل‌به‌پیکسل یکی است (maxChannelDiff = 0). در رندرر اصلی مخزن، این سطح از Culling به‌خاطر وابستگی «شیشه روی شیشه» (بک‌دراپ هر گروه از Composite همان لحظه خوانده می‌شود) به Composite ماندگار به ازای هر مرز z نیاز دارد — اینجا اعمال نشده؛ طرح در CHANGELOG است.',
  },
];

const colors = { ok: 'bg-emerald-500/15 text-emerald-300 ring-emerald-400/30', partial: 'bg-amber-500/15 text-amber-300 ring-amber-400/30', no: 'bg-rose-500/15 text-rose-300 ring-rose-400/30' };
const labels = { ok: 'تأیید و اصلاح شد', partial: 'با قید و شرط', no: 'فرض نادرست' };

export function Findings() {
  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-white/10 bg-white/5 p-5 leading-8 text-slate-200">
        <h2 className="mb-2 text-lg font-bold text-white">ممیزی کد قبل از تغییر</h2>
        <p>
          مخزن <code className="rounded bg-black/40 px-1.5">nshelia/liquid-gpu</code> (commit <code className="rounded bg-black/40 px-1.5">72749ff</code>) را کلون و خواندم
          (renderer.ts، fallback.ts، Sheet.tsx، useGlass.ts، glass.wgsl.ts). چند فرض صورت‌مسئله با کد نمی‌خواند؛ جدول زیر می‌گوید کدام درست بود، کدام نه، و چرا.
        </p>
      </div>
      {rows.map((r) => (
        <div key={r.claim} className="rounded-2xl border border-white/10 bg-white/[0.04] p-5">
          <div className="mb-2 flex flex-wrap items-center gap-3">
            <span className={`rounded-full px-3 py-1 text-xs font-semibold ring-1 ${colors[r.verdict]}`}>{labels[r.verdict]}</span>
            <h3 className="font-semibold text-white">{r.claim}</h3>
          </div>
          <p className="leading-8 text-slate-300">{r.text}</p>
        </div>
      ))}
      <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-5 leading-8 text-slate-300">
        <h3 className="mb-1 font-semibold text-white">دست‌نخورده</h3>
        کد لنز نوار تب (اقتباس از robinWongM/liquid-glass، Apache-2.0) و هر بخش بدون License مشخص تغییر نکرده است.
      </div>
    </div>
  );
}
