import { Box, Table, TableBody, TableCell, TableHead, TableRow, Typography } from "@mui/material";
import { useParams } from "react-router";
import { QueryState } from "../common/QueryState";
import { today } from "../common/work";
import { conditionLabel, ownerLabel } from "../inventory/inventory";
import { scopeLabel, STOCK_COUNTS_PATH, useStockCount } from "../inventory/stockCounts";
import { PrintPage } from "./PrintPage";

/** 실사표 주소. */
export const countSheetPath = (id: string) => `/print/stock-count/${id}`;

/** 장부에 없던 것을 적을 빈 줄 수. */
const EXTRA_ROWS = 5;

/** 시리얼을 손으로 적는 줄(수량을 모르니 정한 수만큼, 모자라면 뒷면). */
function SerialLines() {
  return (
    <Box aria-label="시리얼 적는 칸">
      {Array.from({ length: 4 }, (_, i) => (
        <Box key={i} sx={{ borderBottom: 1, borderColor: "text.disabled", minHeight: "1.6em" }} />
      ))}
    </Box>
  );
}

const box = { border: 1, borderColor: "text.disabled", minWidth: "5em", minHeight: "1.8em" };

/**
 * 종이 실사표(OP2). 위치 순으로 제품·상태·소유를 찍고, 센 수량·시리얼·메모는 빈칸이다. 장부 수량은 찍지 않는다(장부를 보고 맞춰 세지 않게).
 * 아래에 장부에 없던 것을 적을 빈 줄을 둔다. 센 뒤 실사 상세에 넣는다.
 */
export function CountSheetScreen() {
  const { id = "" } = useParams();
  const count = useStockCount(id);
  return (
    <QueryState
      query={count}
      notFound="없는 실사입니다."
      back={{ to: `${STOCK_COUNTS_PATH}/${id}`, label: "실사" }}
    >
      {(data) => {
        const lines = [...(data.lines ?? [])].sort((a, b) =>
          `${a.location?.locationCode} ${a.product?.itemCode}`.localeCompare(
            `${b.location?.locationCode} ${b.product?.itemCode}`,
          ),
        );
        return (
          <PrintPage
            title={`실사표 · ${data.countNo ?? ""}`}
            facts={[
              ["기준일", data.baseDate],
              ["범위", (data.scopes ?? []).map(scopeLabel).join(", ")],
              ["담당자", data.assignee?.name],
              ["찍은 날", today()],
            ]}
          >
            <Table size="small" aria-label="실사표">
              <TableHead>
                <TableRow>
                  <TableCell>위치</TableCell>
                  <TableCell>제품</TableCell>
                  <TableCell>상태 · 소유</TableCell>
                  <TableCell>센 수량</TableCell>
                  <TableCell>시리얼</TableCell>
                  <TableCell>메모</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {lines.map((line) => (
                  <TableRow key={line.id} sx={{ breakInside: "avoid" }}>
                    <TableCell>{line.location?.locationCode}</TableCell>
                    <TableCell>
                      {line.product?.itemCode} {line.product?.productName}
                    </TableCell>
                    <TableCell>
                      {conditionLabel(line.stockCondition)} ·{" "}
                      {ownerLabel(line.ownerType, line.ownerPartner?.partnerName)}
                    </TableCell>
                    <TableCell>
                      <Box sx={{ display: "flex", alignItems: "center", gap: 0.5 }}>
                        <Box sx={box} />
                        {line.product?.unit}
                      </Box>
                    </TableCell>
                    <TableCell sx={{ minWidth: "12em" }}>
                      {line.serialManaged ? <SerialLines /> : "—"}
                    </TableCell>
                    <TableCell sx={{ minWidth: "8em" }} />
                  </TableRow>
                ))}
                {Array.from({ length: EXTRA_ROWS }, (_, i) => (
                  <TableRow key={`extra-${i}`} sx={{ height: "2.4em" }}>
                    <TableCell colSpan={6} />
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
              아래 빈 줄에는 목록에 없던 것(위치·제품·수량·시리얼)을 적습니다. 센 수는 실사 상세에
              넣습니다.
            </Typography>
          </PrintPage>
        );
      }}
    </QueryState>
  );
}
