'use client';

import Image from 'next/image';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  ArrowDown, ArrowRight, ArrowUpRight, BarChart3, Check, ClipboardCheck,
  Copy, Database, Layers3, MapPinned, Maximize2, Minimize2, RotateCcw,
  ScanLine, Sparkles, TrendingUp,
} from 'lucide-react';
import { regions, spatialReference } from '@/lib/regions';
import { format, mean, valueColor } from '@/lib/dashboard';
import { idsdObservation, idsdYears } from '@/lib/idsd-observations';

const DemoRegionMap = dynamic(() => import('@/components/data/region-map'), {
  ssr: false,
  loading: () => <div className="showcase-map-loading" role="status">Menyiapkan peta data interaktif…</div>,
});

const provinces = regions.filter((region) => region.level === 'PROV');
const provinceCount = spatialReference.counts.PROV;
const districtCityCount = spatialReference.counts.KAB + spatialReference.counts.KOTA;
const latestYear = idsdYears.at(-1) ?? 2024;
const stableCohort = provinces.filter((region) => idsdYears.every((year) => idsdObservation(region.code, year)?.value != null));
const trendPoints = idsdYears.slice(-5).map((year) => ({
  year,
  value: mean(stableCohort.flatMap((region) => {
    const value = idsdObservation(region.code, year)?.value;
    return value == null ? [] : [value];
  })),
}));
const topRegions = provinces
  .flatMap((region) => {
    const value = idsdObservation(region.code, latestYear)?.value;
    return value == null ? [] : [{ name: region.name, value }];
  })
  .sort((left, right) => right.value - left.value)
  .slice(0, 4);
const topValue = Math.max(...topRegions.map((region) => region.value), 1);

const innovations = [
  {
    id: 'map',
    number: '01',
    title: 'Peta tematik Indonesia',
    summary: 'Lihat sebaran indikator pembangunan dalam konteks wilayah.',
    status: 'Bisa dicoba',
    href: '/#peta',
    action: 'Jelajahi peta',
    icon: MapPinned,
    proof: `${spatialReference.counts.PROV} provinsi · ${spatialReference.counts.KAB + spatialReference.counts.KOTA} kabupaten/kota`,
  },
  {
    id: 'compare',
    number: '02',
    title: 'Bandingkan kinerja daerah',
    summary: 'Pilih wilayah dan indikator untuk membaca perbedaan dengan konteksnya.',
    status: 'Bisa dicoba',
    href: '/#perbandingan',
    action: 'Buka perbandingan',
    icon: BarChart3,
    proof: `IDSD provinsi · data ${latestYear}`,
  },
  {
    id: 'trend',
    number: '03',
    title: 'Baca perubahan antarwaktu',
    summary: 'Ikuti tren indikator dan lihat batas pembanding yang digunakan.',
    status: 'Bisa dicoba',
    href: '/#perbandingan',
    action: 'Lihat tren',
    icon: TrendingUp,
    proof: `Kohor tetap ${stableCohort.length} provinsi · ${idsdYears.slice(-3).join('–')}`,
  },
  {
    id: 'governance',
    number: '04',
    title: 'Tata kelola dan pemadanan data',
    summary: 'Pilih acuan kode wilayah sumber, tinjau perubahan, lalu setujui data yang akan masuk.',
    status: 'Ruang pengelola',
    href: '/login',
    action: 'Buka ruang pengelola',
    icon: ClipboardCheck,
    proof: 'Kode BPS ↔ Kemendagri · tinjau per baris',
  },
];

const roadmap = [
  { icon: Sparkles, title: 'Cerita data yang bisa ditelusuri', text: 'Ringkasan perubahan indikator dengan tautan langsung ke angka, wilayah, tahun, dan sumbernya.' },
  { icon: Layers3, title: 'Pantauan kualitas dan kekosongan data', text: 'Sorot wilayah atau tahun yang belum memiliki nilai agar tindak lanjut kurasi lebih terarah.' },
  { icon: Database, title: 'Koleksi ringkasan kebijakan', text: 'Simpan perbandingan wilayah dan susun bahan diskusi yang siap dibagikan.' },
  { icon: TrendingUp, title: 'Simulasi skenario wilayah', text: 'Bandingkan indikator lintas waktu untuk merumuskan pertanyaan dan asumsi kebijakan yang lebih terarah.' },
];

