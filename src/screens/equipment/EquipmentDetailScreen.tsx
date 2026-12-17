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
import { LongCell } from "../common/ListTable";
import { PageHeader } from "../common/PageHeader";
import { QueryState } from "../common/QueryState";
import { allocationPath, targetLabel, useAllocationList } from "../allocation/allocations";
import { deliveryPath } from "../delivery/deliveries";
import { CUSTOMER_RETURN_PATH, EXCHANGE_PATH } from "../delivery/returns";
import {
  DISPOSAL_PATH,
  ownerLabel,
  REPAIR_IN_PATH,
  REPAIR_OUT_PATH,
  TRANSACTIONS_PATH,
} from "../inventory/inventory";
import { EquipmentEditDialog } from "./EquipmentEditDialog";
import { FIELD_REPAIRABLE, FieldRepairDialog } from "./FieldRepairDialog";
import { WarrantySection } from "./WarrantySection";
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
 * 상태에 맞는 처리(수리 보내기·받기, 폐기 요청)를 이 장비로 채워 열고, 고객에게 나가 있는 장비는 현장 수리를
 * 기록한다(STOCK_OPERATE). 타사 소유 장비는 수리·폐기 화면이 자사 소유만 다루므로 버튼을 두지 않는다. 보증은
 * {@link WarrantySection}이 보이고 고친다.
 */
export function EquipmentDetailScreen() {
  const { id = "" } = useParams();
  const equipment = useEquipment(id);
  const [editing, setEditing] = useState({ open: false, key: 0 });
  const [fieldRepair, setFieldRepair] = useState({ open: false, key: 0 });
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
            name={e.serialNo ?? `${e.product?.itemCode ?? ""} (시리얼 미확인)`.trim()}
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
                  {e.ownerType === "OWN" &&
                    (e.status === "IN_STOCK" || e.status === "DEFECTIVE") && (
                      <Button
                        variant="outlined"
                        component={Link}
                        to={`${REPAIR_OUT_PATH}?equipment=${e.id}`}
                      >
                        수리 보내기
                      </Button>
                    )}
                  {e.ownerType === "OWN" && e.status === "IN_REPAIR" && (
                    <Button
                      variant="outlined"
                      component={Link}
                      to={`${REPAIR_IN_PATH}?equipment=${e.id}`}
                    >
                      수리 받기
                    </Button>
                  )}
                  {e.ownerType === "OWN" && e.status === "DEFECTIVE" && (
                    <Button
                      variant="outlined"
                      component={Link}
                      to={`${DISPOSAL_PATH}?equipment=${e.id}`}
                    >
                      폐기 요청
                    </Button>
                  )}
                  {e.status === "DELIVERED" && (
                    <Button
                      variant="outlined"
                      component={Link}
                      to={`${CUSTOMER_RETURN_PATH}?equipment=${e.id}`}
                    >
                      고객 반품
                    </Button>
                  )}
                  {e.status === "DELIVERED" && (
                    <Button
                      variant="outlined"
                      component={Link}
                      to={`${EXCHANGE_PATH}?equipment=${e.id}`}
                    >
                      교체해 주기
                    </Button>
                  )}
                  {FIELD_REPAIRABLE.includes(e.status ?? "") && (
                    <Button
                      variant="outlined"
                      onClick={() => setFieldRepair((f) => ({ open: true, key: f.key + 1 }))}
                    >
                      현장 수리 기록
                    </Button>
                  )}
                  <Button
                    variant="outlined"
                    onClick={() => setEditing((f) => ({ open: true, key: f.key + 1 }))}
                  >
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
                <Link to={allocationPath(allocation.id)}>{targetLabel(allocation.target)}</Link>
              </DetailItem>
            )}
            {e.replacesEquipmentId && (
              <DetailItem label="교체 전 장비">
                <Link to={`${EQUIPMENT_PATH}/${e.replacesEquipmentId}`}>원래 장비 보기</Link>
              </DetailItem>
            )}
            {e.replacedByEquipmentId && (
              <DetailItem label="교체한 장비">
                <Link to={`${EQUIPMENT_PATH}/${e.replacedByEquipmentId}`}>새 장비 보기</Link>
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
          {fieldRepair.key > 0 && (
            <FieldRepairDialog
              key={`field-repair-${fieldRepair.key}`}
              open={fieldRepair.open}
              equipment={e}
              onClose={() => setFieldRepair((f) => ({ ...f, open: false }))}
            />
          )}
          {editing.key > 0 && (
            <EquipmentEditDialog
              // 열 때마다 저장된 값으로 새로 만든다. 열어 둔 사이 장비를 다시 읽어 와도 넣던 값은 그대로 두고, 대화상자가
              // 연 때의 version을 보내 다른 사람의 변경을 덮지 않게 한다.
              key={`edit-${editing.key}-${e.id}`}
              open={editing.open}
              equipment={e}
              onClose={() => setEditing((f) => ({ ...f, open: false }))}
            />
          )}
          {e.status !== "RECEIPT_CANCELLED" && <WarrantySection key={e.id} equipmentId={e.id!} />}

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
                    <LongCell
                      text={
                        event.oldValue || event.newValue
                          ? `${event.oldValue ?? "(없음)"} → ${event.newValue ?? "(없음)"}`
                          : undefined
                      }
                    />
                    <LongCell text={event.note} />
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
