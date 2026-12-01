/**
 * A stop name with an explicit break opportunity ONLY when it is one long unbroken token. Ordinary names keep
 * `overflow-wrap: normal`, which the R3 U9 name test pins; a 40+ character token gets <wbr> points so it wraps inside
 * its card instead of stretching the page.
 */
import { Fragment } from "react";

export function BreakableText({ text, chunk = 14 }: { text: string; chunk?: number }) {
  if (text.length <= 20 || /\s/.test(text)) return <>{text}</>;
  const parts = text.match(new RegExp(`.{1,${chunk}}`, "gu")) ?? [text];
  return (
    <>
      {parts.map((part, i) => (
        <Fragment key={i}>
          {i > 0 ? <wbr /> : null}
          {part}
        </Fragment>
      ))}
    </>
  );
}
