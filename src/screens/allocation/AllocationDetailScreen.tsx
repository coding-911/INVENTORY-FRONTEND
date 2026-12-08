import {
  Alert,
  Box,
  Button,
  CircularProgress,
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
import { Link, useParams } from "react-router";
import { errorMessage } from "../../api/errors";
import { Can } from "../../auth/can";
import { formatDateTime } from "../common/lists";
import { EQUIPMENT_PATH } from "../equipment/equipment";
import { ownerLabel } from "../inventory/inventory";
import { projectLabel, PROJECTS_PATH } from "../project/projects";
import {
  ChangeDialog,
  MoveDialog,
  ReleaseDialog,
  type AllocationAction,
} from "./AllocationDialogs";
import {
  ALLOCATIONS_PATH,
  allocationPath,
  allocationSourceLabel,
  allocationStatusLabel,
  eventActionLabel,
  eventQuantity,
  useAllocation,
  type Allocation,
} from "./allocations";

/**
 * S-50 배정 상세. 배정 한 건의 대상·제품·출처·소유·수량과 이력을 보고, 활성이면 수량·비고를 바꾸거나 다른
 * 프로젝트로 옮기거나 푼다(STOCK_OPERATE). 이력은 일어난 순서다.
 */
export function AllocationDetailScreen() {
  const { id = "" } = useParams();
  // 옮긴 배정으로 가면 알림·대화상자 상태를 새로 시작한다.
  return <AllocationDetail key={id} id={id} />;
}

function AllocationDetail({ id }: { id: string }) {
  const allocation = useAllocation(id);
  const a = allocation.data;
  const [action, setAction] = useState<AllocationAction>("change");
  const [open, setOpen] = useState(false);
  const [moved, setMoved] = useState<Allocation | null>(null);

  function start(next: AllocationAction) {
    setAction(next);
    setMoved(null);
    setOpen(true);
  }

  const label = `${a?.product?.itemCode ?? ""} ${projectLabel(a?.target?.project)}`;

  return (
    <Box>
      <Button component={Link} to={ALLOCATIONS_PATH} sx={{ mb: 1 }}>
        ← 배정 현황
      </Button>
      {allocation.isPending && <CircularProgress />}
      {allocation.isError && <Alert severity="error">{errorMessage(allocation.error)}</Alert>}
      {a && (
        <>
          <Stack direction="row" spacing={1} sx={{ alignItems: "center", mb: 1 }}>
            <Typography variant="h5" component="h1" sx={{ flexGrow: 1 }}>
              {a.product?.itemCode} {a.product?.productName}
            </Typography>
            {a.status === "ACTIVE" && (
              <Can need="STOCK_OPERATE">
                <Button
                  variant="outlined"
                  onClick={() => start("change")}
                  aria-label={`${label} 배정 수량 바꾸기`}
                >
                  수량·비고 바꾸기
                </Button>
                <Button
                  variant="outlined"
                  onClick={() => start("move")}
                  aria-label={`${label} 배정 옮기기`}
                >
                  다른 프로젝트로 옮기기
                </Button>
                <Button
                  variant="outlined"
                  color="error"
                  onClick={() => start("release")}
                  aria-label={`${label} 배정 해제`}
                >
                  해제
                </Button>
              </Can>
            )}
          </Stack>
          {moved && (
            <Alert severity="success" sx={{ mb: 2 }}>
              {projectLabel(moved.target?.project)}에 {moved.quantity}개를 옮겼습니다.{" "}
              <Link to={allocationPath(moved.id!)}>옮긴 배정 보기</Link>
            </Alert>
          )}
          <Stack direction="row" spacing={4} sx={{ mb: 3, flexWrap: "wrap" }}>
            <Typography>
              프로젝트:{" "}
              <Link to={`${PROJECTS_PATH}/${a.target?.project?.id}`}>
                {projectLabel(a.target?.project)}
              </Link>
            </Typography>
            <Typography>상태: {allocationStatusLabel(a.status)}</Typography>
            <Typography>출처: {allocationSourceLabel(a.sourceType)}</Typography>
            <Typography>소유: {ownerLabel(a.ownerType, a.ownerPartner?.partnerName)}</Typography>
            {a.equipment && (
              <Typography>
                장비:{" "}
                <Link to={`${EQUIPMENT_PATH}/${a.equipment.id}`}>
                  {a.equipment.serialNo ?? "미확인"}
                </Link>
              </Typography>
            )}
            <Typography>배정 {a.quantity}</Typography>
            <Typography>소진 {a.consumedQuantity}</Typography>
            <Typography>남은 수량 {a.remainingQuantity}</Typography>
            <Typography>
              배정: {a.createdBy?.name} {formatDateTime(a.createdAt)}
            </Typography>
          </Stack>
          {a.note && <Typography sx={{ mb: 3, whiteSpace: "pre-wrap" }}>비고: {a.note}</Typography>}

          <Typography variant="h6" component="h2" sx={{ mb: 1 }}>
            이력
          </Typography>
          <TableContainer>
            <Table size="small" aria-label="배정 이력" sx={{ whiteSpace: "nowrap" }}>
              <TableHead>
                <TableRow>
                  <TableCell>일시</TableCell>
                  <TableCell>동작</TableCell>
                  <TableCell>수량</TableCell>
                  <TableCell>사유</TableCell>
                  <TableCell>처리한 사람</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {a.events?.map((e, i) => (
                  <TableRow key={i}>
                    <TableCell>{formatDateTime(e.actedAt)}</TableCell>
                    <TableCell>
                      {eventActionLabel(e.action)}
                      {e.relatedAllocation?.id && (
                        <>
                          {e.action === "MOVE_OUT" ? " → " : " ← "}
                          <Link to={allocationPath(e.relatedAllocation.id)}>
                            {projectLabel(e.relatedAllocation.target?.project)}
                          </Link>
                        </>
                      )}
                    </TableCell>
                    <TableCell>{eventQuantity(e)}</TableCell>
                    <TableCell sx={{ whiteSpace: "normal" }}>{e.reason ?? ""}</TableCell>
                    <TableCell>{e.actedBy?.name ?? ""}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>

          <ChangeDialog
            open={open && action === "change"}
            allocation={a}
            onClose={() => setOpen(false)}
          />
          <MoveDialog
            open={open && action === "move"}
            allocation={a}
            onClose={() => setOpen(false)}
            onMoved={setMoved}
          />
          <ReleaseDialog
            open={open && action === "release"}
            allocation={a}
            onClose={() => setOpen(false)}
          />
        </>
      )}
    </Box>
  );
}
