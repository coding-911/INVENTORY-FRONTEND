import { Alert, Button } from "@mui/material";
import { Link } from "react-router";
import { useCan } from "../../auth/can";
import { OPENING_PATH, useCutover } from "./inventory";

/**
 * 기준일을 아직 정하지 않았으면 입고·출고 화면 위에 알린다(MS2). 초기 재고 전에 입고·출고하면 초기 재고와 겹쳐 재고가 틀릴 수
 * 있어서다. 막지는 않는다(기준일 없이 쓰는 회사도 있다).
 */
export function BeforeOpeningNotice() {
  const cutover = useCutover();
  const adjusts = useCan("STOCK_ADJUST");
  if (!cutover.data || cutover.data.cutoverDate) return null;
  return (
    <Alert
      severity="info"
      sx={{ mb: 2 }}
      action={
        adjusts ? (
          <Button component={Link} to={OPENING_PATH} color="inherit" size="small">
            기준일 정하기
          </Button>
        ) : undefined
      }
    >
      아직 초기 재고 전입니다. 기준일을 정하고 초기 재고를 먼저 넣어야 지금 있는 재고와 겹치지
      않습니다.
    </Alert>
  );
}
