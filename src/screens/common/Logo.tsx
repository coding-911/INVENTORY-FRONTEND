import { Box } from "@mui/material";
import { COLOR, DISPLAY_FONT } from "../../theme";

const NAME = "INVENFOLD";

/** 번갈아 기울여 접힌 종이처럼 잇는 폭들. 흰 면과 분홍 면이 번갈아 온다. */
function Panels({
  count,
  width,
  height,
  drop,
  letters,
  dark = false,
}: {
  count: number;
  width: number;
  height: number;
  /** 접힌 자리의 위아래 높이 차이 */
  drop: number;
  letters?: { text: string; size: number; baseline: number };
  /** 흰 바탕에 놓을 때 흰 면 대신 초록 면을 쓴다. */
  dark?: boolean;
}) {
  return Array.from({ length: count }, (_, i) => {
    const down = i % 2 === 0;
    return (
      <g
        key={i}
        transform={`matrix(1 ${(down ? drop : -drop) / width} 0 1 ${i * width} ${down ? 0 : drop})`}
      >
        {/* 폭 사이로 바탕이 비치지 않게 조금 겹친다. */}
        <rect
          width={width + 0.6}
          height={height}
          fill={!down ? COLOR.pink : dark ? COLOR.green : COLOR.paper}
        />
        {letters && (
          <text
            x={width / 2}
            y={letters.baseline}
            textAnchor="middle"
            fontFamily={DISPLAY_FONT}
            fontSize={letters.size}
            fontWeight={500}
            fill={COLOR.green}
          >
            {letters.text[i]}
          </text>
        )}
      </g>
    );
  });
}

/** 위 막대의 로고: 접힌 종이 세 폭과 이름. 이름은 글자라 화면 읽기 프로그램이 그대로 읽는다. */
export function Logo() {
  return (
    <Box component="span" sx={{ display: "inline-flex", alignItems: "center", gap: 1.25 }}>
      <svg viewBox="0 0 300 334" height={24} aria-hidden>
        <Panels count={3} width={100} height={300} drop={34} />
      </svg>
      <Box
        component="span"
        translate="no"
        sx={{ fontFamily: DISPLAY_FONT, fontSize: 28, fontWeight: 500, lineHeight: 1 }}
      >
        {NAME}
      </Box>
    </Box>
  );
}

/** 빈 목록의 표시: 흰 바탕에 놓는 접힌 종이 세 폭. */
export function FoldedMark() {
  return (
    <Box
      component="svg"
      viewBox="0 0 300 334"
      aria-hidden
      sx={{ display: "block", height: 44, mx: "auto", mb: 1.75 }}
    >
      <Panels count={3} width={100} height={300} drop={34} dark />
    </Box>
  );
}

/** 로그인 화면의 병풍: 이름을 한 폭에 한 글자씩 넣은 라벨. 이름은 화면 제목이 읽어 주므로 그림은 숨긴다. */
export function FoldedLabel() {
  return (
    <Box
      component="svg"
      viewBox={`0 0 ${164 * NAME.length} 420`}
      aria-hidden
      sx={{ display: "block", width: "100%" }}
    >
      <Panels
        count={NAME.length}
        width={164}
        height={380}
        drop={40}
        letters={{ text: NAME, size: 372, baseline: 325 }}
      />
    </Box>
  );
}
