import {
  Alert,
  Box,
  Button,
  Divider,
  Menu,
  MenuItem,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
} from "@mui/material";
import { useState } from "react";
import { Link, useParams } from "react-router";
import { Can } from "../../auth/can";
import { DetailItem, DetailList, StatusChip } from "../common/DetailList";
import { formatDateTime } from "../common/lists";
import { LongCell } from "../common/ListTable";
import { PageHeader } from "../common/PageHeader";
import { QueryState } from "../common/QueryState";
import { today } from "../common/work";
import {
  allocationPath,
  targetLabel,
  useAllocationList,
  type Allocation,
} from "../allocation/allocations";
import { deliveryPath } from "../delivery/deliveries";
import { CUSTOMER_RETURN_PATH, EXCHANGE_PATH } from "../delivery/returns";
import {
  DISPOSAL_PATH,
  INSPECTION_PATH,
  REPAIR_IN_PATH,
  REPAIR_OUT_PATH,
  TRANSACTIONS_PATH,
  transactionTypeLabel,
} from "../inventory/inventory";
import { PARTNERS_PATH } from "../partner/partners";
import { PRODUCTS_PATH } from "../product/products";
import { projectLabel, PROJECTS_PATH, TRADE_DOCUMENTS_PATH } from "../project/projects";
import { EquipmentEditDialog } from "./EquipmentEditDialog";
import { FIELD_REPAIRABLE, FieldRepairDialog } from "./FieldRepairDialog";
import { WarrantySection } from "./WarrantySection";
import {
  AT_CUSTOMER,
  deliveredDateOf,
  EQUIPMENT_PATH,
  equipmentStatusHelp,
  equipmentStatusLabel,
  equipmentStatusTone,
  eventLabel,
  serialLabel,
  useEquipment,
  type Equipment,
  type EquipmentEvent,
} from "./equipment";
import { warrantyBrief, warrantyHolder, warrantyPassedOn } from "./warranties";
import { Section, Sections } from "../common/Section";

/**
 * S-46 장비 상세. 장비 한 대의 위치·상태·소유·메모와 이력을 보고, 시리얼·메모를 고친다. 머리 보조 줄에 제품·납품일·보증을
 * 한 줄로 보인다. 이력은 처리 날짜순이고, 처리로 생긴 줄은 그 처리로 간다(취소된 줄은 "취소됨"). 활성 배정이 있으면 배정된
 * 프로젝트를 보여 준다(출고할 수 있는 프로젝트가 정해져 있다). 교체로 이어진 장비는 서로의 시리얼로 잇고, 교체된 옛 장비는 머리
 * 아래에 새 장비를 알린다(다시 납품해 지금 고객에게 있으면 전에 교체로 회수한 사실만, 보증도 제 것으로 본다). 상태에 맞는 처리(수리 보내기·받기, 검수 판정, 폐기 요청)를 이 장비로 채워 열고, 고객에게 나가 있는
 * 장비는 현장 수리를 기록한다(STOCK_OPERATE). 타사 소유 장비는 수리·폐기 화면이 자사 소유만 다루므로 버튼을 두지 않는다.
 * 보증은 {@link WarrantySection}이 보이고 고친다.
 */
export function EquipmentDetailScreen() {
  const { id = "" } = useParams();
  const equipment = useEquipment(id);
  const allocations = useAllocationList({ equipmentId: id, status: ["ACTIVE"], page: 1, size: 1 });

  return (
    <QueryState
      query={equipment}
      notFound="없는 장비입니다."
      back={{ to: EQUIPMENT_PATH, label: "장비 목록" }}
    >
      {(e) => <EquipmentDetail equipment={e} allocation={allocations.data?.items?.[0]} />}
    </QueryState>
  );
}

/** 교체로 이어진 장비의 이름: 시리얼, 미확인이면 그렇게, 읽기 전이면 fallback. */
function otherName(other: Equipment | undefined, fallback: string): string {
  if (!other) return fallback;
  return other.serialNo ?? "시리얼 미확인 장비";
}

