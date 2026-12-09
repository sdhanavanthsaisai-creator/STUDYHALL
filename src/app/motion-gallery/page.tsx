import type { Metadata } from 'next';
import MotionGallery from '@/components/nexus/motion-gallery';

export const metadata: Metadata = {
  title: 'Press gallery — Study Hall',
  description: 'Audition every press animation and every theme mood used in Study Hall.',
};

export default function MotionGalleryPage() {
  return <MotionGallery />;
}