function MapExperience() {
  const [selected, setSelected] = useState<string | null>(null);
  const [mapYear, setMapYear] = useState(latestYear);
  const mapRecords = useMemo(() => provinces.map((region) => ({ code: region.code, name: region.name, value: idsdObservation(region.code, mapYear)?.value ?? null })), [mapYear]);
  const selectedRegion = mapRecords.find((region) => region.code === selected);
  const chartPoints = useMemo(() => idsdYears.slice(-5).map((year) => ({
    year,
    value: selected
      ? idsdObservation(selected, year)?.value ?? null
      : mean(provinces.flatMap((region) => {
        const value = idsdObservation(region.code, year)?.value;
        return value == null ? [] : [value];
      })),
  })), [selected]);
  const chartValues = chartPoints.flatMap((point) => point.value == null ? [] : [point.value]);
  const chartMin = Math.min(...chartValues, 0);
  const chartMax = Math.max(...chartValues, 1);
  const chartCoordinates = chartPoints.flatMap((point, index) => {
    if (point.value == null) return [];
    const x = chartPoints.length < 2 ? 50 : 12 + (index / (chartPoints.length - 1)) * 76;
    const y = 80 - ((point.value - chartMin) / Math.max(0.01, chartMax - chartMin)) * 56;
    return [`${x},${y}`];
  }).join(' ');
  const mapValues = mapRecords.flatMap((region) => region.value == null ? [] : [region.value]);
  const mapMin = Math.min(...mapValues, 0);
  const mapMax = Math.max(...mapValues, 1);
  const mapColors = Object.fromEntries(mapRecords.map((region) => [region.code, valueColor(region.value, mapMin, mapMax)]));
  const nationalAverage = mean(mapValues);
  const chartLatest = chartPoints.at(-1)?.value ?? null;
  const chartPrevious = chartPoints.at(-2)?.value ?? null;
  const delta = chartLatest != null && chartPrevious != null ? chartLatest - chartPrevious : null;

  return (
    <section className="showcase-map-section public-container" id="peta-demo" aria-labelledby="map-heading" data-reveal>
      <div className="showcase-map-heading">
        <div><p className="showcase-section-kicker">JELAJAHI PETA INTERAKTIF</p><h2 id="map-heading">Lihat Indonesia <em>dari datanya.</em></h2><p>Pilih tahun, geser atau zoom peta, lalu sentuh wilayah untuk melihat nilai indikatornya.</p></div>
        <label className="showcase-year-control">Tahun indikator<select aria-label="Tahun indikator peta" value={mapYear} onChange={(event) => setMapYear(Number(event.currentTarget.value))}>{[...idsdYears].reverse().map((year) => <option value={year} key={year}>{year}</option>)}</select></label>
      </div>
      <div className="showcase-map-grid">
        <div className="showcase-live-map">
          <DemoRegionMap regions={provinces} selected={selected} onSelect={setSelected} colors={mapColors} nationalOverview />
        </div>
        <aside className="showcase-map-insight" aria-live="polite">
          <span className="showcase-map-insight-label">{selectedRegion ? 'WILAYAH TERPILIH' : 'RINGKASAN NASIONAL'}</span>
          <h3>{selectedRegion?.name ?? 'Indonesia'}</h3>
          <div className="showcase-map-score"><strong>{format(selectedRegion?.value ?? nationalAverage)}</strong><span>skor IDSD · {mapYear}</span></div>
          <div className="showcase-map-chart-heading"><span>Perubahan antarwaktu</span><strong>{delta == null ? '—' : `${delta > 0 ? '+' : ''}${format(delta)}`}</strong></div>
          <svg className="showcase-trend-chart" viewBox="0 0 100 100" role="img" aria-label={`${selectedRegion?.name ?? 'Rerata nasional'}: perubahan IDSD selama ${chartPoints.length} tahun`}>
            {[24, 42, 60, 78].map((y) => <line key={y} x1="8" x2="92" y1={y} y2={y} />)}
            <polyline points={chartCoordinates} />
            {chartPoints.map((point, index) => {
              if (point.value == null) return null;
              const x = chartPoints.length < 2 ? 50 : 12 + (index / (chartPoints.length - 1)) * 76;
              const y = 80 - ((point.value - chartMin) / Math.max(0.01, chartMax - chartMin)) * 56;
              return <circle key={point.year} cx={x} cy={y} r="2.4" />;
            })}
          </svg>
          <div className="showcase-chart-labels">{chartPoints.map((point) => <span key={point.year}><strong>{point.year}</strong><small>{format(point.value, 2)}</small></span>)}</div>
          <p className="showcase-map-selection">{selectedRegion ? `Data ${selectedRegion.name}` : `${mapValues.length} provinsi memiliki data pada ${mapYear}`}</p>
          {selected && <button className="showcase-map-reset" type="button" onClick={() => setSelected(null)}>Lihat ringkasan nasional <ArrowRight size={14} /></button>}
        </aside>
      </div>
      <div className="showcase-map-caption"><span><i /> Batas administratif untuk eksplorasi statistik</span><span>Sumber data: IDSD · nilai kosong tidak dihitung sebagai nol</span></div>
    </section>
  );
}