function EquipmentDetail({
  equipment: e,
  allocation,
}: {
  equipment: Equipment;
  allocation: Allocation | undefined;
}) {
  const [editing, setEditing] = useState({ open: false, key: 0 });
  const [fieldRepair, setFieldRepair] = useState({ open: false, key: 0 });
  // 대신한 장비는 시리얼이 함께 온다. 상태(지금 고객에게 있는지)와 대신 받은 옛 장비는 한 번 더 읽는다.
  const successor = useEquipment(e.replacedByEquipmentId ?? "").data;
  const predecessor = useEquipment(e.replacesEquipmentId ?? "").data;
  const successorName = e.replacedBySerialNo ?? otherName(successor, "새 장비");
  const predecessorName = otherName(predecessor, "원래 장비");
  // 보증 목록·거래처 상세와 같은 판정: 교체로 회수했어도 다시 납품해 지금 고객에게 있으면 제 보증을 가진다.
  const holder = warrantyHolder(e);
  const passedOn = warrantyPassedOn(holder);
  const delivered = deliveredDateOf(e.events);
  const showWarranty =
    e.status !== "RECEIPT_CANCELLED" &&
    (e.warranty?.status === "CONFIRMED" || AT_CUSTOMER.includes(e.status ?? "") || !!delivered);

  return (
    <Box sx={{ maxWidth: 1200 }}>
      <PageHeader
        back={{ to: EQUIPMENT_PATH, label: "장비 목록" }}
        title={serialLabel(e.serialNo)}
        name={e.serialNo ?? `${e.product?.itemCode ?? ""} (시리얼 미확인)`.trim()}
        status={
          <StatusChip
            label={equipmentStatusLabel(e.status)}
            tone={equipmentStatusTone(e.status)}
            description={equipmentStatusHelp(e.status)}
          />
        }
        meta={
          <>
            {e.product?.id && (
              <Link to={`${PRODUCTS_PATH}/${e.product.id}`}>
                {`${e.product.itemCode ?? ""} ${e.product.productName ?? ""}`.trim()}
              </Link>
            )}
            {delivered && ` · 납품 ${delivered}`}
            {showWarranty && ` · ${warrantyBrief(e.warranty, today(), holder)}`}
          </>
        }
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
      {e.replacedByEquipmentId && (
        <Alert
          severity="info"
          sx={{ mb: 2 }}
          action={
            <Button
              color="inherit"
              component={Link}
              to={`${EQUIPMENT_PATH}/${e.replacedByEquipmentId}`}
            >
              {successorName} 열기
            </Button>
          }
        >
          {passedOn ? (
            <>
              이 장비를 교체했습니다.
              {/* 새 장비를 읽은 뒤에 그 장비가 지금 고객에게 있는지 말한다. */}
              {successor &&
                (AT_CUSTOMER.includes(successor.status ?? "")
                  ? ` 지금 고객에게 있는 장비는 ${successorName}입니다.`
                  : ` 대신한 장비는 ${successorName}입니다.`)}
            </>
          ) : (
            // 회수한 뒤 다시 납품해 지금 고객에게 있다. 지금 일이 아니라 그때의 사실만 말한다.
            `전에 교체로 회수한 장비입니다(그때 대신한 장비 ${successorName}).`
          )}
        </Alert>
      )}
      {e.replacesEquipmentId && (
        <Alert
          severity="info"
          sx={{ mb: 2 }}
          action={
            <Button
              color="inherit"
              component={Link}
              to={`${EQUIPMENT_PATH}/${e.replacesEquipmentId}`}
            >
              {predecessorName} 열기
            </Button>
          }
        >
          {predecessorName}를 대신한 장비입니다.
        </Alert>
      )}
      <DetailList label="장비 정보" ruled>
        <DetailItem label="현재 위치">
          {e.currentLocation &&
            `${e.currentLocation.locationCode} ${e.currentLocation.locationName}`}
        </DetailItem>
        <DetailItem label="소유">
          {e.ownerType === "THIRD_PARTY" && e.ownerPartner?.id ? (
            <>
              타사(
              <Link to={`${PARTNERS_PATH}/${e.ownerPartner.id}`}>{e.ownerPartner.partnerName}</Link>
              )
            </>
          ) : e.ownerType === "THIRD_PARTY" ? (
            "타사"
          ) : (
            e.ownerType && "자사"
          )}
        </DetailItem>
        {e.deliveredPartner && (
          <DetailItem label="납품처">
            <Link to={`${PARTNERS_PATH}/${e.deliveredPartner.id}`}>
              {e.deliveredPartner.partnerName}
            </Link>
          </DetailItem>
        )}
        {delivered && <DetailItem label="납품일">{delivered}</DetailItem>}
        {e.project && (
          <DetailItem label="프로젝트">
            <Link to={`${PROJECTS_PATH}/${e.project.id}`}>{projectLabel(e.project)}</Link>
          </DetailItem>
        )}
        {allocation?.id && (
          <DetailItem label="배정">
            <Link to={allocationPath(allocation.id)}>{targetLabel(allocation.target)}</Link>
          </DetailItem>
        )}
        {e.replacesEquipmentId && (
          <DetailItem label="이 장비가 대신한 장비">
            <Link to={`${EQUIPMENT_PATH}/${e.replacesEquipmentId}`}>{predecessorName}</Link>
          </DetailItem>
        )}
        {e.replacedByEquipmentId && (
          <DetailItem label="이 장비를 대신한 장비">
            <Link to={`${EQUIPMENT_PATH}/${e.replacedByEquipmentId}`}>{successorName}</Link>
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
      <Sections>
        {e.status !== "RECEIPT_CANCELLED" && (
          <WarrantySection key={e.id} equipmentId={e.id!} holder={holder} />
        )}
        <Section label="이력">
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
                      <EventContent event={event} />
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
        </Section>
      </Sections>
    </Box>
  );
}

/**
 * 이력 줄의 내용. 처리(원장)로 생긴 줄은 처리 유형과 번호로 그 처리로 가고, 처리 취소로 되돌린 줄이면 "취소됨"을 붙인다.
 * 원장 없는 줄은 출처로 간다: 직납·직납 취소는 납품 회차, 기준일 전 납품은 연결한 매출 문서. 나머지(시리얼·메모 수정,
 * 현장 수리)는 이름만.
 */
function EventContent({ event }: { event: EquipmentEvent }) {
  const t = event.transaction;
  if (t?.id) {
    return (
      <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
        <Link to={`${TRANSACTIONS_PATH}/${t.id}`}>
          {`${transactionTypeLabel(t.transactionType)} ${t.transactionNo ?? ""}`.trim()}
        </Link>
        {t.reversed && <StatusChip label="취소됨" tone="negative" />}
      </Stack>
    );
  }
  const source = event.source;
  if (source?.id && source.type === "DELIVERY") {
    return <Link to={deliveryPath(source.id)}>{eventLabel(event.eventType)}</Link>;
  }
  if (source?.id && source.type === "TRADE_DOCUMENT") {
    return <Link to={`${TRADE_DOCUMENTS_PATH}/${source.id}`}>{eventLabel(event.eventType)}</Link>;
  }
  return <>{eventLabel(event.eventType)}</>;
}

interface Action {
  label: string;
  /** 처리 화면으로 가면 주소, 대화상자를 열면 onClick. */
  to?: string;
  onClick?: () => void;
}

/**
 * 상태에 맞는 처리. 지금 상태에서 가장 흔한 처리 하나만 채운 버튼으로 두고(불량 → 수리 보내기, 수리 중 → 수리 받기,
 * 검수 대기 → 검수 판정, 고객에게 나가 있음 → 현장 수리 기록), 나머지는 "처리" 메뉴에 둔다. 시리얼·메모 수정은 메뉴 맨
 * 끝이다. 검수 판정은 이 장비의 제품·위치로 좁혀 연다(검수 화면은 시리얼로 찾지 않는다).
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
  const inspect: Action | undefined =
    e.status === "INSPECTION" && e.product?.id && e.currentLocation?.id
      ? {
          label: "검수 판정",
          to: `${INSPECTION_PATH}?${new URLSearchParams({ productId: e.product.id, locationId: e.currentLocation.id })}`,
        }
      : undefined;
  const actions: Action[] = [
    ...(inspect ? [inspect] : []),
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
        : inspect
          ? inspect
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
