import type { Metadata } from 'next';
import ShowcaseExperience from '@/components/public/showcase-experience';
import { NewsHome } from '@/components/news/news-home';

export const metadata: Metadata = {
  title: 'Ruang Inovasi | PRPDN',
  description: 'Demo interaktif peta, perbandingan, tren, dan tata kelola data pembangunan daerah Indonesia.',
};

export default function ShowcasePage() {
  return <ShowcaseExperience news={<NewsHome />} />;
}
