import { Box } from "@mui/material";
import { DOT } from "../../theme";
import { formatQuantity } from "../common/lists";
import type { StockCondition } from "./inventory";

/** 눈여겨볼 상태의 점 색. 정상에는 점이 없다. */
const CONDITION_DOTS: Partial<Record<StockCondition, string>> = {
  INSPECTION: DOT.warning,
  DEFECTIVE: DOT.negative,
  IN_REPAIR: DOT.active,
};

/**
 * 재고 표의 수량. 0은 흐리게, 검수 대기·불량·수리 중은 있을 때만 앞에 점을 붙이고 굵게 해서 표를 훑으면 바로 보이게 한다.
 * 숫자까지 빨간 것은 불량뿐이다. strong은 결론인 열(배정 가능·합계)이다.
 */
export function StockQuantity({
  value,
  condition,
  strong = false,
}: {
  value?: number;
  condition?: StockCondition;
  strong?: boolean;
}) {
  if (!value) {
    return (
      <Box component="span" sx={{ color: "text.secondary", fontWeight: 400 }}>
        {formatQuantity(value)}
      </Box>
    );
  }
  const dot = condition && CONDITION_DOTS[condition];
  if (!dot) {
    return strong ? (
      <Box component="span" sx={{ fontWeight: 700 }}>
        {formatQuantity(value)}
      </Box>
    ) : (
      formatQuantity(value)
    );
  }
  return (
    <Box
      component="span"
      sx={{
        fontWeight: 700,
        whiteSpace: "nowrap",
        color: condition === "DEFECTIVE" ? "error.main" : undefined,
        "&::before": {
          content: '""',
          display: "inline-block",
          width: 8,
          height: 8,
          mr: 0.875,
          borderRadius: "50%",
          verticalAlign: "1px",
          bgcolor: dot,
        },
      }}
    >
      {formatQuantity(value)}
    </Box>
  );
}