function TrendPreview() {
  const values = trendPoints.map((point) => point.value ?? 0);
  const min = Math.min(...values, 0);
  const max = Math.max(...values, 1);
  const coordinates = values.map((value, index) => {
    const x = values.length < 2 ? 50 : 12 + (index / (values.length - 1)) * 76;
    const y = 80 - ((value - min) / Math.max(0.01, max - min)) * 56;
    return `${x},${y}`;
  }).join(' ');

  return (
    <div className="showcase-chart-wrap">
      <svg className="showcase-trend-chart" viewBox="0 0 100 100" role="img" aria-label={`Tren rerata IDSD kohor ${stableCohort.length} provinsi`}>
        {[24, 42, 60, 78].map((y) => <line key={y} x1="8" x2="92" y1={y} y2={y} />)}
        <polyline points={coordinates} />
        {values.map((value, index) => {
          const x = values.length < 2 ? 50 : 12 + (index / (values.length - 1)) * 76;
          const y = 80 - ((value - min) / Math.max(0.01, max - min)) * 56;
          return <circle key={trendPoints[index].year} cx={x} cy={y} r="2.2" />;
        })}
      </svg>
      <div className="showcase-chart-labels">
        {trendPoints.map((point) => <span key={point.year}><strong>{point.year}</strong><small>{format(point.value, 2)}</small></span>)}
      </div>
      <p className="showcase-preview-footnote">Rerata dari kohor provinsi yang tersedia di seluruh tahun pada grafik.</p>
    </div>
  );
}

function InnovationPreview({ active }: { active: string }) {
  if (active === 'compare') {
    return (
      <div className="showcase-preview-content">
        <div className="showcase-preview-kicker"><BarChart3 size={18} /> PERBANDINGAN WILAYAH</div>
        <h3>Nilai terlihat bersama konteksnya.</h3>
        <p className="showcase-preview-subtitle">IDSD provinsi · {latestYear} · contoh nilai tertinggi yang tersedia</p>
        <div className="showcase-bars">
          {topRegions.map((region, index) => <div className="showcase-bar-row" key={region.name}>
            <span>{region.name}</span><div aria-hidden="true"><i style={{ width: `${Math.max(7, region.value / topValue * 100)}%` }} /></div><strong>{format(region.value)}</strong><small>{String(index + 1).padStart(2, '0')}</small>
          </div>)}
        </div>
        <p className="showcase-preview-footnote">Peringkat ini hanya ringkasan untuk pratinjau; jelajahi tabel untuk cakupan dan catatan lengkap.</p>
      </div>
    );
  }

  if (active === 'trend') {
    return (
      <div className="showcase-preview-content">
        <div className="showcase-preview-kicker"><TrendingUp size={18} /> ANALISIS ANTARWAKTU</div>
        <h3>Perubahan, bukan sekadar angka.</h3>
        <p className="showcase-preview-subtitle">Tren IDSD · rerata wilayah dengan kohor tetap</p>
        <TrendPreview />
      </div>
    );
  }

  if (active === 'governance') {
    return (
      <div className="showcase-preview-content">
        <div className="showcase-preview-kicker"><ScanLine size={18} /> INTEGRITAS DATA</div>
        <h3>Sumber berbeda, wilayah tetap bisa dipadankan.</h3>
        <p className="showcase-preview-subtitle">Pilih kode sesuai acuan dataset; baris bermasalah dapat ditinjau sebelum disetujui.</p>
        <div className="showcase-code-flow">
          <div><span>KODE SUMBER</span><strong>BPS</strong><small>data kemiskinan</small></div>
          <ArrowRight aria-hidden="true" />
          <div className="showcase-code-match"><span>PADANAN WILAYAH</span><strong><Check size={16} /> Kode terhubung</strong><small>{provinceCount} provinsi · {districtCityCount} kab/kota</small></div>
          <ArrowRight aria-hidden="true" />
          <div><span>ACUAN LAIN</span><strong>Kemendagri</strong><small>data pemerintahan</small></div>
        </div>
        <div className="showcase-review-note"><ClipboardCheck size={18} /><span>Perubahan impor bisa ditinjau per baris sebelum masuk ke data analitis.</span></div>
      </div>
    );
  }

  return <div className="showcase-preview-content"><div className="showcase-preview-kicker"><MapPinned size={18} /> PETA TEMATIK</div><h3>Mulai dari peta utama di atas.</h3><p className="showcase-preview-subtitle">Pilih tahun dan wilayah pada peta besar. Ringkasan serta grafik akan mengikuti pilihanmu.</p><a className="showcase-inline-link" href="#peta-demo">Kembali ke peta interaktif <ArrowUpRight size={16} /></a></div>;
}

