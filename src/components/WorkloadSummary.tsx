import React from 'react';
import { AlertTriangle, CheckCircle2, Layers } from 'lucide-react';
import { ALL_BRANCHES, BRANCH_STYLES, BranchName, WorkOrder } from '../types/embroidery';
import { calculateRemainingPcs } from '../lib/workOrderService';

interface WorkloadSummaryProps {
  orders: WorkOrder[];
  selectedBranch: BranchName | 'ALL';
  onSelectBranch: (branch: BranchName | 'ALL') => void;
}

export const WorkloadSummary: React.FC<WorkloadSummaryProps> = ({
  orders,
  selectedBranch,
  onSelectBranch,
}) => {
  return (
    <section aria-label="Ringkasan Beban Kerja Cabang" className="grid grid-cols-1 md:grid-cols-3 gap-4">
      {ALL_BRANCHES.map((branch) => {
        const branchActiveOrders = orders.filter(
          (o) => o.branch === branch && o.status === 'active'
        );
        const totalRemainingPcs = branchActiveOrders.reduce(
          (acc, order) => acc + calculateRemainingPcs(order),
          0
        );
        const holdCount = branchActiveOrders.filter((o) => o.isHold).length;
        const urgentCount = branchActiveOrders.filter((o) => o.priority === 'Urgent').length;

        const style = BRANCH_STYLES[branch];
        const isSelected = selectedBranch === branch;

        return (
          <button
            key={branch}
            type="button"
            onClick={() => onSelectBranch(isSelected ? 'ALL' : branch)}
            className={`group text-left rounded-2xl bg-white border p-5 transition-all cursor-pointer ${
              isSelected
                ? `${style.activeRing} shadow-sm`
                : 'border-slate-200/90 hover:border-slate-300 shadow-2xs'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className={`inline-flex items-center rounded-xl px-3 py-1 text-xs font-bold ${style.badge}`}>
                {branch}
              </span>
              {holdCount > 0 ? (
                <span className="inline-flex items-center gap-1 rounded-xl bg-rose-100 px-2.5 py-1 text-xs font-semibold text-rose-800">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  {holdCount} Kendala
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Lancar
                </span>
              )}
            </div>

            <div className="mt-4 grid grid-cols-2 gap-4 pt-3 border-t border-slate-100">
              <div>
                <p className="text-xs font-medium text-slate-500">SPK Aktif</p>
                <p className="mt-1 text-2xl font-bold text-slate-800 tabular-nums">
                  {branchActiveOrders.length}
                </p>
              </div>
              <div>
                <p className="text-xs font-medium text-slate-500">Sisa Pcs</p>
                <p className="mt-1 text-2xl font-bold text-slate-800 tabular-nums">
                  {totalRemainingPcs.toLocaleString('id-ID')}
                </p>
              </div>
            </div>

            <div className="mt-3 flex items-center justify-between text-xs text-slate-500">
              <span className="inline-flex items-center gap-1.5">
                <Layers className="h-3.5 w-3.5 text-slate-400" />
                {urgentCount > 0 ? `${urgentCount} SPK Urgent` : 'Tidak ada SPK Urgent'}
              </span>
              <span className={`font-semibold ${style.accentText}`}>
                {isSelected ? 'Filter Aktif' : 'Lihat Cabang'}
              </span>
            </div>
          </button>
        );
      })}
    </section>
  );
};
