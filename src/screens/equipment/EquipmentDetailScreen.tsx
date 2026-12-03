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
import { Link, useParams } from "react-router";
import { errorMessage } from "../../api/errors";
import { formatDateTime } from "../common/lists";
import { ownerLabel, TRANSACTIONS_PATH, transactionTypeLabel } from "../inventory/inventory";
import { EQUIPMENT_PATH, equipmentStatusLabel, serialLabel, useEquipment } from "./equipment";

/**
 * S-46 장비 상세. 장비 한 대의 위치·상태·소유와 이력을 본다. 이력은 처리 날짜순이다. 시리얼·메모
 * 수정, 현장 수리, 보증은 뒤 묶음에서 더한다.
 */
export function EquipmentDetailScreen() {
  const { id = "" } = useParams();
  const equipment = useEquipment(id);
  const e = equipment.data;

  return (
    <Box>
      <Button component={Link} to={EQUIPMENT_PATH} sx={{ mb: 1 }}>
        ← 장비 목록
      </Button>
      {equipment.isPending && <CircularProgress />}
      {equipment.isError && <Alert severity="error">{errorMessage(equipment.error)}</Alert>}
      {e && (
        <>
          <Stack direction="row" sx={{ alignItems: "center", mb: 1 }}>
            <Typography variant="h5" component="h1" sx={{ flexGrow: 1 }}>
              {serialLabel(e.serialNo)}
            </Typography>
            <Button component={Link} to={`${TRANSACTIONS_PATH}?view=line&equipmentId=${e.id}`}>
              처리 이력 보기
            </Button>
          </Stack>
          <Stack direction="row" spacing={4} sx={{ mb: 3, flexWrap: "wrap" }}>
            <Typography>
              제품: {e.product?.itemCode} {e.product?.productName}
            </Typography>
            <Typography>상태: {equipmentStatusLabel(e.status)}</Typography>
            <Typography>
              현재 위치:{" "}
              {e.currentLocation
                ? `${e.currentLocation.locationCode} ${e.currentLocation.locationName}`
                : "—"}
            </Typography>
            <Typography>소유: {ownerLabel(e.ownerType, e.ownerPartner?.partnerName)}</Typography>
            {e.deliveredPartner && (
              <Typography>납품처: {e.deliveredPartner.partnerName}</Typography>
            )}
            {e.project && <Typography>프로젝트: {e.project.projectName}</Typography>}
            <Typography>마지막 처리일: {e.lastEventDate}</Typography>
          </Stack>

          <Typography variant="h6" component="h2" gutterBottom>
            이력
          </Typography>
          <TableContainer>
            <Table size="small" aria-label="장비 이력" sx={{ whiteSpace: "nowrap" }}>
              <TableHead>
                <TableRow>
                  <TableCell>처리 날짜</TableCell>
                  <TableCell>내용</TableCell>
                  <TableCell>상태</TableCell>
                  <TableCell>위치</TableCell>
                  <TableCell>메모</TableCell>
                  <TableCell>처리한 사람</TableCell>
                  <TableCell>처리한 때</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {e.events?.map((event) => (
                  <TableRow key={event.id}>
                    <TableCell>{event.businessDate}</TableCell>
                    <TableCell>{transactionTypeLabel(event.eventType)}</TableCell>
                    <TableCell>
                      {event.fromStatus && `${equipmentStatusLabel(event.fromStatus)} → `}
                      {equipmentStatusLabel(event.toStatus)}
                    </TableCell>
                    <TableCell>
                      {event.fromLocation && `${event.fromLocation.locationCode} → `}
                      {event.toLocation?.locationCode}
                    </TableCell>
                    <TableCell>{event.note ?? ""}</TableCell>
                    <TableCell>{event.createdBy?.name}</TableCell>
                    <TableCell>{formatDateTime(event.createdAt)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        </>
      )}
    </Box>
  );
}
