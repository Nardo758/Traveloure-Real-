import { cn } from "@/lib/utils";
import { TITLE_FONT } from "@/lib/title-font";

/** The standalone page frame: 1180 at 1280, 16px at 390. */
export const STANDALONE_PAGE_FRAME = "mx-auto w-full max-w-[1180px] px-4 pt-4 sm:px-6 sm:pt-6";

export function StandalonePageTitle({
  children,
  className,
  testId,
}: {
  children: React.ReactNode;
  className?: string;
  testId?: string;
}) {
  return (
    <h1
      className={cn("m-0 text-[22px] font-semibold leading-tight sm:text-[26px]", className)}
      style={{ color: "var(--earn-navy)", fontFamily: TITLE_FONT }}
      data-testid={testId}
    >
      {children}
    </h1>
  );
}
