import {
  Box,
  Button,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
} from "@mui/material";
import { useState } from "react";
import { Link } from "react-router";
import { Can } from "../../auth/can";
import { DetailItem, DetailList, StatusChip } from "../common/DetailList";
import { formatDateTime } from "../common/lists";
import { QueryNotice } from "../common/QueryState";
import { today } from "../common/work";
import { EQUIPMENT_PATH, serialLabel } from "./equipment";
import { WarrantyDialog } from "./WarrantyDialog";
import {
  basisLabel,
  useWarranty,
  warrantyState,
  type WarrantyChange,
  type WarrantyHolder,
} from "./warranties";

/**
 * S-46 장비 상세의 보증. 시작일·만료일·시작 기준·이어받은 장비와 날짜 변경 이력(최근 것부터)을 보이고,
 * STOCK_OPERATE면 넣거나 고친다. 보증 기록이 없는 장비는 미확인으로 보인다. 칩은 장비(holder)를 따라, 보증을 다른
 * 장비가 이어받았거나 고객에게 없는 장비면 날짜와 상관없이 회색으로 그 사실을 보인다(만료 임박 경고 없음).
 */
export function WarrantySection({
  equipmentId,
  holder,
}: {
  equipmentId: string;
  holder: WarrantyHolder;
}) {
  const warranty = useWarranty(equipmentId);
  const [dialog, setDialog] = useState({ open: false, key: 0 });
  const w = warranty.data;
  const state = w ? warrantyState(w, today(), holder) : undefined;

  return (
    <Box component="section" aria-label="보증" sx={{ mb: 3 }}>
      <Stack direction="row" spacing={2} sx={{ alignItems: "center", mb: 1 }}>
        <Typography variant="h6" component="h2">
          보증
        </Typography>
        {state && <StatusChip label={state.label} tone={state.tone} />}
        <Box sx={{ flexGrow: 1 }} />
        {w && (
          <Can need="STOCK_OPERATE">
            <Button
              variant="outlined"
              onClick={() => setDialog((d) => ({ open: true, key: d.key + 1 }))}
            >
              {w.version == null ? "보증 넣기" : "보증 고치기"}
            </Button>
          </Can>
        )}
      </Stack>
      <QueryNotice query={warranty} />
      {w && (
        <>
          <DetailList label="보증 정보">
            <DetailItem label="시작일">{w.startDate ?? "모름"}</DetailItem>
            <DetailItem label="만료일">{w.endDate ?? "모름"}</DetailItem>
            {w.basis && <DetailItem label="시작 기준">{basisLabel(w.basis)}</DetailItem>}
            {w.inheritedFrom && (
              <DetailItem label="이어받은 장비">
                <Link to={`${EQUIPMENT_PATH}/${w.inheritedFrom.equipmentId}`}>
                  {serialLabel(w.inheritedFrom.serialNo)}
                </Link>
              </DetailItem>
            )}
            {w.note && (
              <DetailItem label="비고" wide>
                <Box component="span" sx={{ whiteSpace: "pre-wrap" }}>
                  {w.note}
                </Box>
              </DetailItem>
            )}
          </DetailList>
          {!!w.changes?.length && <ChangeTable changes={w.changes} />}
          {dialog.key > 0 && (
            <WarrantyDialog
              key={`warranty-${dialog.key}`}
              open={dialog.open}
              equipmentId={equipmentId}
              warranty={w}
              onClose={() => setDialog((d) => ({ ...d, open: false }))}
            />
          )}
        </>
      )}
    </Box>
  );
}

function ChangeTable({ changes }: { changes: WarrantyChange[] }) {
  return (
    <TableContainer>
      <Table size="small" aria-label="보증 변경 이력" sx={{ whiteSpace: "nowrap" }}>
        <TableHead>
          <TableRow>
            <TableCell>바꾼 때</TableCell>
            <TableCell>시작일</TableCell>
            <TableCell>만료일</TableCell>
            <TableCell>사유</TableCell>
            <TableCell>바꾼 사람</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {changes.map((c, i) => (
            <TableRow key={`${c.changedAt}-${i}`}>
              <TableCell>{formatDateTime(c.changedAt)}</TableCell>
              <TableCell>{dateChange(c.oldStartDate, c.newStartDate)}</TableCell>
              <TableCell>{dateChange(c.oldEndDate, c.newEndDate)}</TableCell>
              <TableCell sx={{ whiteSpace: "normal", minWidth: 160 }}>{c.reason ?? ""}</TableCell>
              <TableCell>{c.changedBy?.name}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableContainer>
  );
}

/** 바뀐 날짜는 "이전 → 새", 그대로면 그 날짜만. */
function dateChange(oldDate: string | undefined, newDate: string | undefined): string {
  if (oldDate === newDate) return newDate ?? "";
  return `${oldDate ?? "(없음)"} → ${newDate ?? "(없음)"}`;
}
