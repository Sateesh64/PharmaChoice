import { ReportView } from '../../components/reports/ReportView';

const reports = {
  orders: { title: 'Orders', chart: 'requests' },
  revenue: { title: 'Money', chart: 'platformRevenue' },
  pharmacies: { title: 'Pharmacies' },
  riders: { title: 'Riders' },
  refunds: { title: 'Refunds', chart: 'refunds' },
};

export const ReportsPage = () => <ReportView owner="admin" reports={reports} />;
