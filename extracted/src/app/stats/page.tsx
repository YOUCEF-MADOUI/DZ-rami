import type { Metadata } from 'next';
import StatsView from './StatsView';

export const metadata: Metadata = {
  title: 'DZ-rami — statistiques des pubs',
  description: 'Pubs qui auraient été affichées et revenu estimé.',
  robots: { index: false, follow: false },
};

export default function StatsPage() {
  return <StatsView />;
}
