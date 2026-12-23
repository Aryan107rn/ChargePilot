interface ChargePilotLogoProps {
  size?: number;
  className?: string;
}

/**
 * ChargePilot mark: an EV charging station beside an electric car on a road.
 * Adapts cleanly to both sustainable Light and Dark app themes.
 */
export function ChargePilotLogo({ size = 28, className = '' }: ChargePilotLogoProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 48 48"
      width={size}
      height={size}
      fill="none"
      aria-hidden="true"
      className={`shrink-0 ${className}`}
    >
      <rect
        x="1"
        y="1"
        width="46"
        height="46"
        rx="13"
        strokeWidth="1.5"
        className="fill-[#ecfdf5] stroke-[#a7f3d0] dark:fill-[#0c1f16] dark:stroke-[#065f46]"
      />
      {/* Road base & dashed centerline */}
      <path
        d="M6 34.5C6 33.67 6.67 33 7.5 33H40.5C41.33 33 42 33.67 42 34.5V37.5C42 38.88 40.88 40 39.5 40H8.5C7.12 40 6 38.88 6 37.5V34.5Z"
        className="fill-[#94a89d] dark:fill-[#274034]"
      />
      <path
        d="M10 36.5H15M20 36.5H26M31 36.5H37"
        strokeWidth="1.4"
        strokeLinecap="round"
        className="stroke-white dark:stroke-[#86b09a]"
      />
      {/* Charging cable connecting station to EV */}
      <path
        d="M32 23.5C30 23.5 29.5 27.5 27.2 27.5"
        strokeWidth="2"
        strokeLinecap="round"
        className="stroke-[#047857] dark:stroke-[#34d399]"
      />
      {/* EV Car silhouette on the road */}
      <path
        d="M9.5 28.5C9.5 26.8 10.7 25.5 12.4 25.2L14.8 21.8C15.6 20.6 17 19.9 18.5 19.9H23.1C24.4 19.9 25.6 20.6 26.2 21.7L27.9 24.8C29.1 25.1 29.8 26.2 29.8 27.6V30.8C29.8 31.6 29.2 32.2 28.4 32.2H10.9C10.1 32.2 9.5 31.6 9.5 30.8V28.5Z"
        className="fill-[#0d2818] dark:fill-[#f0fdf4]"
      />
      {/* Windows */}
      <path
        d="M16.1 22.1L14.5 24.7H25.7L24.5 22.3C24.2 21.7 23.6 21.4 22.9 21.4H17.9C17.1 21.4 16.5 21.6 16.1 22.1Z"
        className="fill-[#ecfdf5] dark:fill-[#0c1f16]"
        opacity="0.9"
      />
      {/* Wheels */}
      <circle cx="14.2" cy="31.9" r="3.4" className="fill-[#ecfdf5] dark:fill-[#0c1f16]" />
      <circle cx="14.2" cy="31.9" r="2.3" className="fill-[#0d2818] dark:fill-[#f0fdf4]" />
      <circle cx="25.2" cy="31.9" r="3.4" className="fill-[#ecfdf5] dark:fill-[#0c1f16]" />
      <circle cx="25.2" cy="31.9" r="2.3" className="fill-[#0d2818] dark:fill-[#f0fdf4]" />
      {/* Charging Station pillar */}
      <rect
        x="32"
        y="13"
        width="8.5"
        height="19.5"
        rx="2.4"
        className="fill-[#047857] dark:fill-[#059669]"
      />
      <rect
        x="30.8"
        y="31"
        width="10.9"
        height="2.2"
        rx="1"
        className="fill-[#047857] dark:fill-[#059669]"
      />
      {/* Electric lime lightning bolt */}
      <path
        d="M36.9 16.4L33.8 21.4H36.1L35.4 25.3L38.7 20.1H36.3L36.9 16.4Z"
        fill="#d9f99d"
      />
    </svg>
  );
}
