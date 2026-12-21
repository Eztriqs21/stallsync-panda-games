import { cn } from "@/lib/client-utils";

/** Panda Games mark — a friendly carnival panda drawn for both dark and light surfaces. */
export function PandaLogo({ className, invert = false }: { className?: string; invert?: boolean }) {
  const fill = invert ? "#FFFFFF" : "#0E0F0C";
  return (
    <svg viewBox="0 0 64 64" role="img" aria-label="Panda Games" className={cn("h-10 w-10", className)}>
      <circle cx="13" cy="16" r="10" fill={fill} />
      <circle cx="51" cy="16" r="10" fill={fill} />
      <circle cx="13" cy="16" r="4.8" fill="#9FE870" />
      <circle cx="51" cy="16" r="4.8" fill="#9FE870" />
      <circle cx="32" cy="35" r="24" fill="#FFFFFF" stroke={fill} strokeWidth="3" />
      <ellipse cx="21.5" cy="33" rx="7.2" ry="9.4" transform="rotate(18 21.5 33)" fill={fill} />
      <ellipse cx="42.5" cy="33" rx="7.2" ry="9.4" transform="rotate(-18 42.5 33)" fill={fill} />
      <circle cx="23.5" cy="32" r="2.7" fill="#FFFFFF" />
      <circle cx="40.5" cy="32" r="2.7" fill="#FFFFFF" />
      <circle cx="24.2" cy="31.4" r="1" fill="#0E0F0C" />
      <circle cx="41.2" cy="31.4" r="1" fill="#0E0F0C" />
      <ellipse cx="32" cy="42.5" rx="4.2" ry="3.1" fill={fill} />
      <path d="M27.6 47.2c2.4 3.2 6.4 3.2 8.8 0" fill="none" stroke={fill} strokeWidth="2.4" strokeLinecap="round" />
      <circle cx="48" cy="12" r="4.2" fill="#9FE870" />
    </svg>
  );
}

/** Small decorative marquee/confetti dots used on hero cards. */
export function TicketDots({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 120 60" aria-hidden="true" className={cn("pointer-events-none absolute opacity-60", className)}>
      <defs>
        <pattern id="ticket-dots" width="12" height="12" patternUnits="userSpaceOnUse">
          <circle cx="2" cy="2" r="1.6" fill="currentColor" />
        </pattern>
      </defs>
      <rect width="120" height="60" fill="url(#ticket-dots)" />
    </svg>
  );
}
