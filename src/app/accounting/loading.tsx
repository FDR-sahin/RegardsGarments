import { ErpPageLoader } from '@/components/ErpLoading';

export default function AccountingLoading() {
  return (
    <ErpPageLoader
      variant="dashboard"
      title="Loading Accounting & Finance..."
      subtitle="Syncing General Ledger, Export L/Cs, Vouchers & Cash Balances"
    />
  );
}
