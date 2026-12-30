import { formatPlateForDisplay } from '@/src/lib/indianPlate';
import type { PlateFormat, ValidationStatus } from '@/src/types/anpr';

interface PlateDisplayProps {
  plateNumber: string;
  plateFormat?: PlateFormat;
  validationStatus?: ValidationStatus;
  compact?: boolean;
}

export function PlateDisplay({ plateNumber, plateFormat, compact = false }: PlateDisplayProps) {
  const isCommercial = plateFormat === 'Commercial Yellow';
  const isEv = plateFormat === 'EV Green';
  const isTemp = plateFormat === 'Temporary';

  const plateStyle = isCommercial
    ? 'bg-[#FACC15] text-[#0F172A] border-[#EAB308]'
    : isEv
      ? 'bg-[#16A34A] text-white border-[#15803D]'
      : isTemp
        ? 'bg-[#DC2626] text-white border-[#B91C1C]'
        : 'bg-[#F8FAFC] text-[#0F172A] border-[#CBD5E1]';

  const display = !plateNumber || plateNumber === 'UNREADABLE'
    ? 'UNREADABLE'
    : formatPlateForDisplay(plateNumber);

  return (
    <span
      className={`inline-flex items-center border rounded-[4px] overflow-hidden select-all ${plateStyle} ${
        compact ? 'text-[11px] leading-none' : 'text-xs leading-none'
      }`}
    >
      <span
        className={`flex items-center justify-center bg-[#1D4ED8] text-white font-mono font-semibold ${
          compact ? 'px-1 py-1 text-[8px]' : 'px-1.5 py-1.5 text-[9px]'
        }`}
        aria-hidden="true"
      >
        IND
      </span>
      <span className={`plate-mono font-bold whitespace-nowrap ${compact ? 'px-1.5 py-1' : 'px-2 py-1.5'}`}>
        {display}
      </span>
    </span>
  );
}

export function StatusText({ status }: { status: ValidationStatus }) {
  if (status === 'verified') {
    return <span className="text-xs font-medium text-[#22C55E]">Verified</span>;
  }
  if (status === 'review') {
    return <span className="text-xs font-medium text-[#F59E0B]">Needs review</span>;
  }
  return <span className="text-xs font-medium text-[#EF4444]">Rejected</span>;
}
