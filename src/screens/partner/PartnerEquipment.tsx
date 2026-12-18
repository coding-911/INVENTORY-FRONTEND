import {
  Button,
  LinearProgress,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
} from "@mui/material";
import { Link } from "react-router";
import { StatusChip } from "../common/DetailList";
import { formatQuantity } from "../common/lists";
import { LongCell } from "../common/ListTable";
import { QueryNotice } from "../common/QueryState";
import { today } from "../common/work";
import {
  EQUIPMENT_PATH,
  equipmentStatusLabel,
  equipmentStatusHelp,
  equipmentStatusTone,
  useEquipmentList,
} from "../equipment/equipment";
import { warrantyHolder, warrantyState } from "../equipment/warranties";
import { projectLabel } from "../project/projects";

const PREVIEW_SIZE = 10;
/** 제품·프로젝트 칸의 최대 폭. 줄여 보여 보증·마지막 처리일까지 보통 폭(1280)에 들어오게 한다. */
const LONG_WIDTH = 200;

/**
 * S-27 거래처 상세 안의 "납품한 장비". 이 거래처를 납품처로 둔 장비를 마지막 처리일이 최근인 것부터 10대 보이고, 전체는 이
 * 납품처 조건의 장비 목록(S-45)으로 넘긴다. 보증 칩은 장비 상세·보증 목록과 같다(고객에게 없는 장비는 회색, 교체로 보증을
 * 넘긴 장비는 이어받음). 고객사가 아니고 납품한
 * 장비도 없으면 그리지 않는다.
 */
export function PartnerEquipment({
  partnerId,
  customer,
}: {
  partnerId: string;
  customer: boolean;
}) {
  const list = useEquipmentList({
    deliveredPartnerId: partnerId,
    page: 1,
    size: PREVIEW_SIZE,
    sort: ["lastEventDate,desc"],
  });
  const count = list.data?.totalCount ?? 0;
  const now = today();
  if (!customer && list.data && count === 0) return null;

  return (
    <Stack spacing={1}>
      <Stack direction="row" sx={{ alignItems: "center" }}>
        <Typography variant="h6" component="h2" sx={{ flexGrow: 1 }}>
          납품한 장비
        </Typography>
        {count > PREVIEW_SIZE && (
          <Button component={Link} to={`${EQUIPMENT_PATH}?deliveredPartnerId=${partnerId}`}>
            모두 보기 ({formatQuantity(count)})
          </Button>
        )}
      </Stack>
      <QueryNotice query={list} />
      {list.isPending && <LinearProgress aria-label="납품한 장비 불러오는 중" />}
      {list.data && (
        <TableContainer>
          <Table size="small" aria-label="납품한 장비" sx={{ whiteSpace: "nowrap" }}>
            <TableHead>
              <TableRow>
                <TableCell>시리얼</TableCell>
                <TableCell>상태</TableCell>
                <TableCell>제품</TableCell>
                <TableCell>프로젝트</TableCell>
                <TableCell>보증</TableCell>
                <TableCell>마지막 처리일</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {list.data.items?.map((e) => {
                const warranty = warrantyState(e.warranty ?? {}, now, warrantyHolder(e));
                return (
                  <TableRow key={e.id}>
                    <TableCell>
                      <Link to={`${EQUIPMENT_PATH}/${e.id}`}>
                        {e.serialNo ?? "시리얼 미확인 장비"}
                      </Link>
                    </TableCell>
                    <TableCell>
                      <StatusChip
                        label={equipmentStatusLabel(e.status)}
                        tone={equipmentStatusTone(e.status)}
                        description={equipmentStatusHelp(e.status)}
                      />
                    </TableCell>
                    <LongCell
                      maxWidth={LONG_WIDTH}
                      text={`${e.product?.itemCode ?? ""} ${e.product?.productName ?? ""}`.trim()}
                    />
                    <LongCell maxWidth={LONG_WIDTH} text={projectLabel(e.project)} />
                    <TableCell>
                      <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
                        <StatusChip label={warranty.label} tone={warranty.tone} />
                        {e.warranty?.endDate && <span>~{e.warranty.endDate}</span>}
                      </Stack>
                    </TableCell>
                    <TableCell>{e.lastEventDate}</TableCell>
                  </TableRow>
                );
              })}
              {list.data.items?.length === 0 && (
                <TableRow>
                  <TableCell colSpan={6}>이 거래처에 납품한 장비가 없습니다.</TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </TableContainer>
      )}
    </Stack>
  );
}
