import { ErpPageLoader } from '@/components/ErpLoading';

export default function HrLoading() {
  return (
    <ErpPageLoader
      variant="dashboard"
      title="Loading HR & Compliance Center..."
      subtitle="Syncing workforce headcount, attendance, leaves & manpower budgets"
    />
  );
}
