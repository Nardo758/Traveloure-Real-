import { cn } from "@/lib/utils";
import { TITLE_FONT } from "@/lib/title-font";

/** The standalone page frame: the top bar's 1152px width and 12px side padding. */
export const STANDALONE_PAGE_FRAME = "mx-auto w-full max-w-[1152px] px-3 pt-3 sm:pt-6";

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
