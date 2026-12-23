import { useLayoutEffect, useRef, useState } from "react";

/**
 * 펼친 줄 안의 표를 바깥 표의 열에 맞추려고 바깥 표 머리 칸들의 폭(px)을 잰다. 창 폭이나 내용이 바뀌면 다시 잰다. 재지 못하면
 * (화면 테스트) 빈 배열이고, 안쪽 표는 제 폭대로 그리면 된다.
 *
 * @returns 바깥 표 안에 있는 상자에 달 ref와 열 폭들. 상자에는 `contain: inline-size`를 줘서 안쪽 표가 바깥 열을 다시 밀지 않게 한다
 */
export function useOuterColumnWidths() {
  const ref = useRef<HTMLDivElement>(null);
  const [widths, setWidths] = useState<number[]>([]);
  useLayoutEffect(() => {
    const heads = [...(ref.current?.closest("table")?.tHead?.rows[0]?.cells ?? [])];
    const measure = () => {
      const next = heads.map((cell) => cell.getBoundingClientRect().width);
      if (next.some((w) => w === 0)) return;
      setWidths((last) =>
        last.length === next.length && last.every((w, i) => Math.abs(w - next[i]!) < 0.5)
          ? last
          : next,
      );
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    heads.forEach((cell) => observer.observe(cell));
    return () => observer.disconnect();
  }, []);
  return { ref, widths };
}
