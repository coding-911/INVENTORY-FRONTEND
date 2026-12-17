import {
  Alert,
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
import { Link } from "react-router";
import { errorMessage } from "../../api/errors";
import { Can } from "../../auth/can";
import { formatQuantity } from "../common/lists";
import { ListRow } from "../common/ListTable";
import { serialLabel } from "../equipment/equipment";
import { ownerLabel } from "../inventory/inventory";
import { AllocationSourceText } from "./AllocationParts";
import {
  ALLOCATION_NEW_PATH,
  ALLOCATIONS_PATH,
  allocationPath,
  useAllocationList,
} from "./allocations";

const SHOWN = 100;

/**
 * S-31 프로젝트 상세의 배정: 이 프로젝트의 활성 배정을 보고, 진행 중이면 배정하기(STOCK_OPERATE)로 간다. 끝난
 * 배정과 필터는 배정 현황(S-50)에서 본다. 스탁 프로젝트에는 배정하지 않으므로 화면이 부르지 않는다.
 */
export function ProjectAllocations({
  project,
}: {
  project: { id?: string; projectName?: string; status?: string };
}) {
  const list = useAllocationList({
    projectId: project.id,
    status: ["ACTIVE"],
    size: SHOWN,
    sort: ["itemCode,asc"],
  });
  const items = list.data?.items ?? [];
  const more = (list.data?.totalCount ?? 0) > items.length;

  return (
    <Stack spacing={2}>
      <Stack direction="row" sx={{ alignItems: "center" }}>
        <Typography variant="h6" component="h2" sx={{ flexGrow: 1 }}>
          배정
        </Typography>
        <Button
          component={Link}
          to={`${ALLOCATIONS_PATH}?projectId=${project.id}`}
          aria-label={`${project.projectName} 배정 현황`}
        >
          배정 현황
        </Button>
        <Can need="STOCK_OPERATE">
          {project.status === "ACTIVE" && (
            <Button
              component={Link}
              to={`${ALLOCATION_NEW_PATH}?projectId=${project.id}`}
              aria-label={`${project.projectName} 배정하기`}
            >
              배정하기
            </Button>
          )}
        </Can>
      </Stack>
      {list.isError && <Alert severity="error">{errorMessage(list.error)}</Alert>}
      <TableContainer>
        <Table size="small" aria-label="활성 배정" sx={{ whiteSpace: "nowrap" }}>
          <TableHead>
            <TableRow>
              <TableCell>Item Code</TableCell>
              <TableCell>제품명</TableCell>
              <TableCell>출처</TableCell>
              <TableCell>소유</TableCell>
              <TableCell>장비</TableCell>
              <TableCell align="right">배정</TableCell>
              <TableCell align="right">소진·전환</TableCell>
              <TableCell align="right">남은 수량</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {items.map((a) => (
              <ListRow key={a.id} to={allocationPath(a.id!)}>
                <TableCell>
                  <Link to={allocationPath(a.id!)}>{a.product?.itemCode}</Link>
                </TableCell>
                <TableCell>{a.product?.productName}</TableCell>
                <TableCell>
                  <AllocationSourceText allocation={a} />
                </TableCell>
                <TableCell>{ownerLabel(a.ownerType, a.ownerPartner?.partnerName)}</TableCell>
                <TableCell>{a.equipment ? serialLabel(a.equipment.serialNo) : ""}</TableCell>
                <TableCell align="right">{formatQuantity(a.quantity)}</TableCell>
                <TableCell align="right">{formatQuantity(a.consumedQuantity)}</TableCell>
                <TableCell align="right">{formatQuantity(a.remainingQuantity)}</TableCell>
              </ListRow>
            ))}
            {list.isSuccess && items.length === 0 && (
              <TableRow>
                <TableCell colSpan={8}>활성 배정이 없습니다.</TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </TableContainer>
      {more && (
        <Typography variant="body2" color="text.secondary">
          {SHOWN}건까지 보입니다. 나머지는 배정 현황에서 봅니다.
        </Typography>
      )}
    </Stack>
  );
}
