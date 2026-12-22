// Small inline icons. Decorative: the control around them carries the name.
import type { ReactNode } from "react";

function Icon({ size, children }: { size: number; children: ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 20 20"
      aria-hidden="true"
      className="shrink-0"
    >
      {children}
    </svg>
  );
}

const stroke = {
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.8,
  strokeLinecap: "round",
  strokeLinejoin: "round",
} as const;

export const BackIcon = () => (
  <Icon size={20}>
    <path {...stroke} d="M12 4 6 10l6 6" />
  </Icon>
);

export const PlayIcon = ({ size = 18 }: { size?: number }) => (
  <Icon size={size}>
    <path fill="currentColor" d="M5 3.5v13l11-6.5z" />
  </Icon>
);

export const StopIcon = ({ size = 18 }: { size?: number }) => (
  <Icon size={size}>
    <rect fill="currentColor" x="4" y="4" width="12" height="12" rx="2.5" />
  </Icon>
);

export const ChevronIcon = () => (
  <Icon size={20}>
    <path {...stroke} strokeWidth={2.2} d="m5 7.5 5 5 5-5" />
  </Icon>
);

export const CheckIcon = () => (
  <Icon size={14}>
    <path {...stroke} strokeWidth={2.6} d="m4 10.5 4 4 8-9" />
  </Icon>
);

export const CloseIcon = () => (
  <Icon size={18}>
    <path {...stroke} d="m5 5 10 10M15 5 5 15" />
  </Icon>
);

export const TrashIcon = () => (
  <Icon size={20}>
    <path {...stroke} d="M3.5 6h13M8 6V4h4v2M5.5 6l.8 10.5h7.4L14.5 6" />
  </Icon>
);

export const ArrowUpIcon = () => (
  <Icon size={14}>
    <path {...stroke} strokeWidth={2.4} d="M10 16V4M5 9l5-5 5 5" />
  </Icon>
);

export const ArrowDownIcon = () => (
  <Icon size={14}>
    <path {...stroke} strokeWidth={2.4} d="M10 4v12M5 11l5 5 5-5" />
  </Icon>
);

export const RepeatIcon = () => (
  <Icon size={14}>
    <path
      {...stroke}
      strokeWidth={2.2}
      d="M16 10a6 6 0 1 1-2-4.5M14.5 2v4h-4"
    />
  </Icon>
);

export const PlusIcon = () => (
  <Icon size={14}>
    <path {...stroke} strokeWidth={2.4} d="M10 4v12M4 10h12" />
  </Icon>
);

export const EqualsIcon = () => (
  <Icon size={14}>
    <path {...stroke} strokeWidth={2.4} d="M4 7.5h12M4 12.5h12" />
  </Icon>
);
