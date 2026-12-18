import {
  Box,
  Button,
  Divider,
  Menu,
  MenuItem,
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
  type Equipment,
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
                  <EquipmentActions
                    equipment={e}
                    onFieldRepair={() => setFieldRepair((f) => ({ open: true, key: f.key + 1 }))}
                    onEdit={() => setEditing((f) => ({ open: true, key: f.key + 1 }))}
                  />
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

interface Action {
  label: string;
  /** 처리 화면으로 가면 주소, 대화상자를 열면 onClick. */
  to?: string;
  onClick?: () => void;
}

/**
 * 상태에 맞는 처리. 지금 상태에서 가장 흔한 처리 하나만 채운 버튼으로 두고(불량 → 수리 보내기, 수리 중 → 수리 받기,
 * 고객에게 나가 있음 → 현장 수리 기록), 나머지는 "처리" 메뉴에 둔다. 시리얼·메모 수정은 메뉴 맨 끝이다.
 */
function EquipmentActions({
  equipment: e,
  onFieldRepair,
  onEdit,
}: {
  equipment: Equipment;
  onFieldRepair: () => void;
  onEdit: () => void;
}) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const own = e.ownerType === "OWN";
  const repairOut: Action = { label: "수리 보내기", to: `${REPAIR_OUT_PATH}?equipment=${e.id}` };
  const repairIn: Action = { label: "수리 받기", to: `${REPAIR_IN_PATH}?equipment=${e.id}` };
  const fieldRepair: Action = { label: "현장 수리 기록", onClick: onFieldRepair };
  const actions: Action[] = [
    ...(own && (e.status === "IN_STOCK" || e.status === "DEFECTIVE") ? [repairOut] : []),
    ...(own && e.status === "IN_REPAIR" ? [repairIn] : []),
    ...(own && e.status === "DEFECTIVE"
      ? [{ label: "폐기 요청", to: `${DISPOSAL_PATH}?equipment=${e.id}` }]
      : []),
    ...(e.status === "DELIVERED"
      ? [
          { label: "고객 반품", to: `${CUSTOMER_RETURN_PATH}?equipment=${e.id}` },
          { label: "교체해 주기", to: `${EXCHANGE_PATH}?equipment=${e.id}` },
        ]
      : []),
    ...(FIELD_REPAIRABLE.includes(e.status ?? "") ? [fieldRepair] : []),
  ];
  const primary =
    own && e.status === "DEFECTIVE"
      ? repairOut
      : own && e.status === "IN_REPAIR"
        ? repairIn
        : FIELD_REPAIRABLE.includes(e.status ?? "")
          ? fieldRepair
          : undefined;
  const rest = actions.filter((a) => a !== primary);
  const close = () => setAnchor(null);
  return (
    <>
      {primary &&
        (primary.to ? (
          <Button variant="contained" component={Link} to={primary.to}>
            {primary.label}
          </Button>
        ) : (
          <Button variant="contained" onClick={primary.onClick}>
            {primary.label}
          </Button>
        ))}
      <Button
        variant="outlined"
        aria-haspopup="menu"
        aria-expanded={!!anchor}
        endIcon={<span aria-hidden>▾</span>}
        onClick={(event) => setAnchor(event.currentTarget)}
      >
        처리
      </Button>
      <Menu
        anchorEl={anchor}
        open={!!anchor}
        onClose={close}
        anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
        transformOrigin={{ vertical: "top", horizontal: "right" }}
      >
        {rest.map((a) =>
          a.to ? (
            <MenuItem key={a.label} component={Link} to={a.to} onClick={close}>
              {a.label}
            </MenuItem>
          ) : (
            <MenuItem
              key={a.label}
              onClick={() => {
                close();
                a.onClick?.();
              }}
            >
              {a.label}
            </MenuItem>
          ),
        )}
        {rest.length > 0 && <Divider />}
        <MenuItem
          onClick={() => {
            close();
            onEdit();
          }}
        >
          시리얼·메모 수정
        </MenuItem>
      </Menu>
    </>
  );
}
