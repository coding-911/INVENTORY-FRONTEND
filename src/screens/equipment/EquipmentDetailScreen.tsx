import {
  Box,
  Button,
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
import { Can } from "../../auth/can";
import { DetailItem, DetailList, StatusChip } from "../common/DetailList";
import { formatDateTime } from "../common/lists";
import { PageHeader } from "../common/PageHeader";
import { QueryState } from "../common/QueryState";
import { allocationPath, useAllocationList } from "../allocation/allocations";
import { deliveryPath } from "../delivery/deliveries";
import { ownerLabel, TRANSACTIONS_PATH } from "../inventory/inventory";
import { projectLabel } from "../project/projects";
import { EquipmentEditDialog } from "./EquipmentEditDialog";
import {
  EQUIPMENT_PATH,
  equipmentStatusLabel,
  equipmentStatusTone,
  eventLabel,
  serialLabel,
  useEquipment,
} from "./equipment";

/**
 * S-46 장비 상세. 장비 한 대의 위치·상태·소유·메모와 이력을 보고, 시리얼·메모를 고친다. 이력은 처리
 * 날짜순이다. 활성 배정이 있으면 배정된 프로젝트를 보여 준다(출고할 수 있는 프로젝트가 정해져 있다).
 * 현장 수리, 보증은 뒤 묶음에서 더한다.
 */
export function EquipmentDetailScreen() {
  const { id = "" } = useParams();
  const equipment = useEquipment(id);
  const [editing, setEditing] = useState(false);
  const allocations = useAllocationList({ equipmentId: id, status: ["ACTIVE"], page: 1, size: 1 });
  const allocation = allocations.data?.items?.[0];

  return (
    <QueryState
      query={equipment}
      notFound="없는 장비입니다."
      back={{ to: EQUIPMENT_PATH, label: "장비 목록" }}
    >
      {(e) => (
        <Box>
          <PageHeader
            back={{ to: EQUIPMENT_PATH, label: "장비 목록" }}
            title={serialLabel(e.serialNo)}
            status={
              <StatusChip
                label={equipmentStatusLabel(e.status)}
                tone={equipmentStatusTone(e.status)}
              />
            }
            meta={`${e.product?.itemCode ?? ""} ${e.product?.productName ?? ""}`}
            actions={
              <>
                <Button component={Link} to={`${TRANSACTIONS_PATH}?view=line&equipmentId=${e.id}`}>
                  처리 이력 보기
                </Button>
                <Can need="STOCK_OPERATE">
                  <Button variant="outlined" onClick={() => setEditing(true)}>
                    시리얼·메모 수정
                  </Button>
                </Can>
              </>
            }
          />
          <DetailList label="장비 정보">
            <DetailItem label="현재 위치">
              {e.currentLocation &&
                `${e.currentLocation.locationCode} ${e.currentLocation.locationName}`}
            </DetailItem>
            <DetailItem label="소유">
              {ownerLabel(e.ownerType, e.ownerPartner?.partnerName)}
            </DetailItem>
            {e.deliveredPartner && (
              <DetailItem label="납품처">{e.deliveredPartner.partnerName}</DetailItem>
            )}
            {e.project && <DetailItem label="프로젝트">{e.project.projectName}</DetailItem>}
            {allocation?.id && (
              <DetailItem label="배정">
                <Link to={allocationPath(allocation.id)}>
                  {projectLabel(allocation.target?.project)}
                </Link>
              </DetailItem>
            )}
            <DetailItem label="마지막 처리일">{e.lastEventDate}</DetailItem>
            {e.note && (
              <DetailItem label="메모" wide>
                <Box component="span" sx={{ whiteSpace: "pre-wrap" }}>
                  {e.note}
                </Box>
              </DetailItem>
            )}
          </DetailList>
          <EquipmentEditDialog
            key={e.version}
            open={editing}
            equipment={e}
            onClose={() => setEditing(false)}
          />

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
                  <TableCell>바뀐 값</TableCell>
                  <TableCell>메모</TableCell>
                  <TableCell>처리한 사람</TableCell>
                  <TableCell>처리한 때</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {e.events?.map((event) => (
                  <TableRow key={event.id}>
                    <TableCell>{event.businessDate}</TableCell>
                    <TableCell>
                      {event.source?.type === "DELIVERY" ? (
                        <Link to={deliveryPath(event.source.id!)}>
                          {eventLabel(event.eventType)}
                        </Link>
                      ) : (
                        eventLabel(event.eventType)
                      )}
                    </TableCell>
                    <TableCell>
                      {event.fromStatus && `${equipmentStatusLabel(event.fromStatus)} → `}
                      {equipmentStatusLabel(event.toStatus)}
                    </TableCell>
                    <TableCell>
                      {event.fromLocation && `${event.fromLocation.locationCode} → `}
                      {event.toLocation?.locationCode}
                    </TableCell>
                    <TableCell>
                      {(event.oldValue || event.newValue) &&
                        `${event.oldValue ?? "(없음)"} → ${event.newValue ?? "(없음)"}`}
                    </TableCell>
                    <TableCell>{event.note ?? ""}</TableCell>
                    <TableCell>{event.createdBy?.name}</TableCell>
                    <TableCell>{formatDateTime(event.createdAt)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        </Box>
      )}
    </QueryState>
  );
}
