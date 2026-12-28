import { ReportView } from '../../components/reports/ReportView';

const reports = {
  orders: { title: 'Orders', chart: 'received' },
  revenue: { title: 'Income and payouts', chart: 'sales' },
  sales: { title: 'Medicines sold' },
  rejections: { title: 'Requests not taken' },
};

export const ReportsPage = () => <ReportView owner="pharmacy" reports={reports} />;