const sectionLinks = [
  { id: 'peta-demo', label: 'Peta' },
  { id: 'inovasi', label: 'Inovasi' },
  { id: 'news', label: 'Berita' },
  { id: 'roadmap', label: 'Arah berikutnya' },
  { id: 'bagikan', label: 'Bagikan' },
];

export default function ShowcaseExperience({ news }: { news: ReactNode }) {
  const [active, setActive] = useState(innovations[0].id);
  const [activeSection, setActiveSection] = useState(sectionLinks[0].id);
  const [fullscreen, setFullscreen] = useState(false);
  const [qrFailed, setQrFailed] = useState(false);
  const [message, setMessage] = useState('');
  const current = innovations.find((innovation) => innovation.id === active) ?? innovations[0];
  const activeIndex = innovations.findIndex((innovation) => innovation.id === current.id);
  const qrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=220x220&margin=1&data=${encodeURIComponent('https://prpdn.vercel.app/showcase')}`;

  useEffect(() => {
    const syncFullscreen = () => setFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', syncFullscreen);
    return () => document.removeEventListener('fullscreenchange', syncFullscreen);
  }, []);

  useEffect(() => {
    const page = document.querySelector('.showcase-page');
    const revealTargets = Array.from(document.querySelectorAll<HTMLElement>('.showcase-page [data-reveal], .showcase-news-wrap[data-reveal]'));
    if (!page || !('IntersectionObserver' in window)) {
      revealTargets.forEach((element) => element.classList.add('is-in-view'));
      return;
    }

    page.classList.add('has-motion');
    const revealObserver = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-in-view');
          revealObserver.unobserve(entry.target);
        }
      });
    }, { threshold: 0.12, rootMargin: '0px 0px -7% 0px' });
    revealTargets.forEach((element) => revealObserver.observe(element));

    const sectionObserver = new IntersectionObserver((entries) => {
      const visible = entries.filter((entry) => entry.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
      if (visible[0]) setActiveSection(visible[0].target.id);
    }, { rootMargin: '-22% 0px -68% 0px', threshold: 0 });
    sectionLinks.forEach(({ id }) => {
      const section = document.getElementById(id);
      if (section) sectionObserver.observe(section);
    });

    return () => { revealObserver.disconnect(); sectionObserver.disconnect(); page.classList.remove('has-motion'); };
  }, []);

  async function toggleFullscreen() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch {
      setMessage('Layar penuh tidak tersedia di perangkat ini. Demo tetap dapat digunakan.');
    }
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText('https://prpdn.vercel.app/showcase');
      setMessage('Tautan Ruang Inovasi disalin.');
    } catch {
      setMessage('Salin tautan ini: prpdn.vercel.app/showcase');
    }
  }

  return (
    <div className="showcase-page">
      <section className="showcase-hero" aria-labelledby="showcase-title">
        <div className="showcase-grid-lines" aria-hidden="true" />
        <div className="public-container showcase-hero-inner" data-reveal>
          <div className="showcase-hero-copy">
            <p className="showcase-eyebrow"><span /> MODE PAMERAN <b>·</b> DEMO INTERAKTIF</p>
            <h1 id="showcase-title">Satu platform.<br /><em>Banyak cara</em><br />memahami daerah.</h1>
            <p className="showcase-lead">Dari peta tematik sampai tinjauan data, PRPDN menghubungkan indikator pembangunan dengan cerita wilayah di baliknya.</p>
            <div className="showcase-hero-actions">
              <a className="showcase-button primary" href="#inovasi">Mulai tur inovasi <ArrowDown size={17} /></a>
              <Link className="showcase-button quiet" href="/#peta">Jelajahi portal <ArrowUpRight size={16} /></Link>
            </div>
            <div className="showcase-hero-meta"><span><i /> Data indikator {idsdYears[0]}–{latestYear}</span><span>{provinceCount} provinsi · {districtCityCount} kab/kota</span></div>
          </div>

          <div className="showcase-hero-art" aria-label="Ringkasan cakupan data PRPDN">
            <div className="showcase-art-topline"><span>INDONESIA / CAKUPAN NASIONAL</span><span>PRPDN—01</span></div>
            <div className="showcase-art-image">
              <Image src="/images/prpdn-hero-development.jpg" alt="Infrastruktur dan wilayah Indonesia" fill sizes="(max-width: 900px) 100vw, 45vw" priority />
              <div className="showcase-art-mapgrid" aria-hidden="true" />
              <div className="showcase-art-focus"><span>DATA · WILAYAH · WAKTU</span><strong>{provinceCount}</strong><small>provinsi dalam satu ruang analisis</small></div>
            </div>
            <div className="showcase-art-bottom"><span><b>{districtCityCount}</b> kabupaten/kota</span><span><b>{idsdYears.length}</b> tahun IDSD terdata</span><span>Jelajahi <ArrowRight size={15} /></span></div>
            <div className="showcase-art-foot"><span>Riset kebijakan dalam konteks spasial</span><span>01 / 04</span></div>
          </div>
        </div>
        <div className="public-container showcase-start-row"><span>GULIR UNTUK MENJELAJAHI</span><span aria-hidden="true">↓</span><div className="showcase-start-actions"><button onClick={() => { setActive(innovations[0].id); setMessage(''); document.getElementById('inovasi')?.scrollIntoView({ behavior: 'smooth' }); }}><RotateCcw size={15} />Ulangi tur</button><button onClick={() => void toggleFullscreen()}>{fullscreen ? <Minimize2 size={15} /> : <Maximize2 size={15} />}{fullscreen ? 'Keluar layar penuh' : 'Layar penuh'}</button></div></div>
      </section>

      <nav className="showcase-toc" aria-label="Jelajahi bagian Ruang Inovasi">
        <div className="showcase-toc-inner public-container">
          <span className="showcase-toc-label">JELAJAHI</span>
          {sectionLinks.map((item, index) => <a key={item.id} href={`#${item.id}`} aria-current={activeSection === item.id ? 'location' : undefined}>{item.label}<span>0{index + 1}</span></a>)}
          <div className="showcase-toc-progress" aria-hidden="true"><i style={{ width: `${((sectionLinks.findIndex((item) => item.id === activeSection) + 1) / sectionLinks.length) * 100}%` }} /></div>
        </div>
      </nav>

      <MapExperience />

      <section className="showcase-features public-container" id="inovasi" aria-labelledby="innovation-heading" data-reveal>
        <div className="showcase-section-heading">
          <div><p className="showcase-section-kicker">PLATFORM YANG BISA DICOBA</p><h2 id="innovation-heading">Empat pintu masuk.<br /><em>Satu pemahaman yang utuh.</em></h2></div>
          <p>Pilih fitur untuk melihat cara kerjanya. Tombol di setiap panel membuka fitur sebenarnya di portal.</p>
        </div>

        <div className="showcase-workspace">
          <div className="showcase-step-list" aria-label="Pilih inovasi">
            {innovations.map((innovation, index) => {
              const Icon = innovation.icon;
              const selected = innovation.id === current.id;
              return <button key={innovation.id} className={`showcase-step ${selected ? 'is-active' : ''}`} type="button" aria-pressed={selected} onClick={() => { setActive(innovation.id); setMessage(''); }}>
                <span className="showcase-step-number">{innovation.number}</span><span className="showcase-step-body"><span className="showcase-step-title">{innovation.title}</span><small>{innovation.summary}</small><span className="showcase-step-status"><Icon size={14} />{innovation.status}</span></span><ArrowRight className="showcase-step-arrow" size={17} />
              </button>;
            })}
            <div className="showcase-tour-progress"><span>INOVASI</span><strong>{String(activeIndex + 1).padStart(2, '0')} <i>/</i> {String(innovations.length).padStart(2, '0')}</strong><div><i style={{ width: `${((activeIndex + 1) / innovations.length) * 100}%` }} /></div><button type="button" onClick={() => { setActive(innovations[(activeIndex + 1) % innovations.length].id); setMessage(''); }}>Lanjutkan tur <ArrowRight size={14} /></button></div>
          </div>

          <div className="showcase-stage" aria-live="polite">
            <div className="showcase-stage-top"><span><i /> {current.status.toUpperCase()}</span><span>{current.number} / 04</span></div>
            <InnovationPreview active={current.id} />
            <div className="showcase-stage-bottom"><span>{current.proof}</span><Link href={current.href}>{current.action} <ArrowRight size={16} /></Link></div>
          </div>
        </div>
        {message && <p className="showcase-status-message" role="status">{message}</p>}
      </section>

      <div className="showcase-news-wrap" data-reveal>{news}</div>

      <section className="showcase-roadmap" id="roadmap" aria-labelledby="roadmap-heading" data-reveal>
        <div className="public-container">
          <div className="showcase-roadmap-heading"><div><p className="showcase-section-kicker">INOVASI BERKELANJUTAN</p><h2 id="roadmap-heading">Ruang ini terus <em>bertumbuh.</em></h2></div><p>Berikut arah pengembangan yang bisa dibahas bersama. Semua masih berupa gagasan, belum menjadi fitur aktif PRPDN.</p></div>
          <div className="showcase-roadmap-grid">{roadmap.map((idea, index) => { const Icon = idea.icon; return <article className="showcase-roadmap-card" key={idea.title}><div className="showcase-roadmap-card-top"><span>ARAH PENGEMBANGAN · 0{index + 1}</span><Icon size={21} /></div><h3>{idea.title}</h3><p>{idea.text}</p><span className="showcase-idea-label">GAGASAN · BELUM TERSEDIA</span></article>; })}</div>
        </div>
      </section>

      <section className="showcase-share public-container" id="bagikan" aria-labelledby="share-heading" data-reveal>
        <div className="showcase-share-copy"><p className="showcase-section-kicker">LANJUTKAN SETELAH PAMERAN</p><h2 id="share-heading">Bawa pulang <em>temuannya.</em></h2><p>Pindai kode untuk membuka Ruang Inovasi di ponsel, lalu lanjutkan eksplorasi data wilayah.</p><button className="showcase-copy-link" onClick={() => void copyLink()} type="button"><Copy size={16} /> Salin tautan demo</button><span>prpdn.vercel.app/showcase</span></div>
        <div className="showcase-qr-card"><Image src={qrUrl} alt="Kode QR untuk membuka Ruang Inovasi PRPDN" width={176} height={176} unoptimized onError={() => setQrFailed(true)} />{qrFailed ? <div className="showcase-qr-fallback"><strong>Kode QR tidak termuat</strong><small>Buka prpdn.vercel.app/showcase atau salin tautan demo.</small></div> : <div><strong>PRPDN · RUANG INOVASI</strong><small>Demo publik · akses tanpa akun</small></div>}</div>
      </section>

      <section className="showcase-end public-container"><div><span>PRPDN · DATA PEMBANGUNAN DAERAH</span><h2>Kenali daerah.<br /><em>Pahami perubahannya.</em></h2></div><Link href="/#peta">Kembali ke portal interaktif <ArrowRight size={17} /></Link></section>
    </div>
  );
}
