import type { SVGProps } from 'react';

// A bag of coffee on lucide's 24px grid; lucide's Package reads as a parcel.
export function CoffeeBagIcon({
  size = 24,
  ...props
}: SVGProps<SVGSVGElement> & { size?: number }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      {...props}
    >
      <path d="M6.5 3H16Q16.6 3 17 3.6L19 6.5V19.2Q19 21 17.2 21H6.8Q5 21 5 19.2V6L6.5 3Z" />
      <path d="M6.5 3 8.5 6.5H19" />
      <path d="M5 6 8.5 6.5V21" />
      <rect x="11" y="10" width="5.5" height="6.5" rx=".8" />
    </svg>
  );
}
